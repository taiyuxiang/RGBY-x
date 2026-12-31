// Kick75 · a strip of marks beside a Code conversation, as in Codex: one for every message you sent. Point at it to see which one, press to go there.
// It reads the list Claude itself keeps for "previous / next prompt" and uses Claude's own jump. If that is not found, nothing is drawn.
function installMessageRail() {
  const KEY = Symbol.for('rgby.current.claude.strip');
  cleanups.push(() => window[KEY]?.remove());

  const FLOW = '[data-testid="epitaxy-virtual-transcript"]',
    PLACE = '.epitaxy-chat-panel-body',
    ROW = '[data-epitaxy-entry]';
  const LEAST = 4,
    NEED = 30; // from the fourth message on; the text must leave this much room at the left
  const strips = new Map(),
    undo = [];
  let gone = false,
    frame = 0,
    wait = 0;
  const el = (name, inside) => {
    const n = document.createElement(name === 'button' ? name : 'div');
    n.className = name;
    if (inside) n.append(...inside);
    return n;
  };
  const look = new CSSStyleSheet();
  look.replaceSync(`
  .nav{position:absolute;left:var(--x,8px);top:12px;bottom:12px;display:flex;flex-direction:column;justify-content:center;pointer-events:none}
  .list{max-height:min(70vh,640px);overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none;pointer-events:none;
    mask:linear-gradient(#0000,#000 var(--t,0px),#000 calc(100% - var(--b,0px)),#0000)}
  button{appearance:none;display:flex;align-items:center;box-sizing:border-box;width:36px;height:10px;flex:none;margin:0;padding:0;border:0;background:none;outline:0;cursor:pointer;pointer-events:none;--p:0}
  /* Only the mark itself answers the pointer, not the 36px row it stands in: 6px across, or as far as it reaches once drawn out. */
  button::before{content:"";width:26px;height:10px;pointer-events:auto;background:linear-gradient(#e1e1e1 0 0) 0 50%/100% 2px no-repeat;opacity:.2;transform:scaleX(calc(.2308 + .7692*var(--p)));transform-origin:0 50%;transition:transform .15s cubic-bezier(.2,.8,.2,1),opacity .08s}
  button.on::before{opacity:.61}
  .list:hover button.on:not(:hover)::before{opacity:.35}
  button:is(:has(+button+button+button:hover),button:hover+button+button+button){--p:.2}
  button:is(:has(+button+button:hover),button:hover+button+button){--p:.4}
  button:is(:has(+button:hover),button:hover+button){--p:.7}
  button:hover,.list.drag button.at{--p:1}button:hover::before,.list.drag button.at::before{opacity:1}
  .list.drag,.list.drag button{pointer-events:auto}
  .card{position:absolute;box-sizing:border-box;width:max-content;padding:8px 12px;background:#262626;border:1px solid #414141;box-shadow:0 3px 12px #0005;pointer-events:none;visibility:hidden;
    font:14px/1.6 var(--k-ui,"RGBY Dash","RGBY UI","Open Sans","RGBY Han","Source Han Serif SC","Source Han Serif CN","思源宋体",serif);color:#e1e1e1;overflow-wrap:anywhere}
  .card.show{visibility:visible}
  .said,.reply{display:-webkit-box;-webkit-box-orient:vertical;overflow:hidden}
  .said{-webkit-line-clamp:2}.reply{-webkit-line-clamp:3;color:#a6a6a6;font-size:13px}.reply:empty{display:none}
  @media (prefers-reduced-motion:reduce){button::before{transition:none}}
  @media (forced-colors:active){button::before{background:CanvasText}}
  @media print{:host{display:none!important}}`);

  /* ---------- Claude's own list of the conversation ---------- */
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
    if (!at) return null;
    const found = [at];
    for (let i = path.length - 1; i >= 0; i--) {
      let c = at.child;
      while (c && c !== path[i] && c !== path[i].alternate) c = c.sibling;
      if (!c) return null;
      found.push((at = c));
    }
    return found;
  }
  const fits = (p, flow) => {
    if (!p || typeof p !== 'object' || !Array.isArray(p.entries) || typeof p.scrollToEntry !== 'function')
      return false;
    const at = p.scrollRef?.current;
    return !!at && (at === flow || at.contains?.(flow) || flow.contains(at));
  };
  function source(flow) {
    const from = fiberOf(flow),
      way = from && line(from);
    if (!way) return null;
    let budget = 6000;
    for (let i = way.length - 2, below = way[way.length - 1]; i >= 0 && budget > 0; below = way[i--]) {
      if (fits(way[i].memoizedProps, flow)) return way[i].memoizedProps;
      const queue = [[way[i].child, 0]];
      let near = 200;
      while (queue.length && near > 0) {
        const [first, depth] = queue.shift();
        for (let c = first; c && near > 0; c = c.sibling) {
          near--;
          budget--;
          if (c === below) continue;
          if (fits(c.memoizedProps, flow)) return c.memoizedProps;
          if (c.child && typeof c.type !== 'string' && depth < 4) queue.push([c.child, depth + 1]);
        }
      }
    }
    return null;
  }
  const texts = (e) =>
    Array.isArray(e?.items)
      ? e.items
          .filter((x) => x?.kind === 'text' && typeof x.text === 'string' && x.text.trim())
          .map((x) => x.text)
      : [];
  const mine = (e) =>
    e?.author === 'user' &&
    !e.synthetic &&
    !e.derived &&
    !e.drawnAbove &&
    !e.appCompact &&
    texts(e).length > 0;
  const plain = (t) =>
    t
      .slice(0, 4000)
      .replace(/<(system-reminder|command-[a-z]+|local-command-[a-z]+)>[\s\S]*?<\/\1>/g, ' ')
      .replace(/<\/?[a-zA-Z][^<>\n]{0,120}>/g, ' ')
      .replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, '$1')
      .replace(/^[ \t]*(#{1,6}|[-*+>]|\d+\.)[ \t]+/gm, '')
      .replace(/\*\*|__|`+/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 600);

  /* ---------- one strip per open conversation ---------- */
  function open(flow) {
    const place = flow.closest(PLACE);
    if (!place) return null;
    const host = document.createElement('div');
    host.setAttribute('data-k75-strip', '');
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText =
      'position:absolute;inset:0 auto 0 0;width:0;z-index:11;pointer-events:none;display:none';
    const root = host.attachShadow({ mode: 'closed' });
    root.adoptedStyleSheets = [look];
    const list = el('list'),
      said = el('said'),
      reply = el('reply'),
      card = el('card', [said, reply]),
      nav = el('nav', [list]);
    root.append(nav, card);
    const s = {
      flow,
      place,
      host,
      list,
      card,
      said,
      reply,
      nav,
      marks: [],
      entries: null,
      index: new Map(),
      props: null,
      lit: '',
      room: 0,
      over: -1,
      timer: 0,
    };
    list.addEventListener('mousedown', (e) => e.preventDefault()); // the text cursor stays in the message box
    list.addEventListener('pointermove', (e) => {
      if (!list.classList.contains('drag'))
        point(
          s,
          s.marks.findIndex((m) => m.node === e.target)
        );
    });
    list.addEventListener('pointerleave', () => {
      if (!list.classList.contains('drag')) point(s, -1);
    });
    list.addEventListener(
      'scroll',
      () => {
        edges(s);
        point(s, -1);
      },
      { passive: true }
    );
    // the wheel over a strip that is not longer than its place still scrolls the conversation
    list.addEventListener(
      'wheel',
      (e) => {
        if (list.scrollHeight <= list.clientHeight + 1)
          flow.scrollBy({ top: e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY });
      },
      { passive: true }
    );
    list.addEventListener('click', (e) => {
      const m = s.marks.find((m) => m.node === e.target);
      if (s.slid) {
        s.slid = false;
        return;
      }
      if (m) jump(s, m);
    });
    // Held down and moved along, the marks slide through the conversation.
    let held = null;
    const drop = (e) => {
      if (held?.id !== e.pointerId) return;
      s.slid = held.moved;
      setTimeout(() => {
        s.slid = false;
      }, 0);
      held = null;
      list.classList.remove('drag');
      s.marks.forEach((m) => m.node.classList.remove('at'));
      point(s, -1);
    };
    list.addEventListener('pointerdown', (e) => {
      const i = s.marks.findIndex((m) => m.node === e.target);
      if (e.button || i < 0) return;
      held = { id: e.pointerId, at: i, moved: false };
      try {
        list.setPointerCapture(e.pointerId);
      } catch {}
    });
    list.addEventListener('pointermove', (e) => {
      if (held?.id !== e.pointerId) return;
      const i = Math.max(
        0,
        Math.min(
          s.marks.length - 1,
          Math.floor((e.clientY - list.getBoundingClientRect().top + list.scrollTop) / 10)
        )
      );
      if (i === held.at) return;
      held.at = i;
      held.moved = true;
      list.classList.add('drag');
      s.marks.forEach((m, k) => m.node.classList.toggle('at', k === i));
      jump(s, s.marks[i], 'instant');
      point(s, i);
    });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) list.addEventListener(t, drop);
    s.onScroll = () => ask();
    flow.addEventListener('scroll', s.onScroll, { passive: true });
    // a new message far from the rows on screen only makes the page longer
    s.size = new ResizeObserver(() => {
      ask();
      soon();
    });
    s.size.observe(flow);
    if (flow.firstElementChild) s.size.observe(flow.firstElementChild);
    place.append(host);
    return s;
  }
  function close(s) {
    s.size.disconnect();
    s.flow.removeEventListener('scroll', s.onScroll);
    clearTimeout(s.timer);
    s.host.remove();
    strips.delete(s.flow);
  }
  function jump(s, m, how = 'smooth') {
    const p = source(s.flow) || s.props;
    if (how === 'smooth') point(s, -1);
    try {
      how === 'smooth' ? p?.scrollToEntry(m.id, how, { flash: true }) : p?.scrollToEntry(m.id, how);
    } catch (e) {
      console.warn('Kick75 strip: jump failed', e);
    }
  }
  function fill(s, p) {
    s.props = p;
    if (p.entries === s.entries) return;
    s.entries = p.entries;
    s.index = new Map(p.entries.map((e, i) => [e.id, i]));
    const now = [];
    p.entries.forEach((e, i) => {
      if (mine(e)) now.push([e.id, i]);
    });
    if (now.length === s.marks.length && now.every(([id], i) => s.marks[i].id === id)) {
      now.forEach(([, at], i) => {
        s.marks[i].at = at;
      });
      return;
    }
    const old = new Map(s.marks.map((m) => [m.id, m])),
      atEnd = s.list.scrollTop + s.list.clientHeight >= s.list.scrollHeight - 2;
    s.marks = now.map(([id, at]) => {
      const m = old.get(id) || { id, node: el('button') };
      if (!old.has(id)) {
        m.node.type = 'button';
        m.node.tabIndex = -1;
      }
      m.at = at;
      return m;
    });
    s.list.replaceChildren(...s.marks.map((m) => m.node));
    s.lit = '';
    point(s, -1);
    if (atEnd) s.list.scrollTop = s.list.scrollHeight;
  }
  function edges(s) {
    const l = s.list,
      up = Math.min(40, l.scrollTop),
      down = Math.min(40, Math.max(0, l.scrollHeight - l.clientHeight - l.scrollTop));
    l.style.setProperty('--t', up + 'px');
    l.style.setProperty('--b', down + 'px');
  }
  // the messages whose turn is on screen right now
  function light(s, view) {
    let lo = 1 / 0,
      hi = -1;
    for (const n of s.flow.querySelectorAll(ROW)) {
      const r = n.getBoundingClientRect();
      if (!r.height || r.bottom <= view.top + 8 || r.top >= view.bottom - 8) continue;
      const i = s.index.get(n.getAttribute('data-epitaxy-entry'));
      if (i === undefined) continue;
      if (i < lo) lo = i;
      if (i > hi) hi = i;
    }
    if (hi < 0) return;
    let a = 0,
      z = 0;
    s.marks.forEach((m, i) => {
      if (m.at <= lo) a = i;
      if (m.at <= hi) z = i;
    });
    if (s.lit === a + '-' + z) return;
    s.lit = a + '-' + z;
    s.marks.forEach((m, i) => m.node.classList.toggle('on', i >= a && i <= z));
    if (s.over < 0) {
      const l = s.list,
        top = a * 10,
        end = z * 10 + 10;
      if (top < l.scrollTop + 40) l.scrollTop = top - 40;
      else if (end > l.scrollTop + l.clientHeight - 40) l.scrollTop = end + 40 - l.clientHeight;
    }
  }
  function margin(s, view) {
    let left = 1 / 0;
    const seen = s.flow.querySelectorAll(ROW + ' :is(p,li,h1,h2,h3,pre)');
    for (let i = 0; i < seen.length && i < 24; i++) {
      const r = seen[i].getBoundingClientRect();
      if (r.width && r.left < left) left = r.left;
    }
    if (left < 1 / 0) s.room = left - view.left;
    return s.room;
  }
  function point(s, i) {
    if (i === s.over) return;
    s.over = i;
    clearTimeout(s.timer);
    if (i < 0) {
      s.card.classList.remove('show');
      return;
    }
    s.timer = setTimeout(
      () => {
        const m = s.marks[i];
        if (!m || gone) return;
        const until = s.marks[i + 1]?.at ?? s.entries.length;
        let answer = '';
        for (let k = until - 1; k > m.at && !answer; k--) {
          const e = s.entries[k];
          if (e?.author !== 'user' && !e?.synthetic) answer = texts(e).at(-1) || '';
        }
        s.said.textContent = plain(texts(s.entries[m.at]).join('\n\n')) || '…';
        s.reply.textContent = plain(answer);
        const box = s.host.getBoundingClientRect(),
          wide = s.place.clientWidth,
          x = parseFloat(getComputedStyle(s.nav).left) + 40,
          r = m.node.getBoundingClientRect();
        s.card.style.left = x + 'px';
        s.card.style.maxWidth = Math.max(120, Math.min(380, wide - x - 16)) + 'px';
        const h = s.card.offsetHeight,
          y = (r.top + r.bottom) / 2 - box.top - h / 2;
        s.card.style.top = Math.max(12, Math.min(y, box.height - 12 - h)) + 'px';
        s.card.classList.add('show');
      },
      s.card.classList.contains('show') ? 0 : 90
    );
  }
  function draw() {
    frame = 0;
    if (gone || document.hidden) return;
    for (const s of [...strips.values()])
      if (!s.flow.isConnected || !s.host.isConnected || s.flow.closest(PLACE) !== s.place) close(s);
    for (const flow of document.querySelectorAll(FLOW)) {
      if (!flow.getClientRects().length) continue;
      let s = strips.get(flow);
      if (!s) {
        const p = source(flow);
        if (!p || p.entries.filter(mine).length < LEAST) continue;
        if (!(s = open(flow))) continue;
        strips.set(flow, s);
        fill(s, p);
      }
      const view = flow.getBoundingClientRect(),
        room = margin(s, view),
        show = s.marks.length >= LEAST && room >= NEED;
      if (show !== (s.host.style.display === 'block')) s.host.style.display = show ? 'block' : 'none';
      if (!show) continue;
      s.nav.style.setProperty('--x', (room >= 48 ? 16 : Math.max(4, Math.round(room - 32))) + 'px');
      light(s, view);
      edges(s);
    }
  }
  const ask = () => {
    if (!frame && !gone) frame = requestAnimationFrame(draw);
  };
  // New messages and switched conversations: look again soon after the page has changed, at most about three times a second.
  function refresh() {
    wait = 0;
    if (gone || document.hidden) return;
    for (const s of strips.values()) {
      const p = s.flow.isConnected && source(s.flow);
      if (p) fill(s, p);
    }
    ask();
  }
  const soon = () => {
    if (!wait && !gone) wait = setTimeout(refresh, 300);
  };
  const changes = new MutationObserver(() => {
    soon();
    if (strips.size) ask();
  });
  changes.observe(document.body, { childList: true, subtree: true });
  const beat = setInterval(soon, 2000),
    shown = () => {
      if (!document.hidden) soon();
    };
  document.addEventListener('visibilitychange', shown);
  undo.push(() => document.removeEventListener('visibilitychange', shown));
  /* ---------- below the line where the conversation ends, over the message box and beside it, the wheel still moves the conversation, as in Codex ---------- */
  let rest = 0,
    moving = null,
    step = 0;
  function glide() {
    step = 0;
    if (gone || !moving?.isConnected) {
      rest = 0;
      moving = null;
      return;
    }
    // a share of what is left in every frame. Relative, because Claude may shift the page itself while it loads earlier messages.
    const d = Math.abs(rest) < 1.5 ? rest : rest * 0.24;
    moving.scrollTop += d;
    rest -= d;
    if (rest) step = requestAnimationFrame(glide);
    else moving = null;
  }
  function roll(e) {
    if (
      gone ||
      !e.isTrusted ||
      e.defaultPrevented ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.shiftKey ||
      !e.deltaY ||
      Math.abs(e.deltaX) > Math.abs(e.deltaY)
    )
      return;
    const from = e.target?.nodeType === 1 ? e.target : null;
    let flow = null;
    if (!from || from.closest(FLOW + ',[role=dialog],[role=menu],[role=listbox],[data-ccd-terminal]')) return;
    for (let n = from, i = 0; n && n !== document.body && i < 24 && !flow; n = n.parentElement, i++) {
      // a long draft, or anything else that can still move this way, keeps the wheel for itself
      if (
        n.scrollHeight > n.clientHeight + 1 &&
        /auto|scroll/.test(getComputedStyle(n).overflowY) &&
        (e.deltaY < 0 ? n.scrollTop > 0 : n.scrollTop + n.clientHeight < n.scrollHeight - 1)
      )
        return;
      const all = [...n.querySelectorAll(FLOW)].filter((x) => x.getClientRects().length);
      if (all.length > 1) return;
      flow = all[0] || null;
    }
    if (!flow) return;
    const r = flow.getBoundingClientRect();
    if (e.clientY < r.bottom - 1 || e.clientX < r.left - 2 || e.clientX > r.right + 2) return;
    // Claude lets go of the end of the conversation when it sees the wheel turned back
    flow.dispatchEvent(
      new WheelEvent('wheel', {
        deltaY: e.deltaY,
        deltaMode: e.deltaMode,
        clientX: e.clientX,
        clientY: r.bottom - 4,
        bubbles: true,
      })
    );
    const by = e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? flow.clientHeight : 1);
    if (moving !== flow || Math.sign(rest) !== Math.sign(by)) rest = 0;
    moving = flow;
    rest += by;
    if (window.matchMedia?.('(prefers-reduced-motion:reduce)').matches) {
      flow.scrollTop += rest;
      rest = 0;
    } else if (!step) step = requestAnimationFrame(glide);
  }
  window.addEventListener('wheel', roll, { passive: true });
  undo.push(() => {
    window.removeEventListener('wheel', roll);
    cancelAnimationFrame(step);
  });
  const me = (window[KEY] = {
    version: 1,
    count: () => [...strips.values()].map((s) => s.marks.length),
    remove() {
      gone = true;
      changes.disconnect();
      clearInterval(beat);
      clearTimeout(wait);
      cancelAnimationFrame(frame);
      undo.splice(0).forEach((f) => f());
      for (const s of [...strips.values()]) close(s);
      if (window[KEY] === me) delete window[KEY];
    },
  });
  soon();
}

// Kick75 · no empty band under a finished reply. When a turn ends, Claude folds the task list away and keeps the lost height open below the
// last line, up to half the pane, until you scroll back. This asks it to let go through its own "a row folded" event, while the end is in view.
function closeEndSpace() {
  const KEY = Symbol.for('rgby.current.claude.end-space');
  cleanups.push(() => window[KEY]?.remove());

  const FLOW = '[data-testid="epitaxy-virtual-transcript"]',
    BUSY = '[role="feed"][aria-busy="true"]',
    WAITS = '[data-approval-card-root],[data-open-decision]';
  const ended = new Map();
  let timer = 0,
    freed = 0;
  function free(flow, first) {
    if (!flow.isConnected || flow.querySelector(BUSY)) {
      ended.delete(flow);
      return;
    } // the next turn has begun: Claude may hold again
    if (!first && !flow.querySelector('[data-end-hold-spare]')) return; // nothing is held open
    if (flow.querySelector(WAITS) || flow.scrollHeight - flow.clientHeight - flow.scrollTop > 4) return; // a card waits, or you are reading further up
    const mark = getSelection();
    if (mark && !mark.isCollapsed && flow.contains(mark.anchorNode)) return; // never move text that is being selected
    flow.dispatchEvent(new Event('transcript-row-folds'));
    freed++;
  }
  function look() {
    timer = 0;
    for (const [flow, until] of [...ended]) {
      free(flow);
      if (performance.now() > until) ended.delete(flow);
    }
    if (ended.size) timer = setTimeout(look, 150);
  }
  const watch = new MutationObserver((list) => {
    for (const { target, oldValue } of list) {
      if (
        oldValue !== 'true' ||
        target.getAttribute('aria-busy') === 'true' ||
        !target.matches('[role="feed"]')
      )
        continue;
      const flow = target.closest(FLOW);
      if (!flow) continue;
      ended.set(flow, performance.now() + 3000);
      free(flow, true);
    }
    if (ended.size && !timer) timer = setTimeout(look, 150);
  });
  watch.observe(document.body, {
    subtree: true,
    attributes: true,
    attributeOldValue: true,
    attributeFilter: ['aria-busy'],
  });
  const me = (window[KEY] = {
    version: 1,
    freed: () => freed,
    remove() {
      watch.disconnect();
      clearTimeout(timer);
      ended.clear();
      if (window[KEY] === me) delete window[KEY];
    },
  });
}
