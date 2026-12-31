function startCurrent() {
  const all = (s, d = document) => Array.from(d.querySelectorAll(s));
  function trackCircles() {
    if (!window.ResizeObserver) return () => {};
    const attr = 'data-k75-shape',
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
      corners.every((k) => {
        const [x, y = x] = s[k].trim().split(/\s+/);
        return covers(x, w) && covers(y, h);
      });
    function pseudo(n, name) {
      const s = getComputedStyle(n, '::' + name);
      if (s.content === 'none' || s.content === 'normal' || s.display === 'none') return false;
      const pad = (side) =>
        (parseFloat(s['padding' + side]) || 0) + (parseFloat(s['border' + side + 'Width']) || 0);
      const adjust = s.boxSizing !== 'border-box';
      return circular(
        s,
        parseFloat(s.width) + (adjust ? pad('Left') + pad('Right') : 0),
        parseFloat(s.height) + (adjust ? pad('Top') + pad('Bottom') : 0)
      );
    }
    const sizes = new ResizeObserver((entries) => {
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
    });
    function drop(n) {
      if (!tracked.delete(n)) return;
      sizes.unobserve(n);
      n.removeAttribute(attr);
    }
    function consider(n, again = false) {
      if (!n.isConnected || !(n instanceof HTMLElement) || !n.matches(hints) || n.closest('svg,math')) {
        drop(n);
        return;
      }
      if (tracked.has(n)) {
        if (!again) return;
        sizes.unobserve(n);
      }
      tracked.add(n);
      sizes.observe(n, { box: 'border-box' });
    }
    const changes = new MutationObserver((records) => {
      const fresh = new Set(),
        removed = new Set(),
        again = new Set();
      for (const m of records) {
        if (m.type === 'attributes') {
          const n = m.target;
          if (
            m.attributeName === 'class' &&
            n.matches(
              '[data-cds-part="send-slot"],[data-cds-part="idle-slot"],[data-testid="code-prompt-send-cell"],[data-cds-part="send-rest"]'
            )
          )
            requestPaint();
          if (tracked.has(n) || n.matches(hints)) again.add(n);
          continue;
        }
        for (const n of m.addedNodes) if (n.nodeType === 1) fresh.add(n);
        for (const n of m.removedNodes) if (n.nodeType === 1) removed.add(n);
      }
      for (const n of removed)
        if (!n.isConnected) {
          drop(n);
          if (n.childElementCount) n.querySelectorAll(hints).forEach(drop);
        }
      for (const n of fresh)
        if (n.isConnected) {
          consider(n);
          if (n.childElementCount) n.querySelectorAll(hints).forEach((el) => consider(el));
        }
      for (const n of again) consider(n, true);
    });
    all(hints).forEach((n) => consider(n));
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
    };
  }
  const stopCircles = trackCircles();
  // Same geometry, colours and thresholds as the app's own usage ring.
  function composerStatus() {
    const meter = '[data-testid="composer-context-meter"]',
      mark = 'data-k75-meter',
      ns = 'http://www.w3.org/2000/svg';
    const chip = '[data-testid="composer-mode-chip"]',
      bypass = new Set(['跳过权限确认', 'Bypass permissions']);
    const r = 6,
      length = 2 * Math.PI * r,
      watched = new WeakSet();
    const make = (name, attrs) => {
      const n = document.createElementNS(ns, name);
      for (const k in attrs) n.setAttribute(k, attrs[k]);
      return n;
    };
    function ring() {
      const svg = make('svg', {
        width: 14,
        height: 14,
        viewBox: '0 0 14 14',
        'aria-hidden': 'true',
        [mark]: 'ring',
      });
      svg.style.cssText = 'flex:none;transform:rotate(-90deg)';
      const base = { cx: 7, cy: 7, r, fill: 'none', 'stroke-width': 2 };
      const arc = make('circle', { ...base, 'stroke-linecap': 'round', 'stroke-dasharray': length });
      arc.style.transition = 'stroke-dashoffset .3s';
      svg.append(make('circle', { ...base, stroke: 'var(--cds-border-strong)' }), arc);
      return svg;
    }
    const own = (m) => m.querySelector(':scope > svg[' + mark + ']');
    function restore(m) {
      own(m)?.remove();
      m.removeAttribute(mark);
    }
    function draw(m) {
      const bar = m.querySelector(':scope > span'),
        width = bar?.style.width ?? '';
      // Unknown markup: leave the original meter rather than show a wrong number.
      if (!/^\d+(\.\d+)?%$/.test(width)) {
        restore(m);
        return;
      }
      const pct = Math.min(100, parseFloat(width));
      const tone =
        bar?.style.backgroundColor ||
        'var(--cds-fill-' + (pct >= 90 ? 'danger' : pct >= 75 ? 'warning' : 'accent') + ')';
      let svg = own(m);
      if (!svg) {
        svg = ring();
        m.append(svg);
      }
      if (!m.hasAttribute(mark)) m.setAttribute(mark, '');
      const arc = svg.lastElementChild,
        put = (k, v) => {
          if (arc.getAttribute(k) !== v) arc.setAttribute(k, v);
        };
      put('stroke-dashoffset', String(length * (1 - pct / 100)));
      put('stroke', pct ? tone : 'none');
    }
    const values = new MutationObserver((records) => {
      for (const m of new Set(records.map((x) => x.target.closest(meter)))) if (m) draw(m);
    });
    return {
      paint() {
        for (const m of all(meter)) {
          draw(m);
          if (!watched.has(m)) {
            watched.add(m);
            values.observe(m, {
              childList: true,
              subtree: true,
              attributes: true,
              attributeFilter: ['style'],
            });
          }
        }
        for (const c of all(chip)) {
          const hide =
            options.quietPermissionLabel && bypass.has((c.firstElementChild?.textContent || '').trim());
          if (hide !== c.hasAttribute('data-k75-hide')) c.toggleAttribute('data-k75-hide', hide);
        }
      },
      stop() {
        values.disconnect();
        all(meter).forEach(restore);
      },
    };
  }
  const meters = composerStatus();
  const side = '[data-testid="sidebar"],[data-app-frame-sidebar],aside';
  const composer = '[data-cds-part="composer-card"]';
  const entry =
    '[data-testid="code-prompt-input"],[data-testid="chat-input"],[data-message-box],[data-cds="ChatComposerEditor"],[data-composer-editor],.ProseMirror[contenteditable=true]';
  const groups =
    '[data-recents-list],.df-session-list,[data-testid="sidebar-recents"],[data-testid="sidebar-pinned"],[data-testid="sidebar-projects"]';
  // Only real conversation identities. A folder/header may also carry data-row-key.
  const row = '[data-row-key^="chat:"],[data-row-key^="code:"],[data-row-key^="cowork:"]';
  const recent = ['red', 'yellow', 'green', 'blue'],
    normal = ['red', 'blue', 'yellow', 'green'];
  const voiceCall = new Set(['与 Claude 语音对话', 'Talk to Claude']);
  let frame = 0;
  const requestPaint = () => {
    if (!disposed && !frame) frame = requestAnimationFrame(paint);
  };

  const palette = options.syncWindows && openWindowPalette(app, requestPaint);
  let head = null,
    turn = 0;
  const pinned = '[data-pinned-family],[data-testid="sidebar-pinned"],[data-pinned="true"]';
  const recents = '[data-recents-list],[data-testid="sidebar-recents"]';
  const selected =
    '[aria-current="page"],[aria-current="true"],[aria-selected="true"],[data-selected]:not([data-selected=false]),[data-current="true"],[data-state=active],[data-active=true]';
  function conversationRows(panel) {
    const result = [];
    for (const box of all(row, panel)) {
      if (box.closest('[data-nav-item],[data-new-row],[data-row-nav],[data-group-toggle]')) continue;
      const link = box.querySelector(
        '[data-row-main-button]:not([data-row-nav]),a[href^="/chat/"],a[href^="/code/"],a[href^="/cowork/"]'
      );
      if (!link || link.closest('[data-row-key]') !== box) continue;
      const item = link.closest('[data-row],[data-cds-row],li');
      const el = item && box.contains(item) ? item : box;
      const key = box.getAttribute('data-row-key');
      const isRecent = !!box.closest(recents) && !box.closest(pinned);
      const active = el.matches(selected) || link.matches(selected) || box.matches(selected);
      result.push({ key, el, isRecent, active, group: box.closest(groups) || panel });
    }
    return result;
  }
  function hues(rows, pal) {
    const ids = [...new Set(rows.filter((r) => r.isRecent).map((r) => r.key))];

    const first = ids[0] ?? null,
      promoted = !!(first && head && first !== head && ids.includes(head));
    if (pal)
      turn = pal.update(
        first,
        rows.find((r) => r.active)?.key ?? null,
        promoted,
        rows.map((r) => r.key)
      );
    else if (promoted) turn = (turn + 1) % 4;
    head = first;
    const recentColors = new Map(ids.map((id, i) => [id, recent[(i + turn) % 4]]));
    const fixed = new Map();
    return rows.map((r) => {
      let color = recentColors.get(r.key);
      if (!r.isRecent) {
        const i = fixed.get(r.group) ?? 0;
        fixed.set(r.group, i + 1);
        color = normal[i % 4];
      }
      return [r.el, color, !!pal && pal.contains(r.key)];
    });
  }
  const set = (el, k, v) => {
    if (el.getAttribute(k) !== v) el.setAttribute(k, v);
  };
  const outer = (list) => {
    const found = new Set(list);
    return list.filter((el) => {
      for (let p = el.parentElement; p; p = p.parentElement) if (found.has(p)) return false;
      return true;
    });
  };
  // No draft reads, cloned buttons or input events. Check the actual controls
  // in each independent composer (one hidden template is not a send button).
  const actionRows =
    '[data-cds-part="actions-trailing"],[data-testid="code-prompt-trailing-controls"],[data-cds="CommentComposer"],.cds-composer-trailing';
  const realSend =
    'button:is([data-testid="code-prompt-send"],[data-testid="chat-input-send"],[data-resident-home],[data-cds-part="send"])';
  const stopAction = 'button:is([data-testid^="code-prompt-stop"],[data-testid="chat-input-stop"])';
  const voiceAction =
    'button:is([data-comment-dictate],[data-k75-mic-state],[aria-keyshortcuts~="Shift+F10" i])';
  const recording =
    '[data-mic-is-stop],[data-k75-mic-state],[data-comment-dictate-holder],[aria-keyshortcuts~="Shift+F10" i][aria-pressed="true"],[data-comment-dictate][aria-pressed="true"]';
  const inView = (n) =>
    !!n &&
    n.getClientRects().length > 0 &&
    (!n.checkVisibility || n.checkVisibility({ visibilityProperty: true }));
  function resetMicOffset(node) {
    node.removeAttribute('data-k75-mic-align');
    node.style.removeProperty('--k75-mic-offset');
  }
  function alignMics(rows) {
    const offsets = new Map();
    for (const row of rows) {
      if (row.matches(recording) && !row.matches('[data-mic-is-stop]')) continue;
      const arrow = all(realSend + ',' + stopAction + ',button[data-k75-action="send"]', row).find(inView);
      const ghost = row.hasAttribute('data-k75-idle-send') ? row : row.querySelector('[data-k75-idle-send]');
      const target = arrow || ghost;
      if (!target || !inView(target)) continue;
      const rect = target.getBoundingClientRect();
      const width = arrow ? rect.width : parseFloat(getComputedStyle(ghost, '::after').width);
      const edge = rect.right - width;
      if (!(width > 0 && width <= 56)) continue;
      const scope =
        row.closest('[data-cds="CommentComposer"],.epitaxy-prompt,[data-cds="ChatComposer"]') || row;
      for (const mic of all(
        voiceAction + ',button:is([aria-label="Dictate" i],[aria-label="语音输入"],[aria-label="听写"])',
        scope
      )) {
        if (
          !inView(mic) ||
          mic === target ||
          mic.closest('[data-cds="CommentComposer"]') !== row.closest('[data-cds="CommentComposer"]')
        )
          continue;
        const m = mic.getBoundingClientRect();
        const old = parseFloat(mic.style.getPropertyValue('--k75-mic-offset')) || 0;
        if (!old && getComputedStyle(mic).translate !== 'none') continue;
        const gap = edge - (m.right - old);
        if (
          Math.abs((rect.top + rect.bottom - m.top - m.bottom) / 2) > 5 ||
          m.width > 56 ||
          gap < -0.25 ||
          gap > 25
        )
          continue;
        const offset = Math.round((gap - 6.4) * 100) / 100;
        if (Math.abs(offset) > 0.05) offsets.set(mic, offset + 'px');
        break;
      }
    }
    for (const node of all('[data-k75-mic-align]')) if (!offsets.has(node)) resetMicOffset(node);
    for (const [mic, value] of offsets) {
      if (mic.style.getPropertyValue('--k75-mic-offset') !== value)
        mic.style.setProperty('--k75-mic-offset', value);
      set(mic, 'data-k75-mic-align', '');
    }
  }
  // Code's selected-text reply is a small Epitaxy popover, not a CommentComposer.
  // Its CDS icon button is replaced for recording and may have no Shift+F10.
  const replyScope =
    '.epitaxy-root:is([role="dialog"],[role="group"]):is([class*="--comment-max-height"],[data-surface="popover"]),[data-epitaxy-anchored],[data-annotate-tools],[data-unsent-comment]';
  const replyButtons =
    'button[data-cds="Button"][data-cds-icon-only]:not([data-cds-part="send"],[data-testid$="-send"])';
  function markReplyMics(kinds) {
    for (const card of all(replyScope)) {
      for (const b of all(replyButtons, card)) {
        if (kinds.has(b)) continue;
        // Only examine the built-in icon's single glyph, never the user's selection or textarea.
        const icon = b.querySelector('[data-cds-part="button-content"] [data-cds="Icon"]');
        const glyph = icon?.lastChild;
        const mic =
          glyph?.nodeType === 3 && glyph.length === 1 && (glyph.data === '\ue0ab' || glyph.data === '\ue0ac');
        const waiting =
          !icon &&
          b.hasAttribute('data-cds-ghost') &&
          b.parentElement?.matches('span[role="presentation"].inline-flex') &&
          (b.matches('[aria-busy="true"]') ||
            b.querySelector('[data-cds-part="button-content"] [class*="cds-placeholder-reveal_"]'));
        if (mic || waiting) kinds.set(b, 'round');
      }
    }
  }

  const SIGNS = { '\ue001': 'plus', '\ue134': 'plus', '\ue0ab': 'mic', '\ue0ec': 'stop' },
    LEVELS = {
      最高: 'Max',
      超高: 'Extra',
      高: 'High',
      中: 'Medium',
      中等: 'Medium',
      低: 'Low',
      自动: 'Auto',
      扩展: 'Extended',
      思考: 'Thinking',
    };
  function markSigns() {
    const put = (n, k, v) => {
      if (v === undefined) {
        if (n.hasAttribute(k)) n.removeAttribute(k);
      } else if (n.getAttribute(k) !== v) n.setAttribute(k, v);
    };
    for (const n of all(
      ':is([data-cds="ChatComposer"],[data-cds="CommentComposer"],[data-cds-part="composer-card"],[role=dialog][data-surface]) button[data-cds-icon-only] [data-cds="Icon"]'
    ))
      put(
        n,
        'data-k75-sign',
        n.childNodes.length === 1 && n.firstChild.nodeType === 3 ? SIGNS[n.firstChild.data] : undefined
      );
    const titles = new Set();
    for (const dots of all('[data-testid="session-title-menu"]')) {
      let at = dots,
        b = null;
      for (let i = 0; i < 3 && at && !b; i++, at = at.parentElement) {
        const p = at.previousElementSibling;
        b = p && (p.matches('button.cds-btn') ? p : p.querySelector('button.cds-btn'));
      }
      if (b && Math.abs(b.getBoundingClientRect().right - dots.getBoundingClientRect().left - 6) < 3)
        titles.add(b);
    }
    for (const n of all('[data-k75-title]')) if (!titles.has(n)) n.removeAttribute('data-k75-title');
    for (const n of titles) put(n, 'data-k75-title', '');
    for (const n of all('button[data-cds="ModelSelector"] .whitespace-pre')) {
      const [, before, word] = /^([\s·]*)(.*)$/.exec(n.textContent),
        en = LEVELS[word];
      put(n, 'data-k75-level', en && before + en);
    }
    for (const n of all(':is([data-cds="ModelSelector"]:not(button),[data-effort-id]) :is(span,div,bdi)')) {
      if (n.childElementCount) continue;
      const w = n.textContent.trim(),
        en = /^(最高|超高|中等|[高中低])$/.test(w) ? LEVELS[w] : undefined;
      if (en && !n.hasAttribute('data-k75-level-name')) {
        const s = getComputedStyle(n);
        n.style.setProperty('--k75-level-size', s.fontSize);
        n.style.setProperty('--k75-level-line', s.lineHeight);
      }
      put(n, 'data-k75-level-name', en);
    }
  }
  // The page for a new conversation: its row (folder, place, model) stands under the box. Take it into the box, between the plus and the
  // microphone, as in an open conversation. Every distance is measured, so another window size or a later Claude moves it along; whatever
  // cannot be measured, or cannot be clicked there, stays where Claude put it.
  const seatMiss = new WeakMap();
  function leaveSeat(bar) {
    bar.removeAttribute('data-k75-seat');
    for (const k of ['y', 'l', 'r']) bar.style.removeProperty('--k75-seat-' + k);
  }
  function seatBars() {
    for (const bar of all('[data-quiet-bar]')) {
      const row = bar.querySelector('[data-testid="environment-bar-row"]');
      let card = null;
      for (let p = bar.parentElement, i = 0; p && i < 9 && !card; i++, p = p.parentElement)
        card = all('.epitaxy-prompt ' + composer, p).find(inView) || null;
      if (!row || !card || (seatMiss.get(bar) || 0) > 2) {
        if (bar.hasAttribute('data-k75-seat')) leaveSeat(bar);
        continue;
      }
      const C = card.getBoundingClientRect(),
        low = all('button', card)
          .filter(inView)
          .map((b) => b.getBoundingClientRect())
          .filter((r) => C.bottom - r.bottom < 14 && r.width <= 56);
      const plus = low.filter((r) => r.left - C.left < 20)[0],
        right = low.filter((r) => r.left > C.left + C.width / 2).sort((a, b) => a.left - b.left)[0];
      const live = !!card
        .closest('.epitaxy-prompt')
        .querySelector('[data-k75-voice-live],[data-mic-is-stop],[data-dictating],[data-waveform]');
      if (live && bar.hasAttribute('data-k75-seat')) {
        set(bar, 'data-k75-seat', 'away');
        continue;
      }
      const R = row.getBoundingClientRect();
      if (!plus || !right || R.width < 1 || right.left - plus.right < 220) {
        if (bar.hasAttribute('data-k75-seat')) leaveSeat(bar);
        continue;
      }
      const old = bar.hasAttribute('data-k75-seat')
          ? parseFloat(bar.style.getPropertyValue('--k75-seat-y')) || 0
          : 0,
        px = (v) => Math.round(v * 100) / 100 + 'px';
      const put = (k, v) => {
        k = '--k75-seat-' + k;
        const was = bar.style.getPropertyValue(k);
        if (!was || Math.abs(parseFloat(was) - parseFloat(v)) > 0.1) bar.style.setProperty(k, v);
      };
      put('y', px((plus.top + plus.bottom) / 2 - ((R.top + R.bottom) / 2 - old)));
      put('l', px(Math.max(0, plus.right - R.left)));
      put('r', px(Math.max(0, R.right - right.left)));
      set(bar, 'data-k75-seat', 'in');
      const model = bar.querySelector('button[data-cds="ModelSelector"]');
      if (model && inView(model)) {
        const m = model.getBoundingClientRect(),
          hit = document.elementFromPoint((m.left + m.right) / 2, (m.top + m.bottom) / 2);
        if (hit && bar.contains(hit)) seatMiss.delete(bar);
        else if (hit && card.contains(hit)) {
          seatMiss.set(bar, (seatMiss.get(bar) || 0) + 1);
          if (seatMiss.get(bar) > 2) leaveSeat(bar);
        }
      }
    }
  }
  function paintActions() {
    const standby = new Map(),
      kinds = new Map(),
      stops = new Map();
    const rows = outer(all(actionRows));
    for (const row of rows) {
      const quote = row.matches('[data-cds="CommentComposer"]');
      const slot = row.querySelector('[data-cds-part="send-slot"]');
      const cell = row.querySelector('[data-testid="code-prompt-send-cell"]');
      const code =
        row.closest('.epitaxy-prompt') ||
        row.matches('[data-testid="code-prompt-trailing-controls"]') ||
        cell;
      if (!code && !quote && !slot) continue;
      let hasAction = false;
      for (const b of all('button', row)) {
        const label = b.getAttribute('aria-label') || '';
        if (
          b.matches(voiceAction) ||
          /^(?:Dictate|Dictation|Start dictation|Stop dictation|语音输入|听写|开始听写|停止听写|停止录音|取消听写|结束听写)$/i.test(
            label
          )
        ) {
          kinds.set(b, 'round');
          continue;
        }
        const stop =
          b.matches(stopAction) ||
          /^(?:Stop|Stop response|Stop generating|停止|停止生成|停止回复)$/i.test(label);
        const send =
          b.matches(realSend) ||
          /^(?:Send|Send message|Send to Claude|Submit comment|发送|发送消息|发送给 Claude|提交评论)$/i.test(
            label
          );
        if (stop || send) {
          kinds.set(b, stop ? 'round' : 'send');
          if (stop) stops.set(b, '');
          if (inView(b) && !b.closest('[aria-hidden=true][inert]')) hasAction = true;
        }
      }
      if (hasAction || row.closest('[data-voice-call],[data-box-idle],[data-busy],[data-disabled=true]'))
        continue;
      const liveMic = code && all(voiceAction, row).some(inView);
      if (
        !liveMic &&
        (row.closest('[data-dictating],[data-waveform]') ||
          row.matches(recording) ||
          row.querySelector(recording) ||
          row.closest('[data-composer-card-holder]')?.querySelector(recording))
      )
        continue;
      if (row.querySelector('[data-stop-arm],[data-stop-behind-send]')) continue;
      const holder = quote ? row.querySelector('[data-cds-part="send-action"]') : null;
      if (quote && (!holder || !holder.querySelector(voiceAction))) continue;
      if (!code && !quote && !row.querySelector(realSend) && !row.querySelector('[data-k75-hide]')) continue;
      const target = [holder, cell, slot, row].find(
        (n) => inView(n) && getComputedStyle(n).display !== 'contents'
      );
      if (!target) continue;
      if (
        all('button,[role=button]', cell || slot || holder || target).some(
          (n) =>
            inView(n) && !n.matches(voiceAction) && !kinds.has(n) && !n.closest('[inert],[aria-hidden=true]')
        )
      )
        continue;
      standby.set(target, target === cell ? 'cell' : 'row');
    }
    markReplyMics(kinds);
    for (const [attr, next] of [
      ['data-k75-idle-send', standby],
      ['data-k75-action', kinds],
      ['data-k75-stop', stops],
    ]) {
      for (const el of all('[' + attr + ']')) if (!next.has(el)) el.removeAttribute(attr);
      for (const [el, value] of next) set(el, attr, value);
    }
    for (const n of all('[data-k75-arrow-anchor]'))
      if (!standby.has(n)) n.removeAttribute('data-k75-arrow-anchor');
    for (const n of standby.keys())
      if (getComputedStyle(n).position === 'static') set(n, 'data-k75-arrow-anchor', '');
    alignMics(rows);
    // The folder and "Local" labels under Code's box, told by their icons, whatever the language.
    for (const b of all(
      '[data-cds="ChatComposerChin"] button,[data-testid="composer-row-facts"]>span[title]'
    )) {
      const glyph = b.querySelector('[data-cds="Icon"]')?.lastChild;
      const place =
        glyph?.nodeType === 3 &&
        (glyph.data === '\ue072' ||
          glyph.data === '\ue093' ||
          (glyph.data === '\ue020' && !!b.closest('[data-testid="composer-row-facts"]')));
      if (place !== b.hasAttribute('data-k75-place')) b.toggleAttribute('data-k75-place', place);
    }
    markSigns();
    seatBars();
  }
  function paint() {
    frame = 0;
    meters.paint();
    for (const b of all('button,[role=button]')) {
      const label = (b.getAttribute('aria-label') || b.getAttribute('title') || b.textContent || '').trim();
      if (b.matches('[data-testid="composer-mode-chip"]')) continue;
      if (voiceCall.has(label)) set(b, 'data-k75-hide', '');
      else if (b.hasAttribute('data-k75-hide')) b.removeAttribute('data-k75-hide');
    }
    const cards = new Set(all(composer));
    for (const box of all(entry)) {
      if (box.closest(composer)) continue;
      let card = box.closest(
        '[data-cds=ChatComposer],[data-composer-card-holder],[data-cds-dock-card],form,fieldset'
      );
      if (!card) {
        for (let p = box.parentElement, i = 0; p && i < 9 && p !== document.body; i++, p = p.parentElement) {
          if (p.matches('aside,main,[role=main]')) break;
          if (
            p.querySelector(
              '[data-testid=chat-input-send],[data-testid=chat-input-attach],[data-cds=ChatComposerActions],button[type=submit]'
            )
          ) {
            card = p;
            break;
          }
        }
      }
      if (card && !card.querySelector(composer)) cards.add(card);
    }
    for (const el of all('[data-k75-card]'))
      if (!cards.has(el)) {
        el.removeAttribute('data-k75-card');
        el.removeAttribute('data-k75-relative');
      }
    for (const el of cards) {
      if (el.matches('textarea,input,[contenteditable=true]')) continue;
      if (getComputedStyle(el).position === 'static') el.setAttribute('data-k75-relative', '');
      set(el, 'data-k75-card', '');
    }
    paintActions();
    const entries = outer(all(side)).flatMap(conversationRows);
    const live = new Set(entries.map((r) => r.el));
    for (const el of all('[data-k75-tone],[data-k75-peer]'))
      if (!live.has(el)) {
        el.removeAttribute('data-k75-tone');
        el.removeAttribute('data-k75-peer');
      }
    for (const [el, color, peer] of hues(entries, palette)) {
      set(el, 'data-k75-tone', color);
      el.toggleAttribute('data-k75-peer', peer);
    }
  }
  const observer = new MutationObserver((m) => {
    // Changes to the trailing controls must settle before the next paint,
    // even when the application commits a new subtree during an animation frame.
    if (
      m.some(
        (c) =>
          c.target.nodeType === 1 &&
          (c.target.closest(actionRows) ||
            c.target.closest(replyScope) ||
            (c.type === 'childList' &&
              [...c.addedNodes].some((n) => n.nodeType === 1 && n.matches(replyScope))))
      )
    )
      paintActions();
    if (
      !frame &&
      m.some(
        (c) => c.type === 'attributes' || [...c.addedNodes, ...c.removedNodes].some((n) => n.nodeType === 1)
      )
    )
      frame = requestAnimationFrame(paint);
  });
  observer.observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: [
      'data-row-key',
      'data-recents-list',
      'data-pinned-family',
      'data-pinned',
      'aria-current',
      'aria-selected',
      'data-selected',
      'data-active',
      'data-state',
      'data-current',
      'data-cds-part',
      'data-testid',
      'data-message-box',
      'data-nav-item',
      'data-new-row',
      'data-row-main-button',
      'data-row-nav',
      'data-cds',
      'aria-label',
      'title',
      'aria-pressed',
      'aria-busy',
      'aria-disabled',
      'data-dictating',
      'data-voice-in-seat',
      'data-k75-mic-state',
      'data-mic-is-stop',
      'data-idle',
      'data-waveform',
      'inert',
      'disabled',
      'hidden',
    ],
  });
  window.addEventListener('resize', requestPaint, { passive: true });
  function remove() {
    all('[data-k75-mic-align]').forEach(resetMicOffset);
    all('[data-k75-seat]').forEach(leaveSeat);
    window.removeEventListener('resize', requestPaint);
    stopCircles();
    meters.stop();
    observer.disconnect();
    cancelAnimationFrame(frame);
    if (palette) palette.close();

    for (const el of all('[data-k75-level-name],[style*="--k75-level-"]')) {
      el.style.removeProperty('--k75-level-size');
      el.style.removeProperty('--k75-level-line');
    }
    for (const k of [
      'data-k75-tone',
      'data-k75-peer',
      'data-k75-card',
      'data-k75-relative',
      'data-k75-hide',
      'data-k75-action',
      'data-k75-idle-send',
      'data-k75-arrow-anchor',
      'data-k75-stop',
      'data-k75-place',
      'data-k75-sign',
      'data-k75-level',
      'data-k75-level-name',
      'data-k75-title',
    ])
      all('[' + k + ']').forEach((el) => el.removeAttribute(k));
  }
  cleanups.push(remove);
  paint();
  if (options.messageRail && window.ResizeObserver) installMessageRail();
  closeEndSpace();
  if (options.moreSearch) installMoreSearch();
  windowSigns();
  orderSelectionBar();
}
