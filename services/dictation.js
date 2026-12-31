function installVoice(send, client, preferences) {
  'use strict';
  preferences = preferences || {};
  if (window !== window.top || !document.body) return false;
  const key = Symbol.for('rgby.services.dictation.v1');
  if (window[key]) return false;
  const codex = client === 'codex';
  const limitMinutes = codex || preferences.hour === true ? 60 : 14;
  const limitNotice = '已到 ' + (limitMinutes === 60 ? '1 小时' : limitMinutes + ' 分钟') + '，文字已保留';
  const area = codex
    ? '[data-codex-composer-root],[data-composer-body],[data-composer-input],.composer-surface-chrome'
    : '[data-cds="ChatComposer"],[data-cds="ChatComposerChin"],[data-testid="chat-input-container"],form';
  const selector =
    '[contenteditable="true"].ProseMirror,[data-testid="code-prompt-input"][contenteditable="true"],[data-testid="chat-input"][contenteditable="true"],[data-cds="ChatComposerEditor"][contenteditable="true"],[data-composer-editor][contenteditable="true"],textarea';
  const visible = n =>
    n &&
    n.isConnected &&
    n.getClientRects().length &&
    !n.closest('[inert],[aria-hidden=true]') &&
    !n.disabled &&
    !n.readOnly;
  const isText = n => n.tagName === 'TEXTAREA';
  const draft = n => (isText(n) ? n.value : n.textContent);
  const isMic = b => {
    if (b && (current?.button === b || b.hasAttribute('data-rgby-voice-mic-state'))) return true;
    if (b && codex && b.matches('[data-dictation-button="dictating"],[data-dictation-button="starting"]'))
      return false;
    if (
      !b ||
      b.hasAttribute('data-rgby-voice-recover') ||
      b.disabled ||
      b.getAttribute('aria-disabled') === 'true' ||
      b.matches('[data-composer-voice-start=true],[aria-pressed=true]')
    )
      return false;
    if (
      b.hasAttribute('data-rgby-mic') ||
      b.matches('[data-dictation-button]') ||
      b.closest('[data-dictation-button]')
    )
      return true;
    const desc = ['aria-label', 'title', 'data-testid', 'data-tooltip']
      .map(a => b.getAttribute(a) || '')
      .join(' ');
    return (
      !/send|voice mode|voice chat|stop|cancel|end dictation|发送|结束|取消|停止|语音对话|语音聊天/i.test(
        desc
      ) &&
      /dictat|voice[- ]?input|speech[- ]?to[- ]?text|microphone|record audio|听写|语音输入|语音转文|麦克风|录音/i.test(
        desc
      )
    );
  };
  // Each editor owns its controls. A quote is a separate editor even inside the main composer.
  const notes =
    '[data-selected-text-annotation-editor],[data-browser-comment-editor-surface],[data-comment-reply-composer],[data-codex-feedback-dictation]';
  const question = '[data-question-transcript],[data-question-mic],[data-question-actions]';
  const rootMarkers = '[data-codex-composer-root],' + notes + ',[data-question-mic]';
  const noteInput = '[data-browser-comment-editor-input-shell]';
  const localEditable =
    '[contenteditable="true"][role="textbox"],[contenteditable="plaintext-only"],[data-browser-comment-editor-input-shell] [contenteditable="true"]';
  const controls =
    '[data-browser-comment-create-actions],[data-browser-comment-editor-footer-actions],[data-browser-comment-submit],[data-composer-trailing-controls],[data-question-mic]';
  const editFields = codex ? selector + ',' + localEditable : selector;
  const blocked =
    '[hidden],[inert],[aria-hidden="true"],[aria-readonly="true"],[data-codex-inactive-chat-pane="true"],[data-codex-shortcut-capture],[data-browser-comment-editor-tray-surface],[data-browser-sidebar-design-content-input],[role=search],[role=searchbox]';
  function owner(n) {
    if (!n?.closest) return null;
    if (!codex) return n.closest(area);
    const q = n.closest(question)?.parentElement;
    if (
      q?.querySelector(':scope > [data-question-mic]') &&
      q.querySelector(':scope > [data-question-transcript]')
    )
      return q;
    return (
      n.closest('[data-selected-text-annotation-editor]') ||
      n.closest(notes) ||
      n.closest('[data-codex-composer-root]') ||
      n.closest(area)
    );
  }
  const smallRoot = root =>
    !!root && (root.matches(notes) || !!root.querySelector(':scope > [data-question-mic]'));
  const owned = (root, query) => (root ? [...root.querySelectorAll(query)].filter(n => owner(n) === root) : []);
  function allowedField(n, root) {
    if (!n || !root || !n.isConnected || n.disabled || n.readOnly || n.closest(blocked) || owner(n) !== root)
      return false;
    if (!smallRoot(root)) return n.matches(selector);
    if (n.closest('[contenteditable="false"]') && !n.matches('[contenteditable="true"].ProseMirror'))
      return false;
    if (root.matches(notes)) {
      if (root.querySelector(noteInput) && !n.closest(noteInput)) return false;
      return !n.closest(
        '[data-browser-comment-metadata],[data-browser-comment-editor-attachment-row],input,select'
      );
    }
    return !!n.closest('[data-question-transcript]');
  }
  function fields(root) {
    return owned(root, editFields).filter(el => allowedField(el, root));
  }
  function codexEditor(button) {
    const active = document.activeElement;
    const root = owner(button || active);
    const field = active?.closest?.(editFields);
    if (root) {
      if (visible(field) && allowedField(field, root)) return field;
      const candidates = fields(root).filter(visible);
      return candidates.length === 1 ? candidates[0] : null;
    }
    if (button || active?.closest?.('input,textarea,select,[contenteditable],[role=dialog]')) return null;
    const candidates = [...document.querySelectorAll(selector)].filter(
      el => visible(el) && allowedField(el, owner(el))
    );
    return candidates.length === 1 && !smallRoot(owner(candidates[0])) ? candidates[0] : null;
  }
  function editor(button) {
    if (codex) return codexEditor(button);
    const root = button?.closest(area);
    const active = document.activeElement?.closest?.(selector);
    if (visible(active) && (!button || root?.contains(active))) return active;
    let scope = button?.parentElement;
    for (let n = 0; scope && n < 10; n++, scope = scope.parentElement) {
      const items = [...scope.querySelectorAll(selector)].filter(visible);
      if (items.length === 1) return items[0];
      if (items.length > 1) return items.includes(active) ? active : null;
    }
    const items = [...document.querySelectorAll(selector)].filter(
      e => visible(e) && (!codex || e.closest(area))
    );
    return items.length === 1 ? items[0] : null;
  }
  let current = null;
  const paint = document.createElement('style');
  const stamp = '[data-rgby-voice-voice-editor]';
  // Keep the draft and committed words at paragraph brightness; dim only the pending speech.
  // In Chromium text fill can stay white even when computed color is correct.
  const draftInk = codex ? 'var(--k-ink,var(--color-text-primary,#C9C9C9))' : '#FFFFFF';
  const previewInk = codex ? '#B8B8B8' : '#c8c8c8';
  const editorPaint = codex
    ? ':is(' +
      stamp +
      ',:is([data-codex-composer-root],[data-composer-body],[data-browser-comment-editor-input-shell],[data-question-transcript]) :is(.ProseMirror[contenteditable="true"],textarea))'
    : stamp;
  paint.textContent =
    editorPaint +
    ',' +
    editorPaint +
    ' p' +
    (codex ? '' : ',' + stamp + '::placeholder') +
    '{color:' +
    draftInk +
    '!important;-webkit-text-fill-color:currentColor!important;' +
    (codex ? '' : 'opacity:1!important') +
    '}';
  document.head.append(paint);
  const mark = 'data-rgby-voice-mic-state';
  const labels = { starting: '正在连接', recording: '听写中', finishing: '正在修订', error: '听写失败' };
  const marks = new Map();
  const sheet = document.createElement('style');
  sheet.textContent = `
    [data-rgby-voice-mic-state]{position:relative!important}
    [data-rgby-voice-mic-state] > :not([data-rgby-voice-level]){visibility:hidden!important}
    [data-rgby-voice-mic-state] > svg[data-rgby-voice-level]{
      display:block!important;position:absolute!important;inset:0!important;margin:auto!important;z-index:3!important;
      height:18px!important;width:18px!important;opacity:1!important;visibility:visible!important;
      color:#fff!important;pointer-events:none!important;overflow:visible!important;transform:none!important;
    }
    textarea[data-rgby-voice-growing]{height:var(--rgby-speech-rows)!important;min-height:var(--rgby-speech-rows)!important;
      max-height:var(--rgby-speech-rows)!important;overflow-y:auto!important;overflow-x:hidden!important;
      white-space:pre-wrap!important;overflow-wrap:anywhere!important;box-sizing:border-box!important}
    /* Switch both layers in one style update. A detached/empty preview must not hide the draft. */
    [data-rgby-voice-voice-inline]{visibility:hidden!important}
    [data-rgby-voice-voice-editor][data-rgby-voice-interim="live"]:has(~ [data-rgby-voice-voice-inline][data-rgby-voice-ready]){
      opacity:0!important;caret-color:transparent!important;transition:none!important
    }
    [data-rgby-voice-voice-editor][data-rgby-voice-interim="live"] ~ [data-rgby-voice-voice-inline][data-rgby-voice-ready]{
      visibility:visible!important
    }
    [data-rgby-voice-interim]::placeholder{opacity:0!important}
    [data-rgby-voice-interim] .placeholder::before,[data-rgby-voice-interim] [data-placeholder]::before{content:none!important}
  `;
  if (codex)
    sheet.textContent += `
    /* The native note watches committed text. While speaking, its preview and
       the unchanged editor share a grid cell that sizes the whole note. */
    [data-rgby-voice-live-flow]{
      height:auto!important;max-height:none!important;min-height:0!important;
      min-width:0!important;flex-shrink:0!important;transition:none!important
    }
    [data-rgby-voice-live-flow=frame]{position:relative!important;inset:auto!important}
    [data-rgby-voice-live-flow=shell]{
      position:relative!important;inset:auto!important;box-sizing:border-box!important;
      width:100%!important;overflow:visible!important;padding:8px 16px 52px!important
    }
    [data-rgby-voice-live-flow=shell] > div{translate:none!important}
    [data-rgby-voice-live-flow=stack]{
      display:grid!important;grid-template-columns:minmax(0,1fr)!important;
      grid-template-rows:auto!important;align-items:start!important;overflow:visible!important;
      mask:none!important
    }
    [data-rgby-voice-live-flow=stack] > :is([data-rgby-voice-voice-inline],[data-rgby-voice-voice-editor]){
      grid-area:1/1!important;width:100%!important;min-width:0!important;
      height:auto!important;min-height:1lh!important;
      max-height:max(2lh,min(72dvh,100dvh - 8rem))!important;
      overflow-x:hidden!important;overflow-y:auto!important;overscroll-behavior:contain;
      white-space:pre-wrap!important;overflow-wrap:anywhere!important;word-break:normal!important;
      scrollbar-width:thin;transition:none!important
    }
    [data-rgby-voice-live-flow] > [data-browser-comment-create-actions]{
      top:auto!important;bottom:8px!important;translate:none!important
    }
    [data-rgby-mic] {color:var(--k-ink,var(--color-text-primary,#C9C9C9))}
    [data-rgby-mini-mic] {align-self:center;flex:none}
    [data-browser-comment-create-actions]:has(> [data-rgby-mini-mic]){white-space:nowrap}
    /* Keep the main composer grid; the voice controls have their own footprint. */
    :is(div,span,section,footer):has(> [data-rgby-voice-speech-row=compact]) > :not([data-rgby-voice-speech-row=compact]){display:none!important}
    :is([data-browser-comment-create-actions],[data-browser-comment-editor-footer-actions]):has(> [data-rgby-voice-speech-row=compact]){
      width:max-content!important;max-width:calc(100% - 16px)!important;gap:0!important
    }
    /* The open model picker measures its trigger while recording. display:none
       collapses that rectangle to the window origin. Keep it below the voice
       strip, in the same footer cell, with no visible or clickable controls. */
    [data-composer-rows]:has(> [data-rgby-voice-speech-row]) [data-composer-leading-controls],
    [data-composer-rows]:has(> [data-rgby-voice-speech-row]) [data-composer-trailing-controls]:not(:has([data-composer-navigation-target="reasoning"])){
      display:none!important
    }
    [data-composer-rows]:has(> [data-rgby-voice-speech-row]) [data-composer-trailing-controls]:has([data-composer-navigation-target="reasoning"]){
      display:flex!important;visibility:hidden!important;opacity:0!important;pointer-events:none!important;
      margin-inline-start:auto!important;min-width:0;max-width:100%;align-self:center!important;justify-content:flex-end
    }
    [data-composer-rows]:has(> [data-rgby-voice-speech-row]) [data-composer-trailing-controls]:has([data-composer-navigation-target="reasoning"]) *{
      visibility:hidden!important;pointer-events:none!important
    }
    [data-composer-rows]:has(> [data-rgby-voice-speech-row]) > [data-composer-trailing-controls]:has([data-composer-navigation-target="reasoning"]){
      grid-area:2/1/auto/-1!important;justify-self:end!important
    }
    [data-composer-rows]:has(> [data-rgby-voice-speech-row]) > :has(> [data-composer-trailing-controls] [data-composer-navigation-target="reasoning"]){
      grid-area:2/1/auto/-1!important;min-width:0
    }
    [data-rgby-voice-speech-row]{
      --rgby-speech-accent:var(--k-ink,var(--color-text-primary,#C9C9C9));--rgby-speech-unit:var(--spacing-token-button-composer,28px);
      grid-area:2/1/auto/-1;min-width:0;align-self:center;position:relative;z-index:2;pointer-events:auto
    }
    [data-rgby-voice-speech-row=compact]{
      --rgby-speech-unit:26px;grid-area:auto;display:flex;flex:0 1 148px;
      box-sizing:border-box;padding:0;width:148px;max-width:100%
    }
    [data-rgby-voice-speech-strip]{
      display:flex;min-width:0;width:100%;align-items:center;justify-content:space-between;
      gap:6px;user-select:none;white-space:nowrap;direction:ltr
    }
    [data-rgby-voice-speech-row=compact] [data-rgby-voice-speech-strip]{gap:4px}
    [data-rgby-mic],[data-rgby-voice-speech-action]{
      display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;padding:0;
      width:var(--rgby-speech-unit,var(--spacing-token-button-composer,28px));height:var(--rgby-speech-unit,var(--spacing-token-button-composer,28px));
      color:inherit;background:transparent;cursor:pointer;box-sizing:border-box;border:0
    }
    :is([data-rgby-mic],[data-rgby-voice-speech-action]):enabled:hover{background:color-mix(in srgb,currentColor 8%,transparent)}
    :is([data-rgby-mic],[data-rgby-voice-speech-action]):enabled:active{opacity:.8}
    :is([data-rgby-mic],[data-rgby-voice-speech-action]):focus-visible{outline:2px solid var(--color-text-info,currentColor);outline-offset:1px}
    [data-rgby-voice-speech-action]:disabled{cursor:default;opacity:1}
    [data-rgby-voice-speech-strip] :is([data-rgby-voice-speech-action=cancel],[data-rgby-voice-speech-action=stop]){border-radius:50%!important}
    [data-rgby-voice-speech-action=cancel]{
      color:var(--rgby-speech-accent);box-shadow:inset 0 0 0 1px color-mix(in srgb,currentColor 24%,transparent)
    }
    [data-rgby-voice-speech-action=cancel]:enabled:hover{color:var(--rgby-speech-accent);background:rgba(255,255,255,.12)}
    [data-rgby-voice-speech-action=stop]:enabled{color:#242424;background:var(--rgby-speech-accent)}
    [data-rgby-voice-speech-action=stop]:enabled:hover{background:color-mix(in srgb,var(--rgby-speech-accent) 90%,#242424)}
    [data-rgby-voice-speech-action=stop]:disabled{color:var(--rgby-speech-accent)}
    [data-rgby-voice-speech-action=stop] svg{width:18px;height:18px}
    [data-rgby-voice-speech-action] > *{pointer-events:none}
    [data-rgby-voice-speech-action=wave]{
      display:inline-flex;flex:0 1 auto;min-width:0;width:auto;gap:10px;padding:0 7px;
      font:500 14px/1 var(--k-ui,"RGBY Dash","RGBY UI","Open Sans","RGBY Han","Source Han Serif SC","Source Han Serif CN","思源宋体",serif);font-variant-numeric:tabular-nums;letter-spacing:0;
      color:var(--rgby-speech-accent);white-space:nowrap;direction:ltr
    }
    [data-rgby-voice-speech-row=compact] [data-rgby-voice-speech-action=wave]{padding:0;gap:6px;font-size:13px}
    [data-rgby-voice-elapsed]{display:inline-block;min-width:4.8ch;text-align:center;font:inherit;font-variant-numeric:tabular-nums}
    [data-rgby-voice-meter]{display:flex;align-items:center;justify-content:center;gap:3px;height:20px;color:var(--rgby-speech-accent)}
    [data-rgby-voice-speech-strip] [data-rgby-voice-meter] > span{
      display:block;flex:none;width:3px;background-color:currentColor;height:3px;
      border-radius:2px!important;transition:height 88ms ease-out;pointer-events:none
    }
    [data-rgby-voice-speech-row=compact] [data-rgby-voice-meter]{gap:2px;height:16px}
    [data-rgby-voice-voice-phase]{display:none;color:var(--rgby-speech-accent);font-size:13px;line-height:1.3}
    [data-rgby-voice-speech-row=compact] [data-rgby-voice-voice-phase]{font-size:12px}
    [data-rgby-voice-speech-strip][aria-busy=true] [data-rgby-voice-meter]{display:none}
    [data-rgby-voice-speech-strip][aria-busy=true] [data-rgby-voice-voice-phase]{display:inline}
    [data-rgby-voice-speech-strip][aria-busy=true] [data-rgby-voice-speech-action=stop]:disabled svg{animation:rgby-speech-dictation-spin .85s linear infinite}
    [data-rgby-voice-mic-state] > svg[data-rgby-voice-level]{color:var(--k-ink,var(--color-text-primary,#C9C9C9))!important;stroke:currentColor!important}
    :root[data-reduced-motion=true] [data-rgby-voice-speech-strip] [data-rgby-voice-meter] > span{transition:none}
    @media(prefers-reduced-motion:reduce){[data-rgby-voice-speech-strip] [data-rgby-voice-meter] > span{transition:none}}
    @media(forced-colors:active){
      [data-rgby-voice-speech-action=stop]:enabled,[data-rgby-voice-speech-action=cancel]{border:1px solid ButtonText}
      [data-rgby-voice-speech-strip] [data-rgby-voice-meter] > span{background:ButtonText}
    }
    [data-rgby-voice-voice-inline] [data-rgby-voice-arrival=fallback]{animation:rgby-speech-reveal-word .5s ease-in-out both}
    @keyframes rgby-speech-reveal-word{0%{color:var(--color-text-info,currentColor);opacity:.2}18%{color:var(--color-text-info,currentColor)}48%{opacity:1}to{color:inherit;opacity:1}}
    @keyframes rgby-speech-dictation-spin{to{transform:rotate(360deg)}}
    [data-rgby-voice-voice-inline] [data-rgby-voice-arrival]{color:inherit!important;-webkit-text-fill-color:currentColor!important;font:inherit!important;white-space:inherit!important}
    :root[data-reduced-motion=true] :is([data-rgby-voice-speech-strip] svg,[data-rgby-voice-arrival]){animation:none!important}
    @media(prefers-reduced-motion:reduce){:is([data-rgby-voice-speech-strip] svg,[data-rgby-voice-arrival]){animation:none!important}}
  `;
  document.head.append(sheet);
  const voiceButtonClass =
    'cursor-interaction size-token-button-composer flex shrink-0 items-center justify-center rounded-full focus-visible:outline-2';
  function glyph(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    for (const [key, value] of Object.entries({
      viewBox: '0 0 20 20',
      width: 20,
      height: 20,
      fill: 'currentColor',
      'aria-hidden': true,
    }))
      svg.setAttribute(key, value);
    function add(kind, attrs) {
      const node = document.createElementNS(svg.namespaceURI, kind);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
      svg.append(node);
    }
    if (name === 'mic') {
      svg.setAttribute('class', 'icon-leading');
      svg.setAttribute('width', '16');
      svg.setAttribute('height', '16');
      const ink = { stroke: 'currentColor', 'stroke-width': 1.6, fill: 'none', 'stroke-linecap': 'round' };
      add('rect', { ...ink, x: 7, y: 2, width: 6, height: 10, rx: 3 });
      add('path', { ...ink, d: 'M4 9a6 6 0 0 0 12 0M10 15v3' });
    } else if (name === 'stop') add('rect', { x: 4.5, y: 4.5, width: 11, height: 11, rx: 1.25 });
    else if (name === 'cancel')
      add('path', {
        d: 'M5.25 5.25l9.5 9.5m0-9.5l-9.5 9.5',
        stroke: 'currentColor',
        'stroke-width': 1.6,
        'stroke-linecap': 'round',
      });
    else
      add('circle', {
        cx: 10,
        cy: 10,
        r: 7,
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': 1.6,
        'stroke-linecap': 'round',
        'stroke-dasharray': '31 13',
      });
    return svg;
  }
  function labelButton(b, label, shortcut) {
    b.setAttribute('aria-label', label);
    b.title = shortcut ? label + ' (' + shortcut + ')' : label;
  }
  // Only captured samples move the clock. Provider rollovers, editor mounts
  // and time spent waiting for the final text never restart or advance it.
  function displayMeter(s, r) {
    const seconds = Math.floor((s.capturedSamples || 0) / 16000);
    if (r.seconds !== seconds) {
      const two = n => String(n).padStart(2, '0');
      r.elapsed.textContent = two(Math.floor(seconds / 60)) + ':' + two(seconds % 60);
      r.seconds = seconds;
    }
    if (s.phase !== 'recording') return;
    for (let i = 0; i < r.bars.length; i++) {
      const px = 3 + Math.round((r.mini ? 13 : 17) * (s.powers?.[i] || 0));
      if (r.sizes[i] !== px) {
        r.bars[i].style.height = px + 'px';
        r.sizes[i] = px;
      }
    }
  }
  function updateMeter(s, r, samples) {
    // One short group. Each bar measures its own interval of the same PCM
    // frame that is sent to the recognizer, even with reduced motion on.
    const count = r.bars.length;
    if (s.powers?.length !== count) s.powers = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const from = Math.floor((i * samples.length) / count),
        to = Math.floor(((i + 1) * samples.length) / count);
      let energy = 0;
      for (let j = from; j < to; j++) energy += samples[j] * samples[j];
      const rms = Math.sqrt(energy / Math.max(1, to - from));
      s.powers[i] = rms < 0.0025 ? 0 : Math.min(1, Math.log1p((rms - 0.0025) * 80) / Math.log1p(0.24 * 80));
    }
    displayMeter(s, r);
  }
  function clearFlow(part, other) {
    for (const p of part.flow || [])
      if (!other?.flow?.includes(p)) p.removeAttribute('data-rgby-voice-live-flow');
    part.flow = null;
  }
  function removeRail(s) {
    const r = s.rail;
    if (!r) return;
    s.rail = null;
    if (!r.row.isConnected && s.root?.isConnected) {
      for (const orphan of owned(s.root, '[data-rgby-voice-speech-row]')) orphan.remove();
    }
    r.row.remove();
    clearFlow(r, s.ghost);
  }
  function refreshRail(s) {
    if (!codex || s.phase === 'error' || s.done) {
      removeRail(s);
      return;
    }
    const root = owner(s.el),
      mini = smallRoot(root);
    let footer;
    if (mini) {
      const mic = identify(s);
      footer = mic?.parentElement;
      if (
        !footer ||
        !footer.matches('div,span,section,footer') ||
        !root.contains(footer) ||
        footer.contains(s.el) ||
        (!footer.matches('[data-browser-comment-create-actions],[data-question-mic]') &&
          !footer.closest('[data-browser-comment-editor-footer-actions]'))
      ) {
        removeRail(s);
        return;
      }
    } else {
      footer = s.el.closest('[data-composer-rows]') || root?.querySelector('[data-composer-rows]');
      const trail = footer?.querySelector('[data-composer-trailing-controls]');
      const lead = footer?.querySelector('[data-composer-leading-controls]');
      if (
        !root ||
        !footer ||
        !root.contains(footer) ||
        !footer.contains(s.el) ||
        !lead ||
        !trail ||
        trail.contains(s.el) ||
        lead.contains(s.el)
      ) {
        removeRail(s);
        return;
      }
    }
    if (!intact(s.rail) || s.rail.row.parentElement !== footer) {
      removeRail(s);
      for (const stale of footer.querySelectorAll(':scope > [data-rgby-voice-speech-row]')) stale.remove();
      const row = document.createElement('div'),
        strip = document.createElement('div');
      // Match this build's DictationRow; the scoped grid rule also works if its hash changes.
      if (!mini) row.className = 'DictationRow-_W1SEI';
      if ([...footer.classList].some(c => c.startsWith('SingleLineFooter-')))
        row.classList.add('SingleLineDictation-m90Frk');
      row.setAttribute('data-rgby-voice-speech-row', mini ? 'compact' : '');
      strip.className = 'outline-none';
      strip.setAttribute('data-rgby-voice-speech-strip', '');
      strip.setAttribute('role', 'group');
      strip.setAttribute('aria-label', '听写');
      row.append(strip);
      function control(action) {
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('data-rgby-voice-speech-action', action);
        b.className = 'cursor-interaction shrink-0 focus-visible:outline-2';
        strip.append(b);
        return b;
      }
      const cancel = control('cancel'),
        wave = control('wave'),
        stop = control('stop');
      cancel.append(glyph('cancel'));
      cancel.setAttribute('aria-keyshortcuts', 'Escape');
      stop.setAttribute('aria-keyshortcuts', 'Control+Shift+D');
      const meter = document.createElement('span'),
        elapsed = document.createElement('span'),
        phase = document.createElement('span');
      meter.setAttribute('data-rgby-voice-meter', '');
      meter.setAttribute('aria-hidden', 'true');
      const bars = Array.from({ length: mini ? 5 : 7 }, () => {
        const bar = document.createElement('span');
        meter.append(bar);
        return bar;
      });
      phase.setAttribute('data-rgby-voice-voice-phase', '');
      elapsed.setAttribute('data-rgby-voice-elapsed', '');
      elapsed.setAttribute('role', 'timer');
      elapsed.setAttribute('aria-live', 'off');
      elapsed.dir = 'ltr';
      wave.append(meter, phase, elapsed);
      const r = (s.rail = {
        row,
        strip,
        cancel,
        wave,
        stop,
        mini,
        meter,
        bars,
        sizes: [],
        elapsed,
        phaseLabel: phase,
        host: s.el.parentElement,
      });
      footer.append(row);
      // Reserve the footer before the first word, even with the preview hidden.
      if (mini) flowNote(s, r);
    }
    const r = s.rail,
      active = s.phase === 'recording',
      finishing = s.phase === 'finishing';
    r.strip.setAttribute('aria-busy', String(!active));
    r.phaseLabel.textContent = active ? '' : finishing ? '修订中' : '连接中';
    displayMeter(s, r);
    r.wave.setAttribute('aria-pressed', String(!s.hidePreview));
    labelButton(
      r.wave,
      active
        ? s.hidePreview
          ? '显示实时转写文本'
          : '隐藏实时转写文本'
        : finishing
          ? '正在修订转写'
          : '正在连接麦克风'
    );
    labelButton(r.cancel, finishing ? '取消修订并丢弃本次听写' : '取消并丢弃本次听写', 'Esc');
    const keep = finishing && s.keepNow && !!s.last.trim();
    const label = active
      ? '停止听写并保留文字'
      : keep
        ? '停止等待，保留已转写的文字'
        : finishing
          ? '已停录，正在修订'
          : '停止连接麦克风';
    labelButton(r.stop, label, active ? 'Ctrl + Shift + D' : null);
    r.wave.disabled = !active;
    r.stop.disabled = finishing && !keep;
    const shape = r.stop.disabled ? 'busy' : 'stop';
    if (r.shape !== shape) {
      r.stop.replaceChildren(glyph(shape));
      r.shape = shape;
    }
    r.phase = s.phase;
  }
  // Bind the action to the active editor, not to one particular rendering of a
  // button. A focus change can cause the host to replace part or all of the row.
  function intact(r) {
    return !!(
      r?.row.isConnected &&
      r.strip.parentElement === r.row &&
      r.stop.parentElement === r.strip &&
      r.cancel.parentElement === r.strip &&
      r.wave.parentElement === r.strip
    );
  }
  function railAction(s, b) {
    if (!s?.rail || !b?.isConnected || !b.hasAttribute('data-rgby-voice-speech-action') || owner(b) !== s.root)
      return;
    const row = b.closest('[data-rgby-voice-speech-row]');
    if (!row || (row !== s.rail.row && s.rail.row.isConnected)) return;
    return b.getAttribute('data-rgby-voice-speech-action');
  }
  function stopSpeech(s) {
    if (!s || current !== s || s.done) return;
    if (!target(s) || nativeRecording(s.el)) return shut(s, true);
    if (!s.stopping) return finish(s);
    if (s.keepNow && s.last.trim()) preserve(s, '已停止等待修订');
  }
  // A click can land on the common ancestor (or never fire) if the pointer
  // target was replaced after press. Recognize the matched release as well.
  // No document-wide coordinates, synthetic clicks or actions on other buttons.
  let stopPress = null,
    stopRelease = null;
  function releaseStop(e) {
    const p = stopPress;
    if (!p || !e.isTrusted || p.id !== e.pointerId || e.button !== 0) return;
    stopPress = null;
    if (e.altKey || e.isPrimary === false || current !== p.s || p.s.ended) return;
    const b = buttonOf(e);
    const hit = b
      ? railAction(p.s, b) === 'stop'
      : owner(e.target) === p.s.root &&
        e.clientX >= p.rect.left &&
        e.clientX < p.rect.right &&
        e.clientY >= p.rect.top &&
        e.clientY < p.rect.bottom;
    if (!hit) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    stopRelease = { id: p.id, x: e.clientX, y: e.clientY, time: Date.now() };
    if (p.finishing === !!p.s.stopping) stopSpeech(p.s);
  }
  function cancelPress(e) {
    if (
      !e ||
      (e.type === 'blur' && e.target === window) ||
      (e.type === 'pointercancel' && e.pointerId === stopPress?.id)
    )
      stopPress = null;
  }
  function followupClick(e) {
    const r = stopRelease;
    if (!r || e.detail === 0) return false;
    stopRelease = null;
    if (
      Date.now() - r.time > 800 ||
      (e.pointerId != null && r.id != null && e.pointerId !== r.id) ||
      Math.abs(e.clientX - r.x) > 2 ||
      Math.abs(e.clientY - r.y) > 2
    )
      return false;
    // Never let this same gesture activate a send/turn-stop button that
    // became exposed while releasing the voice UI.
    e.preventDefault();
    e.stopImmediatePropagation();
    return true;
  }
  function speechAction(e, b) {
    const s = current,
      action = railAction(s, b);
    if (!action) return false;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (b.disabled || s.done) return true;
    if (e.type === 'pointerdown' && action === 'stop' && e.isPrimary !== false) {
      stopPress = { s, id: e.pointerId, rect: b.getBoundingClientRect(), finishing: !!s.stopping };
    }
    if (e.type && e.type !== 'click') return true;
    if (action === 'stop') stopSpeech(s);
    else if (!target(s) || nativeRecording(s.el)) shut(s, true);
    else if (action === 'cancel') finish(s, true);
    else if (action === 'wave' && !s.stopping) {
      s.hidePreview = !s.hidePreview;
      if (s.hidePreview) clearGhost(s);
      else draw(s, '', s.last);
      refreshRail(s);
    }
    return true;
  }

  function showTranscript(g, text) {
    if (!codex || !g.host.closest('[data-composer-rows]')) {
      g.words.textContent = text;
      return;
    }
    const prev = g.words.textContent;
    if (text === prev) return;
    let n = 0;
    while (n < text.length && n < prev.length && prev[n] === text[n]) n++;
    if (n && /[\uD800-\uDBFF]/.test(text[n - 1])) n--;
    const tail = document.createElement('span');
    tail.className = 'wordArrival-vJ1b9h';
    tail.setAttribute('data-rgby-voice-arrival', '');
    tail.textContent = text.slice(n);
    g.words.replaceChildren(text.slice(0, n), tail);
    // The native reveal stylesheet is lazy-loaded on some clients.
    if (getComputedStyleSafe(tail).animationName === 'none')
      tail.setAttribute('data-rgby-voice-arrival', 'fallback');
  }

  function icon(host, old, phase) {
    if (old.icon?.isConnected && old.phase === phase) return;
    old.icon?.remove();
    function make(kind, attrs) {
      const n = document.createElementNS('http://www.w3.org/2000/svg', kind);
      for (const k in attrs) n.setAttribute(k, attrs[k]);
      return n;
    }
    const svg = make('svg', {
      'data-rgby-voice-level': '',
      'aria-hidden': 'true',
      viewBox: '0 0 20 20',
      fill: 'none',
      stroke: '#fff',
      'stroke-width': 2,
      'stroke-linecap': 'round',
    });
    old.phase = phase;
    old.icon = svg;
    if (phase === 'recording') {
      old.bars = Array.from({ length: 5 }, (_, i) => {
        const x = 2 + 4 * i,
          bar = make('line', { x1: x, x2: x, y1: 8, y2: 12 });
        svg.append(bar);
        return bar;
      });
    } else if (phase === 'error') {
      svg.append(make('path', { d: 'M10 2V11 M10 16V16.7', 'stroke-width': 2.7 }));
    } else {
      const track = make('circle', { cx: 10, cy: 10, r: 7.5, 'stroke-opacity': 0.24 });
      const arc = make('path', { d: 'M10 2.5A7.5 7.5 0 0 1 17.5 10' });
      svg.append(track, arc);
      const spin = make('animateTransform', {
        attributeName: 'transform',
        type: 'rotate',
        from: '0 10 10',
        to: (phase === 'finishing' ? '-360' : '360') + ' 10 10',
        dur: '0.85s',
        repeatCount: 'indefinite',
      });
      arc.append(spin);
    }
    host.append(svg);
  }
  function unmark(b) {
    const old = marks.get(b);
    if (!old) return;
    clearTimeout(old.timer);
    b.removeAttribute(mark);
    old.icon?.remove();
    for (const [key, v] of old.attrs)
      if (b.getAttribute(key) === old.label) {
        if (v === null) b.removeAttribute(key);
        else b.setAttribute(key, v);
      }
    marks.delete(b);
  }
  function identify(s) {
    if (s.button?.isConnected && (!codex || owner(s.button) === owner(s.el))) return s.button;
    unmark(s.button);
    if (codex) {
      const candidates = owned(owner(s.el), 'button,[role=button]').filter(
        b => !b.closest('[hidden],[aria-hidden=true],[inert]') && isMic(b)
      );
      return (s.button = candidates.length === 1 ? candidates[0] : null);
    }
    for (let n = s.el.parentElement; n && n !== document.body; n = n.parentElement) {
      const candidates = [...n.querySelectorAll('button,[role=button]')].filter(isMic);
      if (candidates.length === 1) return (s.button = candidates[0]);
      if (candidates.length > 1) break;
    }
    return null;
  }
  function indicate(s, phase, reason) {
    s.phase = phase;
    if (codex) refreshRail(s);
    const b = identify(s);
    if (!b) return;
    const old = marks.get(b) || { attrs: ['aria-label', 'title'].map(k => [k, b.getAttribute(k)]) };
    clearTimeout(old.timer);
    old.label = reason || labels[phase];
    marks.set(b, old);
    b.setAttribute(mark, phase);
    icon(b, old, phase);
    for (const [k] of old.attrs) b.setAttribute(k, old.label);
    if (phase === 'error') old.timer = setTimeout(() => unmark(b), 6500);
  }
  function levels(s, samples) {
    if (codex) {
      s.capturedSamples = (s.capturedSamples || 0) + samples.length;
      if (s.phase !== 'recording') indicate(s, 'recording');
      if (s.rail) {
        updateMeter(s, s.rail, samples);
        return;
      }
    }
    const b = identify(s);
    if (!b) return;
    if (b.getAttribute(mark) !== 'recording' || !marks.get(b)?.icon?.isConnected) indicate(s, 'recording');
    for (let k = 0; k < 5; k++) {
      const lo = Math.floor((k * samples.length) / 5),
        hi = Math.floor(((k + 1) * samples.length) / 5);
      let energy = 0;
      for (let j = lo; j < hi; j++) energy += samples[j] * samples[j];
      const db = 10 * Math.log10(energy / Math.max(1, hi - lo) + 1e-10);
      const level = Math.max(0, Math.min(1, (db + 58) / 45));
      const height = [3, 4, 5, 4, 3][k] + level * [8, 11, 13, 11, 8][k];
      const bar = marks.get(b)?.bars?.[k];
      if (!bar) continue;
      bar.setAttribute('y1', 10 - height / 2);
      bar.setAttribute('y2', 10 + height / 2);
    }
  }
  function target(s) {
    return (
      current === s &&
      visible(s.el) &&
      location.href === s.href &&
      (!codex ||
        (s.root === owner(s.el) &&
          s.surface === s.el.closest('[data-browser-comment-editor-surface]') &&
          allowedField(s.el, s.root)))
    );
  }
  // A menu may temporarily hide the editor from the accessibility tree.
  // Stop capture as before, but drain already-recorded sound instead of
  // treating this as an explicit discard. Never use this test for insertion.
  function underOverlay(s) {
    return (
      codex &&
      current === s &&
      location.href === s.href &&
      s.el.isConnected &&
      s.root === owner(s.el) &&
      s.surface === s.el.closest('[data-browser-comment-editor-surface]') &&
      !s.el.closest('[hidden],[data-codex-inactive-chat-pane=true]') &&
      !!s.el.closest('[inert],[aria-hidden=true]')
    );
  }
  function pipeTarget(s) {
    if (target(s)) return true;
    if (!underOverlay(s)) return false;
    if (!s.stopping && !s.done) finish(s);
    return current === s;
  }

  const grown = new Map();
  function cap(el) {
    return Math.max(76, Math.min(230, Math.floor(innerHeight * 0.32)));
  }
  function sizeNote(el, requested) {
    const desired = Math.max(grown.get(el)?.min || el.offsetHeight || 30, requested);
    if (!grown.has(el)) grown.set(el, { min: Math.min(el.offsetHeight || 30, cap(el)) });
    const h = Math.ceil(Math.min(cap(el), desired));
    el.style.setProperty('--rgby-speech-rows', h + 'px');
    el.setAttribute('data-rgby-voice-growing', '');
    const p = el.parentElement;
    if (p && p.scrollHeight > p.clientHeight && getComputedStyleSafe(p).overflowY === 'hidden') {
      if (!grown.get(el).wrapper) {
        grown.get(el).wrapper = p;
        grown.get(el).oldMin = p.style.minHeight;
      }
      p.style.minHeight = h + 'px';
    }
  }
  const getComputedStyleSafe = node => window.getComputedStyle(node);
  function ungrow(el) {
    const g = grown.get(el);
    el.removeAttribute('data-rgby-voice-growing');
    el.style.removeProperty('--rgby-speech-rows');
    if (g?.wrapper) g.wrapper.style.minHeight = g.oldMin;
    grown.delete(el);
  }
  function sizeAfter(el) {
    if (!isText(el) || !el.isConnected) return;
    if (!el.value) {
      ungrow(el);
      return;
    }
    const min = grown.get(el)?.min || Math.min(el.offsetHeight || 30, cap(el));
    el.style.setProperty('--rgby-speech-rows', min + 'px');
    sizeNote(el, el.scrollHeight + el.offsetHeight - el.clientHeight);
  }
  function flowNote(s, g) {
    if (!codex || !s.surface || !s.root?.matches(notes)) return;
    const shell = s.el.closest(noteInput);
    if (!shell || !s.surface.contains(shell) || !s.root.contains(s.surface) || shell === g.host) return;
    // Only tag the path to this note; leave the tray, popup anchor and other
    // composers alone. Removing the tags restores even a re-rendered draft.
    g.flow = [];
    for (let p = g.host; p; p = p.parentElement) {
      const part =
        p === g.host
          ? 'stack'
          : p === shell
            ? 'shell'
            : p === s.surface.parentElement &&
                (p.getAttribute('data-rgby-voice-live-flow') === 'frame' ||
                  getComputedStyleSafe(p).position === 'absolute')
              ? 'frame'
              : 'wrap';
      p.setAttribute('data-rgby-voice-live-flow', part);
      g.flow.push(p);
      if (p === s.root) break;
    }
    if (!g.box) return;
    g.box.style.setProperty('position', 'relative', 'important');
    g.box.style.setProperty('pointer-events', 'auto', 'important');
    g.box.style.touchAction = 'pan-y';
  }
  function clearGhost(s) {
    const g = s.ghost;
    if (!g) return;
    s.ghost = null;
    const e = s.el;
    g.box.remove();
    g.ob?.disconnect();
    g.scroll?.removeEventListener('scroll', g.onScroll);
    clearFlow(g, s.rail);
    e.removeAttribute('data-rgby-voice-interim');
    if (g.position !== null && g.host.style.position === 'relative') g.host.style.position = g.position;
    if (e.style.minHeight === g.minNow) e.style.minHeight = g.min;
    if (isText(e)) {
      if (e.isConnected) sizeAfter(e);
      else ungrow(e);
    }
  }
  function ghost(s, status, text) {
    const el = s.el;
    if (s.done || s.hidePreview || !el.isConnected || !text) return;
    if (!s.ghost) {
      const host = el.parentElement;
      if (!host) return;
      const box = document.createElement('div');
      box.setAttribute('aria-hidden', 'true');
      box.setAttribute('data-rgby-voice-voice-inline', '');
      const prefix = document.createTextNode(''),
        words = document.createElement('span'),
        suffix = document.createTextNode('');
      box.append(prefix, words, suffix);
      const g = (s.ghost = { host, box, prefix, words, suffix, position: null, min: el.style.minHeight });
      const style = getComputedStyleSafe(el);
      if (getComputedStyleSafe(host).position === 'static') {
        g.position = host.style.position;
        host.style.position = 'relative';
      }
      box.style.cssText =
        'display:block!important;position:absolute!important;pointer-events:none!important;user-select:none!important;z-index:2!important;margin:0!important;box-sizing:border-box!important;border:none!important;overflow-wrap:anywhere!important;white-space:pre-wrap!important;background:none!important;color:' +
        draftInk +
        '!important;-webkit-text-fill-color:currentColor!important;text-align:start!important;';
      for (const k of [
        'font-family',
        'font-weight',
        'font-size',
        'font-style',
        'font-feature-settings',
        'line-height',
        'letter-spacing',
        'direction',
        'tab-size',
        'padding-top',
        'padding-right',
        'padding-left',
        'padding-bottom',
      ])
        box.style.setProperty(k, style.getPropertyValue(k), 'important');
      words.style.cssText =
        'font:inherit!important;letter-spacing:inherit!important;color:' +
        previewInk +
        '!important;-webkit-text-fill-color:currentColor!important;white-space:inherit!important;opacity:1!important';
      host.append(box);
      el.setAttribute('data-rgby-voice-interim', 'live');
      flowNote(s, g);
      g.scroll = g.flow || isText(el) ? box : host;
      if (!g.flow && !isText(el)) {
        for (let n = host; n && n !== document.body; n = n.parentElement) {
          if (/auto|scroll/.test(getComputedStyleSafe(n).overflowY)) {
            g.scroll = n;
            break;
          }
          if (n.matches(area) || n === s.root) break;
        }
      }
      g.onScroll = () => {
        g.manual = g.scroll.scrollTop + g.scroll.clientHeight + 6 < g.scroll.scrollHeight;
      };
      g.scroll.addEventListener('scroll', g.onScroll, { passive: true });
      if (g.flow || isText(el)) {
        box.style.overflowY = 'auto';
        box.style.pointerEvents = 'auto';
        box.style.setProperty('pointer-events', 'auto', 'important');
        box.style.touchAction = 'pan-y';
        box.addEventListener('pointerdown', ev => {
          if (ev.button === 0) {
            ev.preventDefault();
            el.focus({ preventScroll: true });
          }
        });
      }
      if (window.ResizeObserver) {
        let width = el.clientWidth;
        g.ob = new window.ResizeObserver(() => {
          if (
            (width !== el.clientWidth || !box.hasAttribute('data-rgby-voice-ready')) &&
            s.ghost === g &&
            el.clientWidth > 0
          ) {
            width = el.clientWidth;
            g.last = null;
            ghost(s, status, s.last);
          }
        });
        g.ob.observe(el);
      }
    }
    const g = s.ghost;
    if (!g.box.isConnected) {
      clearGhost(s);
      return;
    }
    if (g.last === text && g.initial === draft(el) && g.box.hasAttribute('data-rgby-voice-ready')) return;
    g.last = text;
    g.initial = draft(el);
    const original = isText(el) ? el.value : el.textContent ? el.innerText || el.textContent : '';
    let offset = original.length;
    if (isText(el)) offset = s.edited ? el.selectionEnd : s.at;
    else if (!s.edited && s.at && el.contains(s.at.startContainer)) {
      try {
        const r = s.at.cloneRange();
        r.setStart(el, 0);
        offset = r.toString().length;
        if (offset === el.textContent.length) offset = original.length;
      } catch {}
    }
    g.prefix.data = original.slice(0, offset);
    showTranscript(g, text);
    g.suffix.data = original.slice(offset);
    const box = g.box,
      host = g.host;
    function place() {
      const a = el.getBoundingClientRect(),
        b = host.getBoundingClientRect();
      box.style.top = a.top - b.top + host.scrollTop - host.clientTop + el.clientTop + 'px';
      box.style.left = a.left - b.left + host.scrollLeft - host.clientLeft + el.clientLeft + 'px';
      box.style.width = (el.clientWidth || a.width) + 'px';
    }
    if (!g.flow) {
      place();
      if (isText(el)) {
        box.style.height = 'auto';
        box.style.maxHeight = cap(el) + 'px';
        const need = box.scrollHeight;
        sizeNote(el, need + el.offsetHeight - el.clientHeight);
        box.style.height = el.clientHeight + 'px';
      } else {
        g.minNow = Math.max(1, Math.ceil(box.scrollHeight)) + 'px';
        el.style.minHeight = g.minNow;
      }
      place();
    }
    const ready = box.offsetHeight > 0 && box.clientWidth > 0 && box.parentElement === el.parentElement;
    box.toggleAttribute('data-rgby-voice-ready', ready);
    // Prefer an intact original if a host forces visibility or uses an unsupported selector.
    if (ready && getComputedStyleSafe(el).opacity !== '0') box.removeAttribute('data-rgby-voice-ready');
    if (!g.manual) g.scroll.scrollTop = g.scroll.scrollHeight;
  }
  function draw(s, status, content = '') {
    if (current !== s || s.done) return;
    try {
      ghost(s, status, content);
    } catch {
      clearGhost(s);
    }
  }
  function mute(s) {
    const { mic, proc, source, ctx } = s;
    s.mic = s.proc = s.source = s.ctx = null;
    if (proc) proc.onaudioprocess = null;
    if (mic)
      for (const track of mic.getTracks()) {
        try {
          track.onended = null;
        } catch {}
        try {
          track.stop();
        } catch {}
      }
    try {
      proc?.disconnect();
    } catch {}
    try {
      source?.disconnect();
    } catch {}
    try {
      ctx?.close()?.catch(() => {});
    } catch {}
  }
  function releaseCapture(s) {
    mute(s);
    clearTimeout(s.watch);
    s.watch = null;
  }
  function releaseDisplay(s) {
    removeRail(s);
    clearGhost(s);
    if (s.phase !== 'error' && current === s) unmark(s.button);
  }
  // The recognizer may disappear independently of the user's record button.
  // Its last usable snapshot belongs to this capture, not to the transport.
  function rememberWords(s, words, ending = false) {
    if (typeof words !== 'string' || !words.trim()) return false;
    if (codex && s.highWater - words.length >= 32 && words.length * 2 < s.highWater) {
      if (ending) s.partial = true;
      return false;
    }
    s.highWater = Math.max(s.highWater || 0, words.length);
    const changed = s.last !== words;
    s.last = words;
    return changed;
  }
  // If an editor is replaced by the app, never insert into a different one
  // automatically. Keep the orphan in this renderer only, not web storage.
  const rescued = new Set();
  function forgetRescue(item) {
    item.button?.remove();
    item.words = '';
    rescued.delete(item);
  }
  function park(s) {
    if (!codex || s.discard || s.inserted || !s.last.trim() || disposed) return;
    const root = s.root,
      pane = root?.closest('main,aside,[role=dialog]');
    const item = {
      root: new WeakRef(root),
      pane: pane && new WeakRef(pane),
      href: s.href,
      words: s.last,
      small: smallRoot(root),
      button: null,
    };
    rescued.add(item);
    showRescue();
  }
  function rescueTarget(item) {
    if (location.href !== item.href || current || disposed) return;
    let parent = item.root.deref();
    if (!parent?.isConnected) {
      if (item.small) return;
      const pane = item.pane?.deref();
      if (item.pane && !pane?.isConnected) return;
      const choices = [...(pane || document).querySelectorAll('[data-codex-composer-root]')].filter(
        r => r.closest('main,aside,[role=dialog]') === (pane || null) && fields(r).some(visible)
      );
      if (choices.length !== 1) return;
      parent = choices[0];
    }
    const fieldsHere = fields(parent).filter(visible);
    if (fieldsHere.length !== 1 || nativeRecording(fieldsHere[0])) return;
    const mic = owned(parent, 'button').find(
      b => isMic(b) && !b.closest('[hidden],[inert],[aria-hidden=true]')
    );
    if (mic?.parentElement) return { el: fieldsHere[0], root: parent, mic };
  }
  function showRescue() {
    for (const item of rescued) {
      const t = rescueTarget(item);
      if (!t) {
        item.button?.remove();
        item.button = null;
        continue;
      }
      if (item.button?.parentNode === t.mic.parentElement) continue;
      item.button?.remove();
      const b = (item.button = document.createElement('button'));
      b.type = 'button';
      b.setAttribute('data-rgby-voice-recover', '');
      b.textContent = '恢复听写';
      b.title = '把上次中断的听写插入光标处，不发送';
      b.style.cssText =
        'flex:none;white-space:nowrap;cursor:pointer;color:var(--k-ink,var(--color-text-primary,#C9C9C9));font-size:12px;padding:0 6px';
      t.mic.parentElement.insertBefore(b, t.mic);
    }
  }
  function rescueClick(e, b) {
    if (!b?.hasAttribute('data-rgby-voice-recover')) return false;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.type !== 'click') return true;
    const item = [...rescued].find(x => x.button === b),
      t = item && rescueTarget(item);
    if (!t || b.parentNode !== t.mic.parentNode) return true;
    const { el, root } = t;
    const s = (current = {
      el,
      root,
      href: item.href,
      button: b,
      at: caret(el),
      before: draft(el),
      surface: el.closest('[data-browser-comment-editor-surface]'),
    });
    try {
      if (commit(s, item.words)) forgetRescue(item);
    } finally {
      current = null;
      showRescue();
    }
    return true;
  }
  function preserve(s, what) {
    if (!codex || s.done || current !== s || !s.last.trim()) return false;
    if (!target(s) || nativeRecording(s.el)) {
      shut(s, true);
      return true;
    }
    s.stopping = true;
    if (s.begun && !s.terminal) {
      s.begun = false;
      send({ id: s.id, op: 'cancel' }).catch(() => {});
    }
    // Normal insertion guarantees: original editor, existing draft and caret,
    // one undoable insert, no submit. Never put a warning in the user's prose.
    s.notice = what + '，已保留听写文字，末尾可能不完整';
    finalise(s, s.last);
    return true;
  }
  function reportPartial(s) {
    if (!s.notice) return;
    indicate(s, 'error', s.notice);
    const b = s.button;
    if (!b?.isConnected || smallRoot(s.root)) return;
    const status = document.createElement('span');
    status.setAttribute('role', 'status');
    status.setAttribute('data-rgby-voice-dictation-status', '');
    status.textContent = s.limit && !s.partial ? limitNotice : '听写已保留，请检查末尾';
    status.title = s.notice;
    status.style.cssText =
      'font-size:12px;color:var(--k-ink,var(--color-text-primary,#C9C9C9));white-space:nowrap;max-width:40vw;overflow:hidden;text-overflow:ellipsis;align-self:center';
    b.parentElement.insertBefore(status, b);
    setTimeout(() => status.remove(), 9000);
  }

  function shut(s, abort) {
    if (!s || s.ended) return;
    s.ended = true;
    s.done = true;
    if (stopPress?.s === s) stopPress = null;
    clearTimeout(s.keepTimer);
    s.terms?.clear();
    s.terms = null;
    s.speechPane = null;
    releaseCapture(s);
    clearInterval(s.guard);
    clearTimeout(s.hide);
    clearTimeout(s.deadline);
    releaseDisplay(s);
    s.frames.length = 0;
    if (codex) s.el.removeAttribute('data-rgby-voice-voice-editor');
    if (current === s) current = null;
    park(s);
    if (rescued.size) showRescue();
    if (abort && s.begun) send({ id: s.id, op: 'cancel' }).catch(() => {});
  }
  function fail(s, what) {
    if (current !== s || s.done) return;
    if (preserve(s, what)) return;
    s.done = true;
    indicate(s, 'error', what);
    shut(s, true);
  }
  function caret(el) {
    if (isText(el)) return el.selectionEnd ?? el.value.length;
    const sel = getSelection();
    if (sel?.rangeCount && el.contains(sel.getRangeAt(0).endContainer)) {
      const r = sel.getRangeAt(0).cloneRange();
      r.collapse(false);
      return r;
    }
    const r = document.createRange();
    r.selectNodeContents(el.lastElementChild?.matches('p') ? el.lastElementChild : el);
    r.collapse(false);
    return r;
  }
  function commit(s, text) {
    if (!target(s) || nativeRecording(s.el) || s.inserted) return false;
    const el = s.el,
      before = draft(el);
    let at = s.at;
    if (s.edited || before !== s.before || (!isText(el) && !el.contains(at?.startContainer))) at = caret(el);
    const passFocus =
      document.activeElement === el ||
      document.activeElement === document.body ||
      el.contains(document.activeElement) ||
      s.button?.contains(document.activeElement) ||
      s.rail?.strip.contains(document.activeElement);
    if (passFocus && document.hasFocus()) {
      try {
        el.focus({ preventScroll: true });
        if (isText(el)) el.setSelectionRange(at, at);
        else {
          if (!el.contains(at.startContainer)) at = caret(el);
          const sel = getSelection();
          sel.removeAllRanges();
          sel.addRange(at);
        }
        if (document.activeElement === el || el.contains(document.activeElement))
          document.execCommand('insertText', false, text);
      } catch {}
      if (draft(el) !== before) return true;
    }
    if (isText(el)) {
      el.setRangeText(text, at, at, 'end');
    } else {
      if (!el.contains(at.startContainer)) at = caret(el);
      const tip = el.editor;
      if (tip?.view?.dom === el && typeof tip.view.dispatch === 'function' && tip.view.state?.selection) {
        try {
          const view = tip.view;
          const point = view.posAtDOM(at.startContainer, at.startOffset);
          if (Number.isInteger(point) && point >= 0) {
            view.dispatch(view.state.tr.insertText(text, point, point).scrollIntoView());
            if (draft(el) !== before) return true;
          }
        } catch {}
      }
      if (draft(el) !== before) return true;
      const range = at.cloneRange();
      range.collapse(false);
      // Keep the line break and inline atom nodes owned by the editor intact.
      if (range.startContainer === el && el.lastElementChild?.matches('p')) {
        range.selectNodeContents(el.lastElementChild);
        range.collapse(false);
      }
      if (range.startContainer.nodeType === 1) {
        const last = range.startContainer.lastChild;
        if (last?.nodeName === 'BR' && range.startOffset === range.startContainer.childNodes.length)
          range.setStartBefore(last);
      }
      range.collapse(true);
      const added = document.createTextNode(text);
      range.insertNode(added);
      if (passFocus && document.hasFocus()) {
        range.setStartAfter(added);
        range.collapse(true);
        const sel = getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      }
    }
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    return draft(el) !== before;
  }
  // Optional recognition hints use a fixed vocabulary. No free-form draft is sent.
  const conversation = '[data-thread-find-target="conversation"]';
  const message =
    '[data-user-message-bubble],[data-turn-response="answer"],[data-message-author-role="user"],[data-message-author-role="assistant"]';
  const excluded =
    '[hidden],[inert],[aria-hidden="true"],[data-codex-inactive-chat-pane="true"],[data-thinking="true"],[data-turn-response="label"],[data-turn-response="commentary"],[data-selection-popup],[data-rgby-voice-voice-inline],pre,script,style,[role="dialog"]';
  function voiceScope(el) {
    // Never borrow context from a chat behind an annotation or request portal.
    if (codex && smallRoot(owner(el))) return null;
    const root = el.closest('[data-codex-composer-root]') || el.closest(area);
    if (!root) return null;
    for (let n = root.parentElement; n && n !== document.body; n = n.parentElement) {
      const panes = n.querySelectorAll(conversation);
      if (panes.length) {
        if (panes.length !== 1 || panes[0].closest(excluded)) return null;
        if ([...n.querySelectorAll('[data-codex-composer-root]')].some(x => x !== root)) return null;
        if ([...n.querySelectorAll(selector)].some(x => x !== el && x.closest(area) && visible(x))) return null;
        return panes[0];
      }
      if (n.matches('main,aside,[data-includes-composer],[role="dialog"]')) break;
    }
    return null;
  }
  const secretOrAddress =
    /https?:\/\/\S+|(?:[A-Za-z]:[\\/]|www\.)\S+|[\w+.-]+@[\w.-]+|(?:sk-|ghp_|github_pat_|AKIA|Bearer\s+)\S+|[\w-]{30,}/gi;
  function lexicon() {
    const words = new Map(),
      spellings = new Set();
    const digits = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
    function add(text) {
      for (const m of text
        .replace(secretOrAddress, ' ')
        .matchAll(/(?<![\w@/\\-])[A-Za-z][a-zA-Z0-9]{1,26}(?![\w@/\\-])/g)) {
        const raw = m[0],
          key = raw.toLowerCase();
        spellings.add(key);
        if (
          words.size >= 80 ||
          !/[A-Z]/.test(raw) ||
          /^(?:I|It|Is|An|At|To|The|For|When|With|As|You|Your|And|Can|Not|On|Of|By|Use|This|That|How|What|In|If|So|No|Yes|My|Terms|From|Are|We|Our|One|All|New|First|But|Or)$/.test(
            raw
          )
        )
          continue;
        if (
          /^(?:AS|NO|ON|IF|IN|IS|IT|WE|HE|OK|AN|OR|BE|UP|GO|US|AT|TO|OF|BY|ME|MY|DO|SO|ALL|CAN|THE|AND|FOR|NOT|GET|MAY|HOW|ARE|OUT|NOW|SEE|NEW|ONE)$/.test(
            raw
          )
        )
          continue;
        if (!words.has(key)) words.set(key, raw);
        else if (words.get(key) !== raw) words.set(key, null);
      }
    }
    function compile() {
      const map = new Map();
      function put(alias, name, soft = false) {
        if (map.has(alias) && map.get(alias)?.name !== name) map.set(alias, null);
        else if (!map.has(alias)) map.set(alias, { name, soft });
      }
      for (const [key, name] of words) {
        if (!name) continue;
        const compound = /[a-z][A-Z]|[A-Z]{2}|\d/.test(name);
        if (compound) {
          put(key, name);
          const split = name
            .replace(/([a-z])([A-Z])/g, '$1 $2')
            .replace(/([a-zA-Z])(\d)/g, '$1 $2')
            .replace(/(\d)([a-zA-Z])/g, '$1 $2')
            .toLowerCase();
          put(split, name);
          if (/^[a-z]{1,6} [0-9]$/.test(split)) put(split.slice(0, -1) + digits[+split.at(-1)], name);
          if (/^[A-Z]{2,6}$/.test(name)) put(key.split('').join(' '), name);
        }
        // Only unambiguous short technical names with a vowel transcription error.
        // Never generalize by edit distance: adding or dropping a consonant can change the term.
        if (/^[A-Z][a-z]{3,12}$/.test(name) && /(?:ee|ea)n$/.test(key)) {
          const alias = key.replace(/(?:ee|ea)n$/, 'in');
          if (
            !spellings.has(alias) &&
            !/^(?:in|win|tin|bin|sin|pin|fin|gin|skin|thin|spin|chin|grin|shin|twin|kin|min|din)$/.test(alias)
          )
            put(alias, name, true);
        }
      }
      return map;
    }
    return { add, compile };
  }
  function collectTerms(s) {
    const lex = lexicon(),
      el = s.el;
    let offset = s.before.length;
    if (isText(el)) offset = s.at;
    else if (s.at && el.contains(s.at.startContainer)) {
      const r = s.at.cloneRange();
      r.setStart(el, 0);
      offset = r.toString().length;
    }
    lex.add(s.before.slice(Math.max(0, offset - 420), offset + 240));
    const pane = voiceScope(el);
    if (!pane) return lex.compile();
    s.speechPane = pane;
    const nodes = [...pane.querySelectorAll(message)]
      .filter(
        node =>
          node.closest(conversation) === pane &&
          !node.closest(excluded) &&
          !node.parentElement?.closest(message)
      )
      .slice(-6);
    const sel = window.getSelection();
    if (
      sel?.rangeCount &&
      !sel.isCollapsed &&
      nodes.some(n => n.contains(sel.anchorNode) && n.contains(sel.focusNode)) &&
      !sel.getRangeAt(0).commonAncestorContainer.parentElement?.closest(excluded)
    )
      lex.add(sel.toString().slice(0, 480));
    for (const node of nodes.reverse()) {
      const walker = document.createTreeWalker(node, 4);
      let part = '',
        word,
        limit = 750;
      while (limit-- && (word = walker.nextNode()) && part.length < 2200) {
        if (!word.parentElement?.closest(excluded + ',button,textarea,[contenteditable=true]'))
          part += ' ' + word.data.slice(0, 900);
      }
      lex.add(part.slice(0, 2200));
    }
    return lex.compile();
  }
  function contextualText(text, map) {
    if (!map?.size || !text || text.length > 30000) return text;
    const converted = [];
    let end = 0;
    // Preserve URLs, identifiers, numbers, source code and spelled corrections literally.
    const blocked =
      /https?:\/\/\S+|(?:[A-Za-z]:[\\/]|www\.)\S+|[\w+.-]+@[\w.-]+|\x60[^\x60]*\x60|[A-Za-z0-9_]+(?:[.\/\\_-][A-Za-z0-9_]+)+/gi;
    const tokens = [...text.matchAll(blocked)].map(m => [m.index, m.index + m[0].length]);
    let zone = 0;
    for (const m of text.matchAll(/(?<![\w@/\\-])[A-Za-z][A-Za-z0-9]{0,26}(?![\w@/\\-])/g)) {
      const from = m.index;
      if (from < end) continue;
      while (zone < tokens.length && tokens[zone][1] <= from) zone++;
      if (zone < tokens.length && tokens[zone][0] <= from) continue;
      const span = text.slice(from, from + 52).match(/^[A-Za-z0-9]+(?:[ \t]+[A-Za-z0-9]+){0,5}/)?.[0] || '';
      let raw = span,
        hit;
      while (raw) {
        const k = raw.toLowerCase().replace(/[ \t]+/g, ' ');
        if (map.has(k)) {
          hit = map.get(k);
          break;
        }
        const shorter = raw.replace(/[ \t]+[^ \t]+$/, '');
        if (shorter === raw) break;
        raw = shorter;
      }
      if (!hit || !raw || raw === hit.name) continue;
      if (zone < tokens.length && tokens[zone][0] < from + raw.length) continue;
      if (hit.soft && /["'“‘「『]/.test(text.charAt(from - 1))) continue;
      if (/[\w@/\\-]/.test(text.charAt(from + raw.length))) continue;
      const local = text.slice(Math.max(0, from - 14), from + raw.length + 12);
      if (/拼写|逐字|姓|人名|变量名|用户名|不是.{0,5}而是|\b(?:literal|spell|surname)\b/i.test(local)) continue;
      if (hit.soft && (!/^[a-z]+$/.test(raw) || !/\p{Script=Han}/u.test(local))) continue;
      converted.push(text.slice(end, from), hit.name);
      end = from + raw.length;
    }
    return converted.length ? converted.join('') + text.slice(end) : text;
  }
  function finalise(s, text) {
    if (codex && s.terms && !s.google) {
      try {
        if (!s.speechPane || s.speechPane === voiceScope(s.el)) text = contextualText(text, s.terms);
      } catch {}
      s.terms.clear();
      s.terms = null;
    }
    if (s.pending && draft(s.el) !== s.savedDraft) return shut(s, false);
    s.pending = false;
    s.last = text;
    if (codex && !s.notice && s.partial) s.notice = '部分听写保留了实时稿';
    if (codex && !s.notice && s.limit) s.notice = limitNotice;
    s.done = true;
    releaseCapture(s);
    clearTimeout(s.keepTimer);
    clearTimeout(s.deadline);
    clearGhost(s);
    const readyAt = Date.now(),
      held = underOverlay(s);
    const original = draft(s.el);
    if (isText(s.el)) setTimeout(() => sizeAfter(s.el), 50);
    let tries = 0;
    const apply = () => {
      if (held && draft(s.el) !== original) return shut(s, false);
      if (!target(s)) {
        if (underOverlay(s) && Date.now() - readyAt < 2000) {
          s.hide = setTimeout(apply, 120);
          return;
        }
        return shut(s, false);
      }
      // A lost compositionend must not keep a stopped recording attached
      // forever. Never force an insert over an active input-method candidate.
      if (codex && s.composing && !s.el.contains(document.activeElement)) s.composing = false;
      if (s.composing) {
        if (codex && Date.now() - readyAt >= 2000) return shut(s, false);
        s.hide = setTimeout(apply, 120);
        return;
      }
      try {
        if (nativeRecording(s.el) || s.inserted) return shut(s, false);
        if (commit(s, text)) {
          s.inserted = true;
          try {
            reportPartial(s);
          } finally {
            shut(s, false);
          }
          return;
        }
      } catch {
        if (draft(s.el) !== original) {
          s.inserted = true;
          return shut(s, false);
        }
      }
      if (++tries < 4) {
        s.hide = setTimeout(apply, 120);
        return;
      }
      // Return control and offer recovery locally instead of waiting for a
      // focus event that might never come. Never send or replace other text.
      if (codex) return shut(s, false);
      // An unavailable editor must never trigger a send or a floating copy panel.
      indicate(s, 'error', '修订完成，等待写入原输入框');
      s.done = false;
      s.last = text;
      ghost(s, '', text);
      s.done = true;
      s.el.addEventListener(
        'focus',
        () => {
          if (target(s)) {
            tries = 0;
            apply();
          }
        },
        { once: true }
      );
    };
    apply();
  }
  const errors = {
    no_key: '请在本机桥接服务中配置 Google 听写密钥',
    limit: 'Google API 额度不足或限流',
    access: '请检查 Google API 密钥权限',
    config: 'Google 转录设置不兼容',
    network: 'Google 听写连接中断',
    model: '此项目无法使用转录模型',
    setup: '请检查听写服务',
    empty: '没有识别到语音',
    audio: '音频连接已断开',
    timeout: '听写超时',
    final_timeout: '未收到修订稿',
    busy: '另一端正在听写',
    interrupted: '听写提前结束',
  };
  async function pump(s) {
    if (current !== s || s.busy || s.done) return;
    s.busy = true;
    try {
      while (current === s && !s.done) {
        let msg;
        if (!s.begun) {
          msg = { op: 'start' };
          if (codex) {
            const hints = vocabulary(s);
            if (hints.length) msg.hints = hints;
          }
          s.begun = true;
        } else if (s.frames.length) {
          msg = { op: 'stream', seq: s.seq++, pcm: s.frames.shift() };
        } else if (s.stopping && !s.stopped) {
          s.stopped = true;
          msg = { op: 'stop' };
        } else if (s.stopped) {
          await new Promise(r => setTimeout(r, 120));
          if (current !== s || s.done) return;
          msg = { op: 'status' };
        } else break;
        const v = await send({ id: s.id, ...msg });
        if (s.done || !pipeTarget(s)) {
          if (!s.done) shut(s, true);
          return;
        }
        if (v.provider === 'google') s.google = true;
        if (codex) {
          const terminal = ['error', 'final', 'cancelled'].includes(v.phase);
          if (terminal) s.terminal = true;
          // Even an error packet can carry words newer than the last preview.
          rememberWords(s, v.text, terminal);
          if (v.partial) s.partial = true;
          if (v.phase === 'final') {
            if (!s.stopped) return fail(s, errors.interrupted);
            if (!v.text?.trim()) return s.last.trim() ? fail(s, errors.empty) : shut(s, false);
            return finalise(s, s.last);
          }
          if (v.phase === 'cancelled') return fail(s, errors.interrupted);
        }
        if (codex && s.stopping && v.phase === 'error' && v.reason === 'empty' && !s.last.trim())
          return shut(s, false);
        if (v.phase === 'error') return fail(s, errors[v.reason] || '听写未完成');
        if (v.phase === 'final' && s.stopped) {
          if (!v.text?.trim()) return shut(s, false);
          return finalise(s, v.text);
        }
        if (v.phase === 'cancelled') return shut(s, false);
        if (s.pending) continue;
        if (!codex && v.text) s.last = v.text;
        draw(s, s.stopping ? '正在修订…' : '听写中…', s.last);
      }
    } catch {
      fail(s, '听写连接中断');
    } finally {
      s.busy = false;
    }
  }
  function finish(s, discard = false) {
    if (!s || current !== s || s.ended) return;
    if (discard) {
      s.discard = true;
      return shut(s, !s.done);
    }
    if (s.stopping || s.done) return;
    const hasFrames = !!s.proc && (s.frames.length > 0 || s.seq > 0);
    const hasWords = !!s.last.trim();
    // Silent buffers have a sequence number too. Only literal PCM silence is
    // conclusive; a low volume voice can have its first words in the final.
    if (codex && !hasFrames && hasWords) return fail(s, errors.audio);
    if (!hasFrames || (codex && !s.signal && !hasWords)) return shut(s, true);
    s.stopping = true;
    releaseCapture(s);
    // Start the end-to-end deadline at the actual stop, even if the bridge
    // is still accepting queued audio and hasn't received op:stop yet.
    if (codex)
      s.deadline = setTimeout(() => {
        if (current === s && !s.done) fail(s, errors.final_timeout);
      }, 35000);
    if (codex && !hasWords) {
      // No preview to finish: put the composer back immediately. A quiet or
      // short utterance may still arrive, but only for this unchanged draft.
      s.pending = true;
      s.savedDraft = draft(s.el);
      releaseDisplay(s);
    } else {
      indicate(s, 'finishing');
      draw(s, '正在修订…', s.last);
      // Give the normal final response and a rapid double-click precedence.
      // A second deliberate press can keep a usable draft without waiting.
      if (codex)
        s.keepTimer = setTimeout(() => {
          if (current !== s || s.done || !s.stopping || !s.last.trim()) return;
          s.keepNow = true;
          refreshRail(s);
        }, 1500);
    }
    pump(s);
  }
  async function start(el, button) {
    if (current || document.hidden || nativeRecording(el) || (codex && !allowedField(el, owner(el)))) return;
    el.setAttribute('data-rgby-voice-voice-editor', '');
    for (const old of [...grown.keys()]) if (!old.isConnected) ungrow(old);
    const s = (current = {
      id: crypto.randomUUID(),
      el,
      button,
      href: location.href,
      before: draft(el),
      at: caret(el),
      last: '',
      frames: [],
      seq: 0,
    });
    if (codex) {
      showRescue();
      s.root = owner(el);
      for (const n of owned(s.root, '[data-rgby-voice-dictation-status]')) n.remove();
      s.surface = el.closest('[data-browser-comment-editor-surface]');
      try {
        if (preferences.vocabulary === true) s.terms = collectTerms(s);
      } catch {
        s.terms = null;
      }
    }
    indicate(s, 'starting');
    if (
      button &&
      (document.activeElement === document.body ||
        document.activeElement === button ||
        button.contains(document.activeElement))
    ) {
      el.focus({ preventScroll: true });
      if (isText(el)) el.setSelectionRange(s.at, s.at);
      else if (el.contains(s.at.startContainer)) {
        const selection = getSelection();
        selection.removeAllRanges();
        selection.addRange(s.at.cloneRange());
      }
    }
    draw(s, '正在打开麦克风…');
    s.guard = setInterval(() => {
      if (!pipeTarget(s)) return shut(s, true);
      if (nativeRecording(s.el)) return shut(s, true);
      if (s.pending) {
        if (draft(s.el) !== s.savedDraft) finish(s, true);
        return;
      }
      if (s.done) return;
      if (s.ghost && !s.ghost.box.isConnected) {
        clearGhost(s);
        draw(s, '', s.last);
      }
      if (codex && !s.done && s.phase !== 'error' && !intact(s.rail)) refreshRail(s);
      if (
        s.phase !== 'error' &&
        (!s.button?.isConnected ||
          s.button.getAttribute(mark) !== s.phase ||
          !marks.get(s.button)?.icon?.isConnected)
      )
        indicate(s, s.phase);
      if (!s.stopping && !s.done && Date.now() - (s.lastFrame || s.opened) > 8000) fail(s, '未收到麦克风音频');
    }, 250);
    s.opened = Date.now();
    s.watch = setTimeout(
      () => {
        if (current === s) {
          s.limit = true;
          finish(s);
        }
      },
      limitMinutes * 60 * 1000
    );
    try {
      const ac = (s.ctx = new AudioContext({ sampleRate: 16000 }));
      const resume = ac.resume().catch(() => {});
      const stream = await navigator.mediaDevices.getUserMedia({
        video: false,
        audio: { channelCount: 1, echoCancellation: true },
      });
      if (!target(s)) {
        stream.getTracks().forEach(t => t.stop());
        shut(s, true);
        return;
      }
      s.mic = stream;
      await resume;
      if (!target(s)) return shut(s, true);
      if (ac.sampleRate !== 16000 || ac.state !== 'running') throw Error('not ready');
      const input = (s.source = ac.createMediaStreamSource(stream));
      const proc = (s.proc = ac.createScriptProcessor(2048, 1, 1));
      proc.onaudioprocess = e => {
        if (current !== s || s.done || s.stopping) return;
        if (!pipeTarget(s)) return shut(s, true);
        if (s.stopping || s.done) return;
        const a = e.inputBuffer.getChannelData(0),
          pcm = new Int16Array(a.length);
        s.lastFrame = Date.now();
        levels(s, a);
        for (let i = 0; i < a.length; i++) pcm[i] = Math.min(32767, Math.max(-32768, Math.round(a[i] * 32768)));
        if (codex && !s.signal && pcm.some(v => v !== 0)) s.signal = true;
        if (s.frames.length > 90) return fail(s, '听写连接超时');
        s.frames.push(btoa(String.fromCharCode(...new Uint8Array(pcm.buffer))));
        pump(s);
      };
      stream.getAudioTracks()[0].onended = () => {
        if (current === s && !s.stopping && !s.done) finish(s);
      };
      input.connect(proc);
      proc.connect(ac.destination);
      draw(s, '听写中…');
      pump(s);
    } catch {
      fail(s, '麦克风无法使用');
    }
  }
  // Supply the recognizer with short technical terms, not the chat, draft or URLs.
  function vocabulary(s) {
    if (!s.terms) return [];
    const list = new Set();
    for (const hint of s.terms.values()) {
      const name = hint?.name;
      if (!name || !/^[A-Za-z][A-Za-z0-9]{1,24}$/.test(name)) continue;
      if (
        !/^(?:Lean|Python|Codex|Gemini|Claude|Chrome|Git|Linux|Windows|Rust|Node|Zotero|LaTeX|Markdown|TypeScript|Obsidian|JavaScript|DeepSeek|ChatGPT|GitHub|OpenAI|Google|Anthropic|MCP|API|CSS|HTML|JSON|SQL|React|Docker|PowerShell|Kotlin|Swift|Android|iOS|macOS|CMake)$/.test(
          name
        )
      )
        continue;
      list.add(name);
      if (list.size >= 24) break;
    }
    return [...list];
  }
  function nativeRecording(el) {
    if (!codex) return false;
    return (
      owned(
        owner(el),
        '[data-dictation-recording-controls],[data-dictation-button="dictating"],[data-dictation-button="starting"]'
      ).length > 0
    );
  }
  let observer = null,
    queued = false,
    disposed = false;
  const fallbackButtons = new Set();
  const nativeSlot = '[data-dictation-button]:not([data-rgby-mic]),[data-dictation-recording-controls]';
  function slotFor(root) {
    const usable = n => n && !n.closest('[hidden],[inert],[aria-hidden=true]');
    if (!smallRoot(root)) {
      const row = owned(root, '[data-composer-trailing-controls]').find(usable);
      const pick = q =>
        [...(row?.querySelectorAll(q) || [])].find(n => !n.hasAttribute('data-rgby-mic') && owner(n) === root);
      const last =
        pick('button[data-composer-voice-start],button[type=submit],button.size-token-button-composer') ||
        pick('button:last-of-type');
      return last?.parentElement && [last.parentElement, last];
    }
    const find = q => owned(root, q).find(usable);
    const actions = find('[data-browser-comment-create-actions],[data-question-mic]');
    if (actions) return [actions, actions.firstElementChild];
    const submit = find(
      '[data-browser-comment-editor-footer-actions] button[type=submit],[data-browser-comment-submit],button[type=submit]'
    );
    if (submit) {
      let anchor = submit;
      if (submit.closest('[data-browser-comment-editor-footer-actions]'))
        anchor = submit.parentElement.firstElementChild;
      else if (submit.parentElement.matches('span.inline-flex')) anchor = submit.parentElement;
      return [anchor.parentElement, anchor];
    }
    const edit = find('[data-browser-comment-editor-footer-actions]');
    if (edit) return [edit, null];
    if (root.matches('[data-comment-reply-composer],[data-codex-feedback-dictation]')) {
      const last = owned(root, 'button')
        .filter(n => usable(n) && !n.matches('[data-rgby-mic],[data-rgby-voice-speech-action]'))
        .at(-1);
      if (last) return [last.parentElement, last];
    }
    return null;
  }
  function dropFallback(b) {
    fallbackButtons.delete(b);
    unmark(b);
    b.remove();
  }
  function restoreButtons() {
    queued = false;
    if (disposed) return;
    for (const b of fallbackButtons) if (!b.isConnected || !owner(b)) dropFallback(b);
    const roots = new Set([...document.querySelectorAll(rootMarkers)].map(owner));
    for (const root of roots) {
      if (!root) continue;
      let [btn, ...duplicates] = owned(root, '[data-rgby-mic]');
      duplicates.forEach(dropFallback);
      const native = owned(root, nativeSlot).some(n => !n.closest('[hidden],[inert],[aria-hidden=true]'));
      const slot = !native && fields(root).length ? slotFor(root) : null;
      if (!slot) {
        if (btn) dropFallback(btn);
        continue;
      }
      const [row, anchor] = slot;
      if (!row || row.closest('[contenteditable=true],textarea')) continue;
      if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute('data-rgby-mic', '');
        btn.setAttribute('aria-label', '听写');
        btn.title = '听写 (Ctrl + Shift + D)';
        btn.className = voiceButtonClass;
        btn.setAttribute('aria-keyshortcuts', 'Control+Shift+D');
        btn.append(glyph('mic'));
        fallbackButtons.add(btn);
      }
      btn.toggleAttribute('data-rgby-mini-mic', smallRoot(root));
      if (btn.parentElement !== row || (anchor !== btn && btn.nextElementSibling !== anchor))
        row.insertBefore(btn, anchor);
    }
    if (rescued.size) showRescue();
    if (current && codex) {
      const s = current;
      if (!pipeTarget(s) || nativeRecording(s.el)) return shut(s, !s.done);
      if (s !== current) return;
      if (
        !current.pending &&
        !current.done &&
        (!current.button?.isConnected || (current.rail && !intact(current.rail)))
      )
        indicate(current, current.phase);
    }
  }
  const trigger =
    '[data-rgby-voice-speech-row],[data-rgby-voice-speech-strip],[data-rgby-voice-speech-action],' +
    rootMarkers +
    ',' +
    controls +
    ',' +
    noteInput +
    ',[data-dictation-button],[data-dictation-recording-controls],[data-rgby-mic],' +
    editFields;
  function scheduleRestore() {
    if (!queued && !disposed) {
      queued = true;
      queueMicrotask(restoreButtons);
    }
  }
  function onVoiceFocus(e) {
    if (codex && e.target?.closest?.(rootMarkers + ',' + question)) scheduleRestore();
  }
  if (codex && window.MutationObserver) {
    restoreButtons();
    window.addEventListener('focusin', onVoiceFocus, true);
    observer = new window.MutationObserver(records => {
      if (queued || disposed) return;
      for (const rec of records) {
        const t = rec.target;
        if (rec.type === 'attributes') {
          if (t.matches(trigger) || t.closest(notes + ',' + question) || t.querySelector(rootMarkers)) {
            scheduleRestore();
            return;
          }
          continue;
        }
        if (
          [...rec.addedNodes, ...rec.removedNodes].some(
            n =>
              n.nodeType === 1 &&
              (n.matches(trigger) ||
                n.querySelector(trigger) ||
                ((n.matches('button') || n.querySelector('button')) && t.closest(controls + ',' + notes)))
          )
        ) {
          scheduleRestore();
          return;
        }
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['hidden', 'contenteditable', 'aria-hidden', 'inert', 'data-dictation-button'],
    });
  }
  const buttonOf = e =>
    e.target?.closest?.('button,[role=button]') || e.target?.closest?.('[data-dictation-button]');
  function pointer(e) {
    if (!e.isTrusted || e.button !== 0) return;
    if (codex && e.type === 'pointerdown') {
      stopPress = null;
      stopRelease = null;
    }
    if (e.altKey) return;
    const b = buttonOf(e);
    if (codex && (rescueClick(e, b) || speechAction(e, b))) return;
    if (!isMic(b) || !editor(b)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  function click(e) {
    if (!e.isTrusted || e.button !== 0 || e.altKey) return;
    if (codex && followupClick(e)) return;
    const b = buttonOf(e);
    if (codex && (rescueClick(e, b) || speechAction(e, b))) return;
    if (current?.pending && b && owner(b) === current.root && !isMic(b)) finish(current, true);
    if (
      codex &&
      current &&
      !current.done &&
      smallRoot(current.root) &&
      owner(b) === current.root &&
      b?.matches('button[type=submit],[data-browser-comment-submit]')
    ) {
      e.preventDefault();
      e.stopImmediatePropagation();
      finish(current);
      return;
    }
    if (!isMic(b)) return;
    const el = editor(b);
    if (!el) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (current?.pending) finish(current, true);
    if (current?.done) shut(current, false);
    if (current) {
      if (!codex || current.el === el) return finish(current);
      if (target(current)) return;
      shut(current, true);
    }
    start(el, b);
  }
  function codexDictationKey(e) {
    // This alternate binding is local to the composer, not a system keyboard remap.
    const f1 =
      preferences.f1 !== false && e.key === 'F1' && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey;
    if (!f1) {
      if (!e.ctrlKey || !e.shiftKey || e.altKey || e.metaKey) return false;
      if (e.code !== 'KeyD' && !((!e.code || e.code === 'Unidentified') && /^[dD]$/.test(e.key))) return false;
    }
    // A previous capture listener in a not-yet-refreshed window may own this press.
    if (e.defaultPrevented && !current) return false;
    const active = document.activeElement;
    if (
      e.target?.closest?.('[data-codex-shortcut-capture]') ||
      active?.closest?.('[data-codex-shortcut-capture]')
    )
      return false;
    // Bind only to this window's composer. Never record into a search field or another tab.
    const s = current?.pending ? null : current;
    let el = s?.el;
    if (!s) {
      if (document.hidden || !document.hasFocus()) return false;
      if (active?.closest?.('input,select,[role=searchbox],[data-codex-terminal]')) return false;
      const root = owner(active);
      const dialog = active?.closest?.('[role=dialog],[aria-modal=true]');
      if (dialog && (!smallRoot(root) || (!dialog.contains(root) && !root.contains(dialog)))) return false;
      if (
        [...document.querySelectorAll('[aria-modal=true]:not([aria-hidden=true],[hidden])')].some(
          m => !m.contains(active)
        )
      )
        return false;
      if (active?.closest?.('textarea,[contenteditable]') && !active.closest(editFields)) return false;
      el = editor(null);
      if (!el || !owner(el)) return false;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat || s?.done || s?.stopping) return true;
    if (nativeRecording(el)) {
      if (s) shut(s, true);
      return true;
    }
    if (s) {
      if (!target(s)) shut(s, true);
      // The shortcut stops the existing capture, never starts one in the
      // field the user happens to be looking at now.
      else finish(s);
    } else {
      if (current?.pending) finish(current, true);
      start(el, identify({ el }));
    }
    return true;
  }
  function keydown(e) {
    if (!e.isTrusted || e.isComposing || e.keyCode === 229) return;
    if (codex && codexDictationKey(e)) return;
    const s = current;
    const onRail = !!(s?.rail && e.target?.nodeType && s.rail.strip.contains(e.target));
    const here =
      s &&
      (onRail ||
        e.target === document.body ||
        e.target === document.documentElement ||
        e.target === window ||
        e.target === document ||
        s.el.contains(e.target) ||
        s.button?.contains(e.target));
    if (here && s.pending && e.key === 'Enter' && !e.repeat) {
      finish(s, true);
      return;
    }
    if (
      here &&
      !onRail &&
      !s.done &&
      e.key === 'Enter' &&
      !e.shiftKey &&
      !e.altKey &&
      !e.ctrlKey &&
      !e.metaKey
    ) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat && !s.stopping) finish(s);
      return;
    }
    if (e.repeat) return;
    if (current && e.key === 'Escape' && here) {
      e.preventDefault();
      e.stopImmediatePropagation();
      finish(current, true);
      return;
    }
    if (
      !codex &&
      e.ctrlKey &&
      e.altKey &&
      !e.shiftKey &&
      e.code === 'KeyM' &&
      !document.hidden &&
      document.hasFocus()
    ) {
      const el = editor(null);
      if (!el) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (current?.done) shut(current, false);
      if (current) finish(current);
      else start(el, null);
      return;
    }
  }
  function changed(e) {
    if (current?.el.contains(e.target)) {
      if (current.pending) {
        finish(current, true);
        return;
      }
      current.edited = true;
      if (!current.done) draw(current, '', current.last);
    } else if (grown.has(e.target)) sizeAfter(e.target);
  }
  function leave() {
    stopPress = stopRelease = null;
    if (current) shut(current, !current.done);
  }
  function regain(e) {
    if (e.target === window && current && !current.ended) scheduleRestore();
  }
  function lostField(e) {
    if (
      current?.composing &&
      current.el.contains(e.target) &&
      (!e.relatedTarget?.nodeType || !current.el.contains(e.relatedTarget))
    )
      current.composing = false;
  }
  function hidden() {
    if (document.hidden && current && !current.stopping && !current.done) finish(current);
  }
  function compose(e) {
    if (!current?.el.contains(e.target)) return;
    if (current.pending && e.type === 'compositionstart') return finish(current, true);
    current.composing = e.type === 'compositionstart';
  }
  const events = [
    ['compositionstart', compose],
    ['compositionend', compose],
    ['pointerdown', pointer],
    ['mousedown', pointer],
    ['click', click],
    ['keydown', keydown],
    ['input', changed],
    ['pagehide', leave],
    ['visibilitychange', hidden],
  ];
  if (codex)
    events.push(
      ['pointerup', releaseStop],
      ['pointercancel', cancelPress],
      ['blur', cancelPress],
      ['focus', regain],
      ['focusout', lostField]
    );
  for (const [type, fn] of events) window.addEventListener(type, fn, true);
  window[key] = {
    version: codex ? 25 : 6,
    active: () => !!current,
    dispose() {
      disposed = true;
      observer?.disconnect();
      for (const item of rescued) forgetRescue(item);
      for (const n of document.querySelectorAll('[data-rgby-voice-dictation-status]')) n.remove();
      window.removeEventListener('focusin', onVoiceFocus, true);
      for (const b of fallbackButtons) b.remove();
      fallbackButtons.clear();
      leave();
      for (const b of [...marks.keys()]) unmark(b);
      for (const el of [...grown.keys()]) ungrow(el);
      sheet.remove();
      paint.remove();
      for (const e of document.querySelectorAll(stamp)) e.removeAttribute('data-rgby-voice-voice-editor');
      for (const [type, fn] of events) window.removeEventListener(type, fn, true);
      delete window[key];
    },
  };
  return true;
}
