// Optional hold while reading. Only release native auto-follow;
// never store a transcript, set scrollTop or replace a saved reading position.
function installReading() {
  const host = '.thread-scroll-container';
  const markers =
    '[data-thread-find-target="conversation"],[data-turn-transcript="live"],[data-turn-response="answer"],[data-chatgpt-assistant-response],[data-chatgpt-agent-turn-start],[data-live-response-surface]';
  const active = '[data-app-shell-active-page="true"]';
  const pending = new Set();

  function release(scroller) {
    if (
      !scroller?.isConnected ||
      scroller.hasAttribute('data-thread-reading') ||
      scroller.closest('[data-app-shell-active-page="false"],[inert],[hidden]')
    )
      return;
    // Both desktop modes expose the same provider immediately above the viewport.
    const slot = Object.keys(scroller).find(k => k.startsWith('__reactFiber$'));
    let f = scroller[slot];
    for (let depth = 0; f && depth < 8; depth++, f = f.return) {
      const c = f.memoizedProps?.value;
      if (
        typeof c?.holdViewport !== 'function' ||
        typeof c.getScrollElement !== 'function' ||
        typeof c.shouldFollowContentGrowth !== 'function' ||
        c.getScrollElement() !== scroller
      )
        continue;
      // Pending tool rows can re-arm follow via the response spacer even before
      // the main controller starts following. Leave off-bottom readers alone.
      if (c.shouldFollowContentGrowth()) c.holdViewport();
      else if (
        c.getLastScrollDistanceFromBottomPx?.() <= 1 &&
        scroller.querySelector('[data-turn-transcript="live"]')
      )
        c.getResponseSpacer?.()?.holdViewport?.();
      return;
    }
  }
  function queue(el) {
    const scroller = el.matches(active) ? el.querySelector(host) : el.closest(host);
    if (scroller) pending.add(scroller);
  }
  function flush() {
    for (const s of pending) release(s);
    pending.clear();
  }
  function leave() {
    for (const s of document.querySelectorAll('main ' + host)) release(s);
  }
  function end(e) {
    // The down arrow and End still perform a single native jump.
    if (e.target.matches?.(host)) release(e.target);
  }
  window.addEventListener('blur', leave);
  document.addEventListener('scrollend', end, true);
  const observer = new MutationObserver(records => {
    for (const change of records) {
      const target = change.target;
      if (target.matches?.(active) || target.closest?.(markers)) queue(target);
      for (const n of change.addedNodes)
        if (n.nodeType === 1) {
          if (n.matches(markers + ',' + active)) queue(n);
          else if (n.childElementCount) n.querySelectorAll(markers).forEach(queue);
        }
    }
    flush();
  });
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-app-shell-active-page'],
  });
  leave();
  return () => {
    observer.disconnect();
    pending.clear();
    window.removeEventListener('blur', leave);
    document.removeEventListener('scrollend', end, true);
  };
}
