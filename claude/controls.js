// Kick75 · window buttons. As soon as another window is in front, Claude paints minimize, maximize and close at 35 % of white
// instead of #c2c2c2. They lie on a clear ground, so the page draws the same three signs beneath them and together they keep their strength.
function windowSigns() {
  const name = Symbol.for('rgby.current.claude.signs'),
    root = document.documentElement,
    P = '--k75-window-signs';
  // The signs as Electron draws them. W: width of the window in Windows units, s: device pixels per unit, k: device pixels per page pixel.
  function path(W, s, k, max) {
    const n = Math.round(10 * s),
      w = Math.round(s),
      mid = (u) => Math.floor((Math.ceil(u * s) - n) / 2);
    const x = Math.round((W - 137) * s),
      y = (max ? 0 : Math.round(s)) + mid(max ? 44 : 43),
      A = x + mid(45),
      B = x + 45 * s + mid(46),
      C = x + 91 * s + mid(46);
    const q = (v) => +(v / k).toFixed(4),
      p = (a, b) => q(a) + ' ' + q(b),
      arc = (r, way, a, b) => 'A' + q(r) + ' ' + q(r) + ' 0 0 ' + way + ' ' + p(a, b);
    const bar = (a, b, c, d) => 'M' + p(a, b) + 'L' + p(c, b) + 'L' + p(c, d) + 'L' + p(a, d) + 'Z';
    // a frame: the outer line one way round, the inner line the other way
    const frame = (a, b, m) => {
      const R = 1.5 * w,
        i = 0.5 * w,
        c = a + w,
        d = b + w,
        l = m - 2 * w;
      return (
        'M' +
        p(a + R, b) +
        'L' +
        p(a + m - R, b) +
        arc(R, 1, a + m, b + R) +
        'L' +
        p(a + m, b + m - R) +
        arc(R, 1, a + m - R, b + m) +
        'L' +
        p(a + R, b + m) +
        arc(R, 1, a, b + m - R) +
        'L' +
        p(a, b + R) +
        arc(R, 1, a + R, b) +
        'Z' +
        'M' +
        p(c + i, d) +
        arc(i, 0, c, d + i) +
        'L' +
        p(c, d + l - i) +
        arc(i, 0, c + i, d + l) +
        'L' +
        p(c + l - i, d + l) +
        arc(i, 0, c + l, d + l - i) +
        'L' +
        p(c + l, d + i) +
        arc(i, 0, c + l - i, d) +
        'Z'
      );
    };
    const a = Math.round(A),
      b = y + Math.floor(n / 2) + Math.floor(-w / 2);
    let t = bar(a, b, a + n, b + w);
    if (max) {
      // two frames, one behind the other
      const g = Math.floor(2 * s),
        e = B + n,
        m = y + n - g,
        r = 1.5 * w,
        R = 2.5 * s + w / 2,
        i = 2.5 * s - w / 2;
      const f = Math.sqrt(r * r - (r - w) * (r - w));
      t +=
        frame(B, y + g, n - g) +
        'M' +
        p(B + g + r - f, y + w) +
        arc(r, 1, B + g + r, y) +
        'L' +
        p(e - R, y) +
        arc(R, 1, e, y + R) +
        'L' +
        p(e, m - r) +
        arc(r, 1, e - w, m - r + f) +
        'L' +
        p(e - w, y + R) +
        arc(i, 0, e - R, y + w) +
        'Z';
    } else t += frame(B, y, n);
    // the cross has hard edges: whole pixels, row by row
    const h = w * Math.SQRT1_2,
      c = Math.round(C);
    for (let j = 0; j < n; j++)
      for (const at of [C + j + 0.5, C + n - j - 0.5]) {
        let from = null,
          to = null;
        for (let i = 0; i < n; i++) {
          const v = c + i + 0.5;
          if (v >= at - h && v < at + h) {
            from ??= c + i;
            to = c + i + 1;
          }
        }
        if (from !== null) t += bar(from, y + j, to, y + j + 1);
      }
    return 'path("' + t + '")';
  }
  function draw() {
    const k = devicePixelRatio,
      s = outerWidth > 0 ? Math.round((4 * k * innerWidth) / outerWidth) / 4 || k : k,
      z = k / s,
      W = Math.round(Math.max(innerWidth, root.getBoundingClientRect().width) * z);
    const max = W >= screen.availWidth && innerHeight * z >= screen.availHeight - 1;
    // Claude tells the page where the row of buttons begins. If it is not 137 units wide (full screen, or another shape after an update), draw nothing.
    const row = (innerWidth - parseFloat(getComputedStyle(root).getPropertyValue('--k75-buttons-at'))) * z;
    const next = Math.abs(row - 137) < 1.5 ? path(W, s, k, max) : 'inset(100%)';
    if (root.style.getPropertyValue(P) !== next) root.style.setProperty(P, next);
  }
  const watch = new MutationObserver(draw);
  watch.observe(root, { attributes: true, attributeFilter: ['data-window-active', 'style'] });
  addEventListener('resize', draw);
  draw();
  window[name] = () => {
    watch.disconnect();
    removeEventListener('resize', draw);
    root.style.removeProperty(P);
    delete window[name];
  };

  cleanups.push(window[name]);
}

// Kick75 · the small bar on selected text is drawn with "Quote" first (current.css, order). Claude's arrow keys follow the page source; here they follow what is seen.
function orderSelectionBar() {
  const KEY = Symbol.for('rgby.current.claude.bar'),
    BAR = '[data-selection-bar-escape] > .contents > [data-cds="EditorToolbar"]';
  cleanups.push(() => window[KEY]?.remove());
  const keys = (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || !e.target.closest) return;
    const bar = e.target.closest(BAR),
      me = e.target.closest('button');
    if (!bar || !me) return;
    const all = [...bar.querySelectorAll('button')]
      .filter((b) => b.getClientRects().length && !b.disabled)
      .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    if (!all.includes(me) || all.length < 2) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    all[(all.indexOf(me) + step + all.length) % all.length]?.focus({ preventScroll: true });
  };
  document.addEventListener('keydown', keys, true);
  window[KEY] = {
    remove() {
      document.removeEventListener('keydown', keys, true);
      delete window[KEY];
    },
  };
}
