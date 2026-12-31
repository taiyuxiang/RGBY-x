// Inspect only candidate controls, in batches. Rectangles stay square even with rounded-full.
function trackCircles() {
  if (!window.ResizeObserver) return () => {};
  const root = document.documentElement,
    all = s => Array.from(document.querySelectorAll(s));
  const prior = root.getAttribute('data-rgby-circles');
  root.setAttribute('data-rgby-circles', 'auto');
  const attr = 'data-rgby-shape',
    tracked = new Set();
  const candidates = [
    '.rounded-full',
    '[class~="!rounded-full"]',
    '[class*="rounded-["]',
    '[class*="--cds-radius:"]',
    '[style*="border-radius" i]',
    '[style*="--cds-radius" i]',
    '[class*="Dot_"]',
    '.cds-dot',
    '.dframe-dot',
    '.status-dot',
    '.cds-radio',
    '.cds-radio-dot',
    '.cds-switch-knob',
    '.cds-slider-stop',
    '.cds-attachment-corner',
    '.cds-attachment-corner > button',
    '.cds-badge[data-cds-badge-shape="pill"]',
    '.cds-reaction',
    '[data-cds="Avatar"]',
    '[data-cds-icon-only]',
    'img',
    'input[type="radio"]',
    'button[aria-label]',
    '[data-testid="chat-input-send"]',
    '[data-testid="code-prompt-send"]',
    '[data-testid="send-button"]',
  ].join(',');
  const pseudos =
    '[class*=":rounded-full"],[data-cds-part=comment] [data-landing],cds-button[busy],#loading,.cds-reaction';
  const hints = candidates + ',' + pseudos;
  const shape = (w, h) => w > 0 && h > 0 && Math.abs(w - h) < 0.5;
  const corners = [
    'borderTopLeftRadius',
    'borderTopRightRadius',
    'borderBottomRightRadius',
    'borderBottomLeftRadius',
  ];
  const covers = (v, side) =>
    v.endsWith('%') ? parseFloat(v) >= 50 : v.endsWith('px') && parseFloat(v) * 2 >= side - 0.2;
  const circular = (s, w, h) =>
    shape(w, h) &&
    corners.every(k => {
      const [x, y = x] = s[k].trim().split(/\s+/);
      return covers(x, w) && covers(y, h);
    });
  function pseudo(n, name) {
    const s = getComputedStyle(n, '::' + name);
    if (s.content === 'none' || s.content === 'normal' || s.display === 'none') return false;
    const pad = side =>
      (parseFloat(s['padding' + side]) || 0) + (parseFloat(s['border' + side + 'Width']) || 0);
    const adjust = s.boxSizing !== 'border-box';
    return circular(
      s,
      parseFloat(s.width) + (adjust ? pad('Left') + pad('Right') : 0),
      parseFloat(s.height) + (adjust ? pad('Top') + pad('Bottom') : 0)
    );
  }
  function measure(entries) {
    const batch = [];
    for (const entry of entries) {
      const n = entry.target;
      if (!tracked.has(n) || !n.isConnected) continue;
      const box = entry.borderBoxSize?.[0],
        w = box?.inlineSize ?? entry.contentRect.width,
        h = box?.blockSize ?? entry.contentRect.height;
      const check = shape(w, h) && n.matches(candidates),
        layers = n.matches(pseudos);
      if (!check && !layers) {
        n.removeAttribute(attr);
        continue;
      }
      batch.push({ n, w, h, check, layers });
    }
    // A single batch, before paint. Never disable the live sheet or touch editor text.
    for (const { n } of batch) n.setAttribute(attr, 'probe');
    try {
      for (const b of batch) {
        const { n, w, h, check, layers } = b,
          tags = [];
        if (check && circular(getComputedStyle(n), w, h)) tags.push('disc');
        if (layers) {
          if (pseudo(n, 'before')) tags.push('before');
          if (pseudo(n, 'after')) tags.push('after');
        }
        b.value = tags.join(' ');
      }
    } finally {
      for (const { n, value } of batch)
        if (value) n.setAttribute(attr, value);
        else n.removeAttribute(attr);
    }
  }
  const sizes = new ResizeObserver(measure);
  function drop(n) {
    if (!tracked.delete(n)) return;
    sizes.unobserve(n);
    n.removeAttribute(attr);
  }
  function consider(n) {
    if (!n.isConnected || !(n instanceof HTMLElement) || !n.matches(hints) || n.closest('svg,math')) {
      drop(n);
      return;
    }
    if (tracked.has(n)) return;
    tracked.add(n);
    sizes.observe(n, { box: 'border-box' });
  }
  const changes = new MutationObserver(records => {
    const fresh = new Set(),
      removed = new Set(),
      again = new Set();
    for (const m of records) {
      if (m.type === 'attributes') {
        const n = m.target;
        if (tracked.has(n) || n.matches(hints)) again.add(n);
        continue;
      }
      for (const n of m.addedNodes) if (n.nodeType === 1) fresh.add(n);
      for (const n of m.removedNodes) if (n.nodeType === 1) removed.add(n);
    }
    for (const n of removed)
      if (!n.isConnected) {
        drop(n);
        if (n.childElementCount) n.querySelectorAll(hints + ', [' + attr + ']').forEach(drop);
      }
    for (const n of fresh)
      if (n.isConnected) {
        consider(n);
        if (n.childElementCount) n.querySelectorAll(hints).forEach(el => consider(el));
      }
    // A class may change the native radius without resizing the box. A style
    // mutation may also arrive before the next frame, e.g. in inactive windows.
    const updated = [];
    for (const n of again) {
      consider(n);
      if (tracked.has(n))
        updated.push({ target: n, contentRect: { width: n.offsetWidth, height: n.offsetHeight } });
    }
    if (updated.length) measure(updated);
  });
  all(hints).forEach(n => consider(n));
  changes.observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: [
      'class',
      'style',
      'busy',
      'data-cds-badge-shape',
      'data-cds-marked',
      'data-cds-icon-only',
      'data-landing',
      'data-testid',
      'aria-label',
    ],
  });
  return () => {
    changes.disconnect();
    sizes.disconnect();
    for (const n of tracked) n.removeAttribute(attr);
    tracked.clear();
    if (prior === null) root.removeAttribute('data-rgby-circles');
    else root.setAttribute('data-rgby-circles', prior);
  };
}
