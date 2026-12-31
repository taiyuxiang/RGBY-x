// Do not manufacture a zero or a full circle when the native meter is absent or invalid.
function installContextRing() {
  const selector = '[data-testid="composer-context-meter"]';
  const flag = 'data-rgby-usage',
    svgNS = 'http://www.w3.org/2000/svg';
  const tracked = new Map(),
    length = 12 * Math.PI;
  function element(name, values) {
    const n = document.createElementNS(svgNS, name);
    for (const [k, v] of Object.entries(values)) n.setAttribute(k, v);
    return n;
  }
  function create() {
    const g = element('svg', {
      width: 14,
      height: 14,
      viewBox: '0 0 14 14',
      'aria-hidden': 'true',
      [flag]: 'ring',
    });
    g.style.cssText = 'flex:none;transform:rotate(-90deg)';
    const arc = { cx: 7, cy: 7, r: 6, fill: 'none', 'stroke-width': 2 };
    g.append(
      element('circle', { ...arc, stroke: 'var(--cds-border-strong, #707070)' }),
      element('circle', { ...arc, 'stroke-linecap': 'round', 'stroke-dasharray': length })
    );
    return g;
  }
  function restore(el) {
    const owned = tracked.get(el);
    if (!owned) return;
    owned.remove();
    el.removeAttribute(flag);
    tracked.delete(el);
  }
  function draw(el) {
    if (!el.isConnected || !el.matches(selector) || (el.hasAttribute(flag) && !tracked.has(el))) {
      return restore(el);
    }
    const bars = el.querySelectorAll(':scope > span');
    const bar = bars[0],
      width = bar?.style.width?.trim();
    if (
      bars.length !== 1 ||
      !width ||
      !/^(?:\d+(?:\.\d+)?|\.\d+)%$/.test(width) ||
      bar.childElementCount ||
      bar.textContent.trim() ||
      bar.hasAttribute('aria-label') ||
      bar.hasAttribute('role') ||
      bar.hasAttribute('tabindex') ||
      el.childElementCount !== (tracked.get(el)?.parentElement === el ? 2 : 1)
    )
      return restore(el);
    const pct = Number.parseFloat(width);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) return restore(el);
    let ring = tracked.get(el);
    if (!ring || ring.parentElement !== el || ring.childElementCount !== 2) {
      restore(el);
      ring = create();
      tracked.set(el, ring);
      el.append(ring);
      el.setAttribute(flag, '');
    }
    const stroke =
      bar.style.backgroundColor ||
      (pct >= 90
        ? 'var(--cds-fill-danger, #db5353)'
        : pct >= 75
          ? 'var(--cds-fill-warning, #d5a04f)'
          : 'var(--cds-fill-accent, #D97757)');
    const arc = ring.lastElementChild;
    for (const [k, v] of [
      ['stroke-dashoffset', String(length * (1 - pct / 100))],
      ['stroke', pct ? stroke : 'none'],
    ]) {
      if (arc.getAttribute(k) !== v) arc.setAttribute(k, v);
    }
  }
  const watch = new MutationObserver(records => {
    const pending = new Set();
    let lost = false;
    for (const r of records) {
      if (tracked.has(r.target)) pending.add(r.target);
      const node = r.target.nodeType === 1 ? r.target : r.target.parentElement;
      if (node?.parentElement?.matches(selector)) pending.add(node.parentElement);
      if (r.type === 'attributes') {
        if (r.target.matches(selector)) pending.add(r.target);
        continue;
      }
      if (r.removedNodes.length) lost = true;
      for (const n of r.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (n.matches(selector)) pending.add(n);
        if (n.childElementCount) n.querySelectorAll(selector).forEach(el => pending.add(el));
      }
    }
    if (lost) for (const el of tracked.keys()) if (!el.isConnected) restore(el);
    pending.forEach(draw);
  });
  document.querySelectorAll(selector).forEach(draw);
  watch.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
    attributeFilter: ['style', 'role', 'aria-label', 'data-testid', 'tabindex'],
  });
  return () => {
    watch.disconnect();
    for (const el of [...tracked.keys()]) restore(el);
  };
}
