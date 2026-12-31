// Replace a context-ring tooltip only while the counter and its own drawn arc agree.
// Without exact numbers (including on a new client build) preserve the native interaction.
function installUsageTip() {
  const controller = new AbortController();
  const listeners = { capture: true, passive: true, signal: controller.signal };
  const integer = new Intl.NumberFormat('en-US');
  const scope = '[data-codex-composer-root],[data-composer-body]';
  const track = ':scope > svg > circle[stroke-dasharray="100"][stroke-dashoffset]';
  let host, tip, hover, timer;
  function label(ring) {
    const wrap = ring?.parentElement,
      circle = ring?.querySelector(track);
    if (!circle || !wrap) return;
    const prop = Object.keys(wrap).find(k => k.startsWith('__reactProps$'));
    const child = prop && wrap[prop]?.children;
    const info = (Array.isArray(child) ? child.find(x => x?.props?.contextUsage) : child)?.props?.contextUsage;
    if (!info) return;
    const { usedTokens: used, contextWindow: limit } = info;
    if (!Number.isSafeInteger(used) || !Number.isSafeInteger(limit) || used < 0 || limit < 1 || used > limit)
      return;
    const percent = (100 * used) / limit;
    const arc = 100 - Number(circle.getAttribute('stroke-dashoffset'));
    if (!Number.isFinite(arc) || Math.abs(arc - percent) > 0.0001) return;
    return integer.format(used) + '/' + integer.format(limit) + ' tokens (' + percent.toFixed(2) + '%)';
  }
  function hide() {
    clearTimeout(timer);
    hover?.abort();
    hover = null;
    updates.disconnect();
    removal.disconnect();
    resize?.disconnect();
    host?.removeAttribute('data-rgby-meter');
    host = null;
    tip?.remove();
    tip = null;
  }
  function refresh() {
    const ring = host?.firstElementChild;
    if (!ring?.isConnected || !ring.closest(scope)) return hide();
    const text = label(ring),
      rect = ring.getBoundingClientRect();
    if (!text || !rect.width || !rect.height) return hide();
    if (!tip) {
      tip = document.createElement('div');
      tip.id = 'rgby-usage-tooltip';
      tip.setAttribute('role', 'tooltip');
      tip.dir = 'ltr';
      document.body.append(tip);
    }
    tip.replaceChildren(document.createTextNode(text));
    const scale = tip.currentCSSZoom || 1;
    tip.style.fontSize = (12 * (ring.currentCSSZoom || 1)) / scale + 'px';
    tip.style.left = tip.style.top = '0px';
    const box = tip.getBoundingClientRect();
    const x = Math.max(6, Math.min(rect.left + rect.width / 2 - box.width / 2, innerWidth - box.width - 6));
    const above = rect.top - box.height - 7;
    const y = above >= 6 ? above : Math.max(6, Math.min(innerHeight - box.height - 6, rect.bottom + 7));
    tip.style.left = (x - box.left) / scale + 'px';
    tip.style.top = (y - box.top) / scale + 'px';
  }
  const updates = new MutationObserver(refresh);
  const removal = new MutationObserver(() => {
    if (!host?.isConnected) hide();
  });
  const resize = window.ResizeObserver ? new ResizeObserver(refresh) : null;
  function over(e) {
    if (e.pointerType === 'touch' || window.matchMedia?.('(forced-colors: active)').matches) return;
    const ring = e.target.closest?.('[role="img"]') || e.target.firstElementChild;
    const p = ring?.parentElement;
    if (
      !p ||
      p === host ||
      p.tagName !== 'SPAN' ||
      p.childElementCount !== 1 ||
      ring.getAttribute('role') !== 'img' ||
      !p.closest(scope) ||
      p.hasAttribute('data-rgby-meter') ||
      !label(ring) ||
      (!tip && document.getElementById('rgby-usage-tooltip'))
    )
      return;
    hide();
    host = p;
    host.setAttribute('data-rgby-meter', '');
    hover = new AbortController();
    const opts = { capture: true, passive: true, signal: hover.signal };
    p.addEventListener('pointerleave', hide, opts);
    p.addEventListener('pointercancel', hide, opts);
    window.addEventListener('blur', hide, opts);
    window.addEventListener('resize', hide, opts);
    document.addEventListener('visibilitychange', hide, opts);
    document.addEventListener('pointerdown', hide, opts);
    document.addEventListener(
      'keydown',
      ev => {
        if (ev.key === 'Escape') hide();
      },
      opts
    );
    timer = setTimeout(() => {
      refresh();
      if (!host) return;
      updates.observe(p, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['stroke-dashoffset', 'aria-label'],
      });
      removal.observe(document.body, { subtree: true, childList: true });
      resize?.observe(p);
    }, 140);
  }
  document.addEventListener('pointerover', over, listeners);
  return () => {
    hide();
    controller.abort();
  };
}
