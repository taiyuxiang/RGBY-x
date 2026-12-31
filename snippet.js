// RGBY-x — __NAME__ • __VERSION__. Edit options below before running. Run again to undo.
(() => {
  'use strict';
  const options = {
    quietPermissionLabel: false, // Visual only. Keeps the original permission mode and keyboard access.
    compact: false,         // Opt in to hiding secondary shortcuts (see README).
    syncWindows: false,     // Share hashed row keys across same-origin windows, in memory.
    /*__OPTIONS__*/
  };
  const app = '__APP__';
  const codex = app === 'codex';
  const hosts = codex ? ['app://-'] :
    ['https://claude.ai', 'https://app.claude.ai', 'https://claude.com', 'app://localhost'];
  if (window !== window.top || !document.body || !hosts.includes(location.protocol + '//' + location.host)) {
    return 'RGBY-x: select the main ' + app + ' window.';
  }
  const key = Symbol.for('rgby.public.' + app);
  if (typeof window[key] === 'function') {
    window[key]();
    return 'RGBY-x: removed.';
  }
  const entry = '[data-testid="code-prompt-input"],[data-testid="chat-input"],[data-message-box],'
    + '[data-cds="ChatComposerEditor"],[data-composer-editor],.ProseMirror[contenteditable=true]';
  const nativeCard = '[data-cds-part="composer-card"]';
  const shell = codex ? '[data-app-shell-frame],[data-composer-body],[data-codex-composer-root],[data-turn-transcript]'
    : nativeCard + ',[data-epitaxy-chat-column],[data-app-frame-sidebar],' + entry;
  if (!document.querySelector(shell)) return 'RGBY-x: open a chat first.';
  if (typeof window.CSSStyleSheet !== 'function' || !document.adoptedStyleSheets ||
      typeof window.CSSStyleSheet.prototype.replaceSync !== 'function') {
    return 'RGBY-x: use theme.css instead. No changes were made.';
  }

  const sheets = [];
  const cleanups = [];
  const changed = new Map();
  const panels = codex ? 'aside' : 'aside,[data-testid="sidebar"],[data-app-frame-sidebar]';
  const row = codex ?
    '[data-app-action-sidebar-thread-row],[data-sidebar-archive-thread-id],[data-sidebar-archive-chatgpt-id]' :
    '[data-row-key^="chat:"],[data-row-key^="code:"],[data-row-key^="cowork:"]';
  const recent = codex ?
    '[data-app-action-sidebar-section-heading="Recents"],[data-app-action-sidebar-section-heading="Recent"],'
    + '[data-app-action-sidebar-section-heading="最近"],[data-sidebar-project-container-id="chats"]' :
    '[data-recents-list],[data-testid="sidebar-recents"]';
  const pinned = '[data-pinned-family],[data-pinned="true"],[data-testid="sidebar-pinned"],'
    + '[data-app-action-sidebar-thread-pinned="true"]';
  const selected = '[aria-current="page"],[aria-current="true"],[aria-selected="true"],[data-state="active"],'
    + '[data-active="true"],[data-current="true"],[data-app-action-sidebar-thread-active="true"],'
    + '[data-selected]:not([data-selected="false"])';
  const colors = ['red', 'yellow', 'green', 'blue'];
  const fixed = ['red', 'blue', 'yellow', 'green'];
  const watched = codex ? panels : panels + ',' + nativeCard + ',[data-rgby-card],' + entry;
  let disposed = false, frame = null, first = null, rotation = 0, peers = null;

  function addSheet(css) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    if (!sheet.cssRules.length) throw Error('RGBY-x: invalid stylesheet.');
    sheets.push(sheet);
  }

  // A paint pass owns only its markup, never the client's draft or native controls.
  function set(el, name, value) {
    if (!changed.has(el)) changed.set(el, new Map());
    const state = changed.get(el);
    if (!state.has(name)) state.set(name, el.getAttribute(name));
    if (el.getAttribute(name) !== value) el.setAttribute(name, value);
  }
  function release(el, name) {
    const state = changed.get(el);
    if (!state?.has(name)) return;
    const previous = state.get(name);
    if (previous === null) el.removeAttribute(name);
    else el.setAttribute(name, previous);
    state.delete(name);
    if (!state.size) changed.delete(el);
  }
  function restore(el) {
    for (const name of [...(changed.get(el)?.keys() || [])]) release(el, name);
  }
  function identity(el) {
    const attr = name => el.getAttribute(name);
    const chat = attr('data-sidebar-archive-chatgpt-id');
    if (chat) return 'g:' + chat;
    const id = attr('data-app-action-sidebar-thread-id') || attr('data-sidebar-archive-thread-id');
    if (id) return 'c:' + (attr('data-app-action-sidebar-thread-host-id') || '') + ':' + id;
    return attr('data-row-key') || el;
  }
  function queue() {
    if (!disposed && frame === null) frame = requestAnimationFrame(paint);
  }
  function cardFor(box) {
    if (box.closest(nativeCard) || box.closest('aside,nav,[role="dialog"],[data-transcript-row]')) return;
    let card = box.closest('[data-cds="ChatComposer"],[data-composer-card-holder],[data-cds-dock-card],form,fieldset');
    if (!card) {
      for (let p = box.parentElement, i = 0; p && i < 9 && p !== document.body; p = p.parentElement, ++i) {
        if (p.matches('main,aside,[role="main"],[data-chat-column]')) break;
        if (p.querySelector('[data-testid="chat-input-send"],[data-testid="chat-input-attach"],[data-cds="ChatComposerActions"]')) {
          card = p;
          break;
        }
      }
    }
    if (card && !card.matches('input,textarea,[contenteditable="true"]') && !card.querySelector(nativeCard)) return card;
  }
  function paint() {
    frame = null;
    if (disposed) return;
    const visible = new Set(), ids = new Map(), groups = new Map(), recentRows = [];
    let active = null;
    for (const el of document.querySelectorAll(':is(' + panels + ') :is(' + row + ')')) {
      if (!codex) {
        if (el.closest('[data-row-nav]')) continue;
        // Only count navigable conversations. A section or wrapper may also have a row key.
        const controls = '[data-row-main-button],a[href^="/chat/"],a[href^="/code/"],a[href^="/cowork/"]';
        const link = el.matches(controls+',button,[role=link],[role=button]') ? el :
          [...el.querySelectorAll(controls)].find(n => n.closest('[data-row-key]') === el && !n.closest('[data-row-nav]'));
        if (!link) continue;
      }
      if (el.closest('[data-nav-item],[data-new-row],[data-group-toggle],[data-sidebar-thread-drag-overlay]')) continue;
      const id = identity(el);
      if (el.matches(selected) || el.querySelector(selected)) active ??= id;
      visible.add(el);
      ids.set(el, id);
      if (el.closest(recent) && !el.closest(pinned)) {
        recentRows.push(el);
      } else {
        const group = el.closest('[role="list"],[data-testid="sidebar-pinned"],[data-testid="sidebar-projects"]') || el.parentElement;
        const i = groups.get(group) || 0;
        set(el, 'data-rgby-tone', fixed[i % fixed.length]);
        groups.set(group, i + 1);
      }
    }
    const order = [...new Set(recentRows.map(el => ids.get(el)))];
    const promoted = first && order[0] !== first && order.includes(first);
    first = order[0] || null;
    if (peers) rotation = peers.update(first, active, !!promoted, [...ids.values()]);
    else if (promoted) rotation = (rotation + 1) % colors.length;
    const byId = new Map(order.map((id, i) => [id, colors[(i + rotation) % colors.length]]));
    for (const el of recentRows) set(el, 'data-rgby-tone', byId.get(ids.get(el)));
    for (const [el, id] of ids) {
      if (peers?.contains(id)) set(el, 'data-rgby-peer', '');
      else release(el, 'data-rgby-peer');
    }
    if (!codex) {
      for (const box of document.querySelectorAll(entry)) {
        const card = cardFor(box);
        if (!card) continue;
        visible.add(card);
        if (!changed.get(card)?.has('data-rgby-card') && getComputedStyle(card).position === 'static') {
          set(card, 'data-rgby-relative', '');
        }
        set(card, 'data-rgby-card', '');
      }
    }
    for (const el of changed.keys()) if (!visible.has(el)) restore(el);
  }
  const observer = new MutationObserver(records => {
    if (disposed || frame !== null) return;
    for (const r of records) {
      if (r.target.closest?.(watched) || changed.has(r.target) ||
          (r.type === 'attributes' && r.attributeName === 'data-cds-part') ||
          [...r.addedNodes, ...r.removedNodes].some(n => n.nodeType === 1 &&
          (changed.has(n) || n.matches(watched) || (n.childElementCount && n.querySelector(watched))))) {
        queue();
        break;
      }
    }
  });

  /*__COMPONENTS__*/

  function teardown() {
    if (disposed) return;
    disposed = true;
    observer.disconnect();
    if (frame !== null) cancelAnimationFrame(frame);
    for (const dispose of cleanups.reverse()) {
      try { dispose(); } catch { /* Still restore the remaining independent layers. */ }
    }
    for (const el of changed.keys()) restore(el);
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => !sheets.includes(s));
    if (window[key] === teardown) delete window[key];
  }
  try {
    cleanups.push(installThemeFonts());
    addSheet('__THEME_CSS__');
    if (options.compact) addSheet('__COMPACT_CSS__');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, ...sheets];
    if (options.syncWindows) {
      peers = openWindowPalette(app, queue);
      if (peers) cleanups.push(peers.close);
    }
    /*__SETUP__*/
    if (options.quietPermissionLabel) cleanups.push(quietPermissions(codex));
    paint();
    observer.observe(document.body, {
      subtree: true, childList: true,
      attributeFilter: ['data-row-key', 'data-pinned', 'data-pinned-family', 'data-recents-list',
        'data-cds-part', 'data-app-action-sidebar-thread-id', 'data-app-action-sidebar-thread-pinned',
        'data-app-action-sidebar-thread-host-id', 'data-sidebar-archive-chatgpt-id', 'data-sidebar-archive-thread-id',
        'data-app-action-sidebar-thread-active', 'aria-selected', 'aria-current', 'data-state', 'data-selected',
        'data-current', 'data-active', 'data-row-nav', 'data-row-main-button', 'data-nav-item', 'data-new-row', 'data-group-toggle', 'data-testid', 'data-cds']
    });
    window[key] = teardown;
  } catch (error) {
    teardown();
    throw error;
  }
  return 'RGBY-x: applied. Run this snippet again to remove it.';
})();
