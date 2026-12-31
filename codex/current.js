// Current uses the window-local row order, with the same digest protocol as Personal.
function startCurrent() {
  const row =
    '[data-app-action-sidebar-thread-row],[data-sidebar-archive-thread-id],[data-sidebar-archive-chatgpt-id]';
  const recent =
    '[data-app-action-sidebar-section-heading="Recents"],[data-app-action-sidebar-section-heading="Recent"],[data-app-action-sidebar-section-heading="最近"],[data-sidebar-project-container-id="chats"]';
  const selected =
    '[aria-current="page"],[data-app-action-sidebar-thread-active="true"],[aria-selected="true"]';
  const palette = ['red', 'yellow', 'green', 'blue'];
  const marked = new Set();
  let first,
    rotation = 0,
    frame;
  const update = () => {
    if (!frame && !disposed) frame = requestAnimationFrame(paint);
  };
  const peers = options.syncWindows && openWindowPalette(app, update);
  function identity(el) {
    const chat = el.getAttribute('data-sidebar-archive-chatgpt-id');
    if (chat) return 'g:' + chat;
    const id =
      el.getAttribute('data-sidebar-archive-thread-id') ||
      el.getAttribute('data-app-action-sidebar-thread-id');
    return id ? 'c:' + (el.getAttribute('data-app-action-sidebar-thread-host-id') || '') + ':' + id : el;
  }
  function reset(el) {
    el.removeAttribute('data-k75-tone');
    el.removeAttribute('data-k75-peer');
    marked.delete(el);
  }
  function paint() {
    frame = 0;
    const rows = new Map(),
      recents = new Set();
    let active = null;
    for (const el of document.querySelectorAll('aside :is(' + row + ')')) {
      if (el.closest('[data-sidebar-thread-drag-overlay],[data-nav-item],[data-group-toggle]')) continue;
      const id = identity(el);
      rows.set(el, id);
      if (el.matches(selected)) active ??= id;
      if (
        el.closest(recent) &&
        !el.closest(
          '[data-pinned="true"],[data-app-action-sidebar-thread-pinned="true"],[data-pinned-family]'
        )
      )
        recents.add(el);
    }
    const order = [...new Set([...recents].map((el) => rows.get(el)))];
    const top = order[0] ?? null;
    const advanced = !!(top && first && first !== top && order.includes(first));
    first = top;
    if (peers) rotation = peers.update(first, active, advanced, [...rows.values()]);
    else if (advanced) rotation = (rotation + 1) % palette.length;
    const hues = new Map(order.map((id, i) => [id, palette[(i + rotation) % palette.length]]));
    for (const el of marked) if (!rows.has(el)) reset(el);
    for (const [el, id] of rows) {
      marked.add(el);
      if (recents.has(el)) el.setAttribute('data-k75-tone', hues.get(id));
      else el.removeAttribute('data-k75-tone');
      el.toggleAttribute('data-k75-peer', !!peers && peers.contains(id));
    }
  }
  const observer = new MutationObserver((changes) => {
    if (
      changes.some(
        (c) =>
          c.target.closest?.('aside') ||
          [...c.addedNodes, ...c.removedNodes].some(
            (n) => n.nodeType === 1 && (n.matches('aside') || n.querySelector('aside'))
          )
      )
    )
      update();
  });
  cleanups.push(() => {
    observer.disconnect();
    if (frame) cancelAnimationFrame(frame);
    if (peers) peers.close();
    for (const el of marked) reset(el);
  });
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributeFilter: [
      'aria-current',
      'aria-selected',
      'data-app-action-sidebar-thread-id',
      'data-app-action-sidebar-thread-host-id',
      'data-app-action-sidebar-thread-active',
      'data-sidebar-archive-chatgpt-id',
      'data-sidebar-archive-thread-id',
      'data-app-action-sidebar-section-heading',
      'data-pinned',
      'data-app-action-sidebar-thread-pinned',
    ],
  });
  paint();
  if (options.sidebarGuard) cleanups.push(protectSidebarTargets());
  for (const [name, install] of [
    ['labels', followLabels],
    ['agent-dots', followAgentDots],
    ['usage', installUsageTip],
    ['menu', installMenu],
  ]) {
    const id = Symbol.for('rgby.current.' + name);
    if (window[id]) continue;
    cleanups.push(() => window[id]?.dispose());
    install();
  }
}
