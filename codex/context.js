function installUsageTip() {
  // Renderer-only breakdown from the same ring. Never start a compaction.
  const key = Symbol.for('rgby.current.usage');
  if (window[key] || !document.body) return;
  const root = document.documentElement;
  const signal = new AbortController();
  const activeOps = { capture: true, passive: true, signal: signal.signal };
  const integer = new Intl.NumberFormat('en-US');
  const track = ':scope > svg > circle[stroke-dasharray="100"][stroke-dashoffset]';
  let host = null,
    tip = null,
    timer = 0,
    hover = null;
  function numbers(ring) {
    const wrap = ring?.parentElement;
    const circle = ring?.querySelector(track);
    if (!circle || !wrap) return;
    // The parent carries the committed props of this exact ring, not an app-wide active thread.
    const prop = Object.keys(wrap).find((k) => k.startsWith('__reactProps$'));
    const child = wrap[prop]?.children;
    const data = (Array.isArray(child) ? child.find((x) => x?.props?.contextUsage) : child)?.props
      ?.contextUsage;
    const { usedTokens: used, contextWindow: limit } = data || {};
    if (!Number.isSafeInteger(used) || used < 0 || !Number.isSafeInteger(limit) || limit <= 0 || used > limit)
      return;
    const percent = 100 * (used / limit);
    // If React is switching conversations, never show stale data over the new arc.
    const arc = 100 - Number(circle.getAttribute('stroke-dashoffset'));
    if (!Number.isFinite(arc) || Math.abs(arc - percent) > 0.0001) return;
    return { used, limit, percent };
  }
  function value(ring) {
    const n = numbers(ring);
    return (
      n && integer.format(n.used) + '/' + integer.format(n.limit) + ' tokens (' + n.percent.toFixed(2) + '%)'
    );
  }
  function hide() {
    clearTimeout(timer);
    hover?.abort();
    hover = null;
    updates.disconnect();
    sizes?.disconnect();
    tip?.remove();
    tip = null;
    host = null;
  }
  function refresh() {
    const ring = host?.firstElementChild;
    if (!ring?.isConnected || !root.hasAttribute('data-kick75')) return hide();
    const rect = ring.getBoundingClientRect();
    const label = value(ring);
    if (!label || !rect.width || !rect.height || getComputedStyle(ring).pointerEvents !== 'none')
      return hide();
    if (!tip) {
      tip = document.createElement('div');
      tip.id = 'k75-usage-tooltip';
      tip.setAttribute('role', 'tooltip');
      tip.dir = 'ltr';
      document.body.append(tip);
    }
    tip.textContent = label;
    const scale = ring.currentCSSZoom || 1;
    const z = tip.currentCSSZoom || 1;
    tip.style.fontSize = (12 * scale) / z + 'px';
    tip.style.left = '0px';
    tip.style.top = '0px';
    const box = tip.getBoundingClientRect();
    const x = Math.max(6, Math.min(rect.left + rect.width / 2 - box.width / 2, innerWidth - box.width - 6));
    const above = rect.top - box.height - 7;
    const y = above >= 6 ? above : Math.min(innerHeight - box.height - 6, rect.bottom + 7);
    tip.style.left = (x - box.left) / z + 'px';
    tip.style.top = (y - box.top) / z + 'px';
  }
  const updates = new MutationObserver(refresh);
  const sizes = window.ResizeObserver ? new ResizeObserver(refresh) : null;
  function over(e) {
    if (e.pointerType === 'touch') return;
    const p = e.target;
    if (p === host || p?.tagName !== 'SPAN' || p.childElementCount !== 1) return;
    const ring = p.firstElementChild;
    if (
      ring.getAttribute('role') !== 'img' ||
      !ring.querySelector(track) ||
      !p.closest('[data-codex-composer-root],[data-composer-body]')
    )
      return;
    if (from === p) return;
    hide();
    host = p;
    hover = new AbortController();
    const options = { capture: true, passive: true, signal: hover.signal };
    p.addEventListener('pointerleave', hide, options);
    p.addEventListener('pointercancel', hide, options);
    window.addEventListener('blur', hide, options);
    window.addEventListener('resize', hide, options);
    document.addEventListener('visibilitychange', hide, options);
    document.addEventListener('pointerdown', hide, options);
    document.addEventListener(
      'keydown',
      (ev) => {
        if (ev.key === 'Escape') hide();
      },
      options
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
      sizes?.observe(p);
    }, 140);
  }
  document.addEventListener('pointerover', over, activeOps);
  /* ---------- a click on the ring opens the same panel as in the Claude window. Only numbers Codex reports itself; nothing is read from the chat. ---------- */

  const whole = (n) => Number.isSafeInteger(n) && n >= 0;
  let panel = null,
    from = null,
    shut = null;
  const short = (n) => (n < 10000 ? integer.format(n) : Math.round(n / 1000) / 10 + '万'),
    share = (n, all) => ((100 * n) / all).toFixed(1) + '%';
  function report(span) {
    const ring = span?.firstElementChild,
      shown = ring && numbers(ring);
    if (!shown) return null;
    const start = span[Object.keys(span).find((k) => k.startsWith('__reactFiber$'))];
    for (let f = start, i = 0; f && i < 40; f = f.return, i++)
      for (const g of [f, f.alternate]) {
        for (const cache of g?.updateQueue?.memoCache?.data || []) {
          if (!Array.isArray(cache)) continue;
          const u = cache.find(
            (o) =>
              o &&
              typeof o === 'object' &&
              o.last &&
              whole(o.last.totalTokens) &&
              o.modelContextWindow === shown.limit &&
              Math.min(o.last.totalTokens, shown.limit) === shown.used
          );
          if (!u) continue;

          return { ...shown, last: u.last };
        }
      }
    return { ...shown, last: null };
  }
  const make = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  function close() {
    shut?.abort();
    shut = null;
    panel?.remove();
    panel = null;
    from?.removeAttribute('data-k75-context-open');
    from = null;
  }
  function row(color, name, tokens, percent, sub) {
    const r = make('div', 'k75c-row' + (sub ? ' k75c-sub' : ''));
    const s = make('i', 'k75c-square');
    if (color) s.style.background = color;
    else s.style.visibility = 'hidden';
    r.append(
      s,
      make('span', 'k75c-name', name),
      make('span', 'k75c-number', tokens),
      make('span', 'k75c-share', percent)
    );
    return r;
  }
  function draw() {
    if (!panel) return;
    const d = report(from);
    if (!d) {
      close();
      return;
    }
    const { used, limit } = d,
      rows = [];
    const l = d.last,
      sum =
        l &&
        whole(l.inputTokens) &&
        whole(l.cachedInputTokens) &&
        whole(l.outputTokens) &&
        l.cachedInputTokens <= l.inputTokens &&
        l.inputTokens > 0 &&
        l.inputTokens + l.outputTokens === l.totalTokens &&
        l.totalTokens <= limit;
    if (sum) {
      rows.push(
        { c: '#4489e6', n: '缓存输入', v: l.cachedInputTokens },
        { c: '#da6e30', n: '新输入', v: l.inputTokens - l.cachedInputTokens },
        { c: '#43a288', n: '输出', v: l.outputTokens }
      );
      if (whole(l.reasoningOutputTokens) && l.reasoningOutputTokens <= l.outputTokens)
        rows.push({ sub: 1, n: '其中推理', v: l.reasoningOutputTokens });
    } else rows.push({ c: '#4489e6', n: '已使用', v: used });

    const free = limit - used;
    panel.replaceChildren();
    panel.append(make('div', 'k75c-title', '上下文'));
    const head = make('div', 'k75c-line');
    head.append(
      make('span', '', `已使用 ${Math.round((100 * used) / limit)}%`),
      make('span', 'k75c-soft', short(used) + ' / ' + short(limit))
    );
    panel.append(head);
    const bar = make('div', 'k75c-bar');
    for (const r of rows)
      if (!r.sub && r.v) {
        const p = make('i');
        p.style.cssText = `background:${r.c};width:${(100 * r.v) / limit}%`;
        bar.append(p);
      }

    panel.append(bar);
    for (const r of rows) panel.append(row(r.sub ? null : r.c, r.n, short(r.v), share(r.v, limit), r.sub));
    panel.append(make('div', 'k75c-gap'));
    panel.append(row('#383635', '剩余窗口', integer.format(free), share(free, limit)));

    place();
  }
  function place() {
    if (!panel || !from?.isConnected) return;
    const r = from.firstElementChild.getBoundingClientRect(),
      z = panel.currentCSSZoom || 1,
      mid = (r.left + r.right) / 2;
    panel.style.maxHeight = Math.max(160, (r.top - 14 - 8) / z) + 'px';
    panel.style.left = panel.style.top = '0px';
    const p = panel.getBoundingClientRect();
    panel.style.left =
      (Math.max(8, Math.min(innerWidth - 8 - p.width, mid + 12 - p.width)) - p.left) / z + 'px';
    panel.style.top = (Math.max(8, r.top - 14 - p.height) - p.top) / z + 'px';
  }
  const ringOf = (t) => {
    const p = t?.closest?.('span');
    return p &&
      p.childElementCount === 1 &&
      p.firstElementChild.getAttribute('role') === 'img' &&
      p.firstElementChild.querySelector(track) &&
      p.closest('[data-codex-composer-root],[data-composer-body]')
      ? p
      : null;
  };
  function open(span) {
    close();
    hide();
    if (!report(span)) return;
    from = span;
    span.setAttribute('data-k75-context-open', '');
    panel = make('div');
    panel.id = 'k75-context-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', '上下文');
    panel.tabIndex = -1;
    document.body.append(panel);
    shut = new AbortController();
    const o = { capture: true, signal: shut.signal };
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (!panel?.contains(e.target) && !from?.contains(e.target)) close();
      },
      o
    );
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          close();
        }
      },
      o
    );
    window.addEventListener('resize', place, o);
    const w = new MutationObserver(() => {
      if (!from?.isConnected) {
        close();
        return;
      }
      draw();
    });
    w.observe(span, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['stroke-dashoffset', 'aria-label'],
    });
    const gone = setInterval(() => {
      if (!from?.isConnected) close();
    }, 700);
    shut.signal.addEventListener('abort', () => {
      w.disconnect();
      clearInterval(gone);
    });

    draw();
    panel?.focus({ preventScroll: true });
  }
  document.addEventListener(
    'click',
    (e) => {
      const span = ringOf(e.target);
      if (!span || !report(span)) return;
      e.preventDefault();
      e.stopPropagation();
      from === span ? close() : open(span);
    },
    { capture: true, signal: signal.signal }
  );
  window[key] = {
    dispose() {
      hide();
      close();
      signal.abort();
      delete window[key];
    },
  };
}
