// Only inspect activity labels and explicitly selected presentation hooks.
function decorateCodex(options) {
  const block = '[data-live-response-surface] [data-activity-text-slot]';
  const labels = block + ' [class*="cadencedShimmer-"]';
  const profiles =
    'aside button[class*="data-profile-label-with-subtitle"] .text-start > .truncate:first-child,' +
    'aside [data-sidebar-cycle-item] .text-fade-truncate';
  const chips =
    ':is([data-user-message-bubble],[data-local-conversation-user-anchor]) ' +
    ':is([skill-mention-name],[data-prompt-link-label][data-prompt-link-href])';
  const customName = options.profileAlias.trim().slice(0, 64);
  const mute = options.compact && options.mutedSkill.trim();
  const active = new Map(),
    others = new Map();
  let frame = null,
    stopped = false;
  function decorate(el, name, value) {
    if (!others.has(el)) others.set(el, [name, el.getAttribute(name)]);
    if (el.getAttribute(name) !== value) el.setAttribute(name, value);
  }
  function restore(el) {
    const [name, old] = others.get(el);
    if (old === null) el.removeAttribute(name);
    else el.setAttribute(name, old);
    others.delete(el);
  }
  function clear(el) {
    const strip = active.get(el);
    strip.remove();
    el.removeAttribute('data-rgby-thinking');
    active.delete(el);
  }
  function thinking(el) {
    const label = el.firstChild;
    return (
      !el.closest('[data-activity-outgoing],[inert],[aria-hidden="true"]') &&
      label?.nodeType === 3 &&
      /^(正在思考|思考中|Thinking|Reasoning)(?:\.{3}|…)?$/i.test(label.data.trim()) &&
      [...el.childNodes]
        .slice(1)
        .every(n => n.nodeType === 1 && (n === active.get(el) || n.matches('[class*="cadencedShimmerSweep-"]')))
    );
  }
  function paint() {
    frame = null;
    if (stopped) return;
    for (const [el, strip] of active) {
      if (!el.isConnected || !el.matches(labels) || strip.parentElement !== el || !thinking(el)) clear(el);
    }
    if (options.reasoning)
      for (const el of document.querySelectorAll(labels)) {
        if (active.has(el) || el.hasAttribute('data-rgby-thinking') || !thinking(el)) continue;
        const strip = document.createElement('span');
        strip.setAttribute('aria-hidden', 'true');
        strip.setAttribute('data-rgby-letters', '');
        for (const ch of 'reasoning...') {
          const glyph = document.createElement('span');
          glyph.setAttribute('data-rgby-glyph', ch);
          glyph.style.setProperty('--k-delay', strip.childElementCount * 95 + 'ms');
          strip.append(glyph);
        }
        active.set(el, strip);
        el.setAttribute('data-rgby-thinking', '');
        el.append(strip);
      }
    const keep = new Set();
    if (customName)
      for (const el of document.querySelectorAll(profiles)) {
        if (el.closest('[data-app-action-sidebar-thread-row],[data-sidebar-archive-chatgpt-id]')) continue;
        keep.add(el);
        decorate(el, 'data-rgby-profile', customName);
      }
    if (mute)
      for (const el of document.querySelectorAll(chips)) {
        const legacy =
          el.getAttribute('data-prompt-link-label') === '$' + mute &&
          (el.getAttribute('data-prompt-link-href') || '').replaceAll('\\', '/').split('/').includes(mute);
        if (el.getAttribute('skill-mention-name') !== mute && !legacy) continue;
        keep.add(el);
        decorate(el, 'data-rgby-muted-chip', '');
      }
    for (const el of others.keys()) if (!keep.has(el)) restore(el);
    labelObserver.disconnect();
    for (const slot of document.querySelectorAll(block)) {
      labelObserver.observe(slot, { subtree: true, characterData: true });
    }
  }
  function schedule() {
    if (!stopped && frame === null) frame = requestAnimationFrame(paint);
  }
  const labelObserver = new MutationObserver(schedule);
  const targets =
    '[data-activity-text-slot],[data-live-response-surface]' +
    (customName ? ',aside,' + profiles : '') +
    (mute ? ',[skill-mention-name],[data-prompt-link-label]' : '');
  const observer = new MutationObserver(records => {
    for (const r of records) {
      if (
        r.type === 'attributes' ||
        r.target.closest?.(targets) ||
        [...r.addedNodes, ...r.removedNodes].some(
          el => el.nodeType === 1 && (el.matches(targets) || el.querySelector(targets))
        )
      ) {
        schedule();
        break;
      }
    }
  });
  paint();
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: [
      'data-activity-outgoing',
      'data-activity-text-slot',
      'data-live-response-surface',
      'skill-mention-name',
      'data-prompt-link-label',
      'data-prompt-link-href',
      'inert',
      'aria-hidden',
    ],
  });
  return () => {
    stopped = true;
    observer.disconnect();
    labelObserver.disconnect();
    if (frame !== null) cancelAnimationFrame(frame);
    for (const el of active.keys()) clear(el);
    for (const el of others.keys()) restore(el);
  };
}
