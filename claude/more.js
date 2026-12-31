// Move Search to More only while both exist. Never rewrite saved shortcuts.
function installMoreSearch() {
  const KEY = Symbol.for('rgby.current.claude.more'),
    ITEM = 'data-k75-more-item',
    AWAY = 'data-k75-in-more',
    ON = 'data-k75-more-on';
  cleanups.push(() => window[KEY]?.remove());

  const SEARCH = 'button[data-action="search"][data-row-main-button]',
    MORE = 'button[data-nav-item="more"]',
    ENTRY = '[role^="menuitem"]';
  const look = new CSSStyleSheet();
  look.replaceSync(
    'html[data-k75] [' +
      AWAY +
      ']{display:none!important}html[data-k75] [' +
      ON +
      '] ' +
      ENTRY +
      '[data-highlighted]:not([' +
      ITEM +
      ']){background:transparent!important}'
  );
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, look];
  let gone = false,
    failed = false,
    search = null,
    more = null,
    box = null,
    frame = 0,
    late = 0;

  /* ---------- what Claude's own components were given ---------- */
  const fiberOf = (n) => {
    for (const k in n) if (k.startsWith('__reactFiber$')) return n[k];
    return null;
  };
  // React keeps two copies of its tree; this follows the one on screen, from the root down to the element.
  function line(fiber) {
    const path = [];
    let top = fiber;
    for (; top.return; top = top.return) path.push(top);
    let at = top.stateNode?.current;
    if (!at) return [];
    const found = [at];
    for (let i = path.length - 1; i >= 0; i--) {
      let c = at.child;
      while (c && c !== path[i] && c !== path[i].alternate) c = c.sibling;
      if (!c) return [];
      found.push((at = c));
    }
    return found;
  }
  function given(node, fits) {
    const from = node?.isConnected && fiberOf(node),
      way = from ? line(from) : [];
    for (let i = way.length - 1; i >= 0; i--) {
      const p = way[i].memoizedProps;
      if (p && typeof p === 'object' && fits(p)) return p;
    }
    return null;
  }
  /* ---------- Search inside the menu ---------- */
  const expanded = () => !!more?.isConnected && more.getAttribute('aria-expanded') === 'true';
  const menuOf = () => {
    const n =
      document.getElementById(more.getAttribute('aria-controls') || '') ||
      document.querySelector('[data-more-item]');
    return n?.closest('[role="menu"]') || n?.querySelector('[role="menu"]') || null;
  };
  const others = (menu) =>
    [...menu.querySelectorAll(ENTRY)].filter(
      (n) => !n.hasAttribute(ITEM) && n.getAttribute('aria-disabled') !== 'true'
    );
  function press(menu) {
    const row = search,
      since = performance.now();
    if (gone || !row?.isConnected || !row.matches(SEARCH)) return;
    const openSearch = () => {
      if (!gone && row.isConnected && row.matches(SEARCH)) row.click();
    };
    // The menu's own way to close. Told from outside that it is shut, it would think it still stands open and no longer answer to the pointer.
    const p = given(menu, (p) => typeof p.handle?.close === 'function');
    if (!p) {
      openSearch();
      return;
    }
    // First the menu goes and hands the focus back, then the search opens and keeps it.
    const then = () => {
      if (gone || !row.isConnected) return;
      if (menu.isConnected && performance.now() - since < 500) requestAnimationFrame(then);
      else openSearch();
    };
    p.handle.close();
    requestAnimationFrame(then);
  }
  function make(menu, model) {
    if (!model.matches('button,div,a') || model.closest('form')) return null;
    const item = model.cloneNode(true),
      label = search.querySelector('[data-row-label]') || search;
    const word = (
      label.querySelector('.dframe-fade-label') ||
      label.firstElementChild ||
      label
    ).textContent.trim(); // the key hint of the row stands behind it
    const words = [...item.querySelectorAll('span')].find(
      (n) =>
        !n.closest('[data-cds="Icon"]') && [...n.childNodes].some((c) => c.nodeType === 3 && c.data.trim())
    );
    if (!word || !words) return null;
    while (words.nextSibling) words.nextSibling.remove(); // a badge belongs to the entry this was copied from
    words.replaceChildren(word);
    const mine = search.querySelector('[data-cds="Icon"]')?.cloneNode(true),
      icon = item.querySelector('[data-cds="Icon"]');
    if (mine && icon) icon.replaceChildren(...mine.childNodes);
    for (const { name } of [...item.attributes])
      if (/^(?:id|href|target|rel|aria-.+|data-more-item|data-highlighted|data-popup-open)$/.test(name))
        item.removeAttribute(name);
    if (item.matches('button')) item.type = 'button';
    item.setAttribute(ITEM, '');
    item.setAttribute('role', 'menuitem');
    item.tabIndex = -1;
    const keys = search.getAttribute('aria-keyshortcuts');
    if (keys) item.setAttribute('aria-keyshortcuts', keys);
    const lit = (on) => {
      item.toggleAttribute('data-highlighted', on);
      menu.toggleAttribute(ON, on);
    };
    item.addEventListener('focus', () => lit(true));
    item.addEventListener('blur', () => lit(false));
    item.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'touch' && document.activeElement !== item) item.focus({ preventScroll: true });
    });
    item.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'touch' && document.activeElement === item) menu.focus({ preventScroll: true });
    });
    item.addEventListener('click', () => press(menu));
    return item;
  }
  // Claude's arrow keys know its own entries only. These are the steps on and off the added one.
  function keys(e) {
    const menu = e.currentTarget,
      item = menu.querySelector('[' + ITEM + ']');
    if (!item || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const list = others(menu),
      here = document.activeElement === item,
      at = list.findIndex((n) => n === document.activeElement);
    let to = null;
    if (here && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) press(menu);
      return;
    }
    if (here)
      to =
        e.key === 'ArrowDown'
          ? list[0]
          : e.key === 'ArrowUp' || e.key === 'End'
            ? list.at(-1)
            : e.key === 'Home'
              ? item
              : null;
    else if (
      e.key === 'Home' ||
      (e.key === 'ArrowUp' && at === 0) ||
      (e.key === 'ArrowDown' && (at < 0 || at === list.length - 1))
    )
      to = item;
    if (to) {
      e.preventDefault();
      e.stopPropagation();
      to.focus();
    }
  }
  const listening = new WeakSet(),
    life = new AbortController();
  function add() {
    if (gone || !expanded()) return;
    const menu = search?.isConnected ? menuOf() : null;
    if (!menu || menu.querySelector('[' + ITEM + ']')) return;
    const entries = [...menu.querySelectorAll('[data-more-item]')],
      model =
        entries.find((n) => n.querySelector('[data-cds="Icon"]')) || entries[0] || menu.querySelector(ENTRY);
    const item = model && make(menu, model);
    if (!item) return;
    const first = entries[0] || model;
    first.before(item);
    if (!listening.has(menu)) {
      listening.add(menu);
      menu.addEventListener('keydown', keys, { capture: true, signal: life.signal });
    }
    // Opened from the keyboard, Claude goes to its own first entry a few frames later. The first entry is this one. With the pointer it stays where you point.
    const until = performance.now() + 400,
      off = () => {
        menu.removeEventListener('focusin', start);
        menu.removeEventListener('pointermove', off, true);
      };
    function start() {
      if (performance.now() > until || !item.isConnected) return off();
      if (document.activeElement === first) {
        off();
        item.focus();
      }
    }
    menu.addEventListener('focusin', start, { signal: life.signal });
    menu.addEventListener('pointermove', off, { capture: true, signal: life.signal });
    start();
    failed = false;
  }
  const opened = new MutationObserver(add);
  function turn() {
    clearTimeout(late);
    opened.disconnect();
    if (gone) return;
    if (!expanded()) {
      place();
      return;
    }
    opened.observe(document.body, { childList: true, subtree: true });
    add();
    late = setTimeout(() => {
      if (expanded() && !document.querySelector('[' + ITEM + ']')) failed = true;
    }, 900);
  }

  /* ---------- the rows on screen ---------- */
  function place() {
    const next = search?.isConnected
      ? search.closest('ul[data-look]') || search.closest('[data-row]') || search
      : null;
    if (box && box !== next) box.removeAttribute(AWAY);
    if (box === next && expanded()) return; // no row moves under the pointer while the menu is open; the end of the menu asks again
    box = next;
    const away = !failed && !!more?.isConnected;
    if (box && box.hasAttribute(AWAY) !== away) box.toggleAttribute(AWAY, away);
  }
  const presses = new MutationObserver(turn);
  function find() {
    if (gone) return;
    if (!search?.isConnected) search = document.querySelector(SEARCH);
    if (!more?.isConnected) {
      presses.disconnect();
      more = document.querySelector(MORE);
      if (more) {
        presses.observe(more, { attributes: true, attributeFilter: ['aria-expanded'] });
        turn();
      }
    }
    place();
  }
  const watch = new MutationObserver(() => {
    if (frame || (search?.isConnected && more?.isConnected)) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      find();
    });
    find();
  });
  watch.observe(document.body, { childList: true, subtree: true });
  const me = (window[KEY] = {
    version: 2,
    state: () => ({ away: !!box?.hasAttribute(AWAY), failed, more: !!more }),
    remove() {
      gone = true;
      life.abort();
      for (const o of [watch, presses, opened]) o.disconnect();
      cancelAnimationFrame(frame);
      clearTimeout(late);
      for (const n of document.querySelectorAll('[' + ITEM + ']')) n.remove();
      for (const k of [AWAY, ON])
        for (const n of document.querySelectorAll('[' + k + ']')) n.removeAttribute(k);
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== look);
      if (window[KEY] === me) delete window[KEY];
    },
  });
  find();
}
