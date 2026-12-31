// Only new Claude status summaries shown in the current window. Never post historical turns.
function installTranslation(request, preferences = {}) {
  const id = Symbol.for('rgby.visible.zh'),
    scope = document;
  if (window[id]) throw Error('Translation is already active');
  const region = '[data-epitaxy-transcript-region]',
    row = '[data-perf-row]',
    msg = '[data-turn-key]';
  const editor =
    '[data-testid="chat-input"],[data-testid="code-prompt-input"],[data-message-box],[data-composer-editor]';
  const send =
    '[data-testid="chat-input-send"],[data-testid="code-prompt-send"],[data-cds="ChatComposerActions"] button[type=submit]';
  const card = '[data-cds="TurnStatus"][data-item-key]:not([data-tool-anchor])';
  const toggle = 'button[data-cds-row-toggle][aria-expanded]';
  const sel =
    '[data-cds-row-panel][data-open] .prose p,[data-cds-row-panel][data-open].prose p,[data-cds-row-panel][data-open] .prose li:not(:has(p,li))';
  const all = (s, r = scope) => Array.from(r.querySelectorAll(s));
  const boxes = () =>
    all(region + ' ' + card).filter(
      b =>
        /:(?:grp:)?th\d+$/.test(b.dataset.itemKey) &&
        b.closest('[data-testid="assistant-message"],[data-transcript-row],[data-transcript-tail]') &&
        !b.closest('[data-approval-prompt],[role="dialog"],[data-tool-anchor]')
    );
  const show = e =>
    !!(
      e?.isConnected &&
      e.getClientRects().length &&
      e.checkVisibility({ visibilityProperty: true, opacityProperty: true })
    );
  const inView = e => {
    if (!show(e) || document.hidden) return false;
    const r = e.getBoundingClientRect(),
      outer = e.closest(region)?.getBoundingClientRect(),
      v = outer?.height ? outer : null;
    return (
      r.bottom > Math.max(0, v?.top ?? 0) &&
      r.top < Math.min(innerHeight, v?.bottom ?? innerHeight) &&
      r.right > 0 &&
      r.left < innerWidth
    );
  };
  const userKey = r =>
    r.querySelector('[data-testid="user-message"]')?.closest(msg)?.dataset.turnKey ||
    r.querySelector('[data-testid="user-message"] ' + msg)?.dataset.turnKey;
  const key = b => b.closest(msg)?.dataset.turnKey || b.dataset.itemKey.split(':grp:')[0];
  const visibleKey = b => b.dataset.itemKey;
  const seen = new Set(),
    allowed = new Set(),
    eligible = new Set(),
    known = new WeakSet(),
    manual = new Set(),
    cache = new Map(),
    slots = new Map(),
    pending = new Map();
  let active = true,
    timer = 0,
    opens = 0,
    done = 0,
    failed = 0,
    working = 0,
    budgetAt = 0,
    armUntil = 0,
    started = 0;
  function snapshot() {
    for (const t of all(region + ' ' + msg)) if (t.dataset.turnKey) seen.add(t.dataset.turnKey);
  }
  snapshot();
  function registerSend() {
    if (document.hidden) return;
    snapshot();
    armUntil = Date.now() + 90000;
    started++;
    schedule(10);
  }
  function onKey(e) {
    if (
      e.isTrusted &&
      e.key === 'Enter' &&
      !e.shiftKey &&
      !e.altKey &&
      !e.isComposing &&
      !e.repeat &&
      e.target.closest?.(editor)
    )
      registerSend();
  }
  function onClick(e) {
    if (!e.isTrusted) return;
    const node = e.target;
    const submit = node.closest?.(send);
    if (submit && !submit.matches(':disabled,[aria-disabled=true]')) {
      registerSend();
      return;
    }
    if (
      node.closest?.(
        'aside,[data-testid="sidebar"],[data-app-frame-sidebar],[data-nav-item],[data-new-row],a[href^="/chat/"],a[href^="/code/"]'
      )
    )
      disarm();
    const b = node.closest?.(toggle),
      c = b?.closest(card);
    if (c && /:(?:grp:)?th\d+$/.test(c.dataset.itemKey)) {
      if (b.getAttribute('aria-expanded') === 'true') manual.add(visibleKey(c));
      else manual.delete(visibleKey(c));
      schedule(80);
    }
  }
  function disarm() {
    armUntil = 0;
    allowed.clear();
    eligible.clear();
    manual.clear();
    cache.clear();
    for (const s of slots.values()) shut(s);
    snapshot();
  }
  function schedule(ms = 105) {
    if (active && !timer) timer = setTimeout(scan, ms);
  }
  const refresh = () => schedule();
  function identify() {
    for (const panel of all(region)) {
      const rs = all(row, panel);
      let owner = false;
      for (const r of rs) {
        const u = userKey(r);
        if (u) {
          if (!seen.has(u) && Date.now() < armUntil && Number(r.dataset.perfRowFromTail) <= 8) {
            allowed.add(u);
            armUntil = 0;
          }
          owner = allowed.has(u);
          seen.add(u);
          continue;
        }
        for (const a of all('[data-testid="assistant-message"][data-turn-key]', r)) {
          const k = a.dataset.turnKey;
          if (!k || seen.has(k)) continue;
          if (owner) eligible.add(k);
          if (
            Date.now() < armUntil &&
            r.dataset.perfRowFromTail === '0' &&
            (a.dataset.isStreaming === 'true' || r.dataset.perfRowStreaming === 'true')
          ) {
            eligible.add(k);
            armUntil = 0;
          }
          seen.add(k);
        }
      }
    }
  }
  function readable(p) {
    if (!p.childElementCount) return p.innerText.trim();
    const read = e => {
      if (e.nodeType === 3) return e.nodeValue;
      if (e.nodeType !== 1 || e.matches('[aria-hidden=true],script,style,[hidden]')) return '';
      if (e.matches('code,pre,a,input,textarea,[contenteditable=true]')) return ' […] ';
      if (e.matches('br')) return ' ';
      if (!show(e) && getComputedStyle(e).display !== 'contents') return '';
      return [...e.childNodes].map(read).join('');
    };
    return read(p).trim();
  }
  function shut(s) {
    clearTimeout(s.timer);
    s.abort?.abort();
    s.out.remove();
    slots.delete(s.p);
  }
  function display(p, b) {
    const out = document.createElement('div');
    out.dataset.rgbyZh = 'v2';
    out.style.cssText =
      'font:14px/1.65 var(--k-ui,"RGBY Dash","RGBY UI","Open Sans","RGBY Han","Source Han Serif SC","Source Han Serif CN","思源宋体",serif);color:#eab39e;margin:4px 0 10px;padding-left:10px;border-left:2px solid #d97757;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text';
    p.after(out);
    let s = { out, p, b, key: key(b), text: '', tries: 0, version: 0 };
    slots.set(p, s);
    return s;
  }
  function valid(s, v) {
    return (
      active &&
      s.version === v &&
      s.p.isConnected &&
      slots.get(s.p) === s &&
      s.b.contains(s.p) &&
      s.b.matches(card) &&
      s.b.hasAttribute('data-open') &&
      !manual.has(visibleKey(s.b)) &&
      s.key === key(s.b) &&
      eligible.has(s.key) &&
      !!s.b.closest(region) &&
      !s.b.closest('[data-approval-prompt],[role="dialog"],[data-tool-anchor]') &&
      !s.p.closest('pre,code,blockquote,[data-rgby-zh],[aria-hidden=true]') &&
      !s.p.querySelector('img,input,button,textarea')
    );
  }
  function wait(s, v, ms) {
    clearTimeout(s.timer);
    s.timer = setTimeout(() => {
      s.timer = 0;
      run(s, v);
    }, ms);
  }
  function remember(text, zh) {
    if (cache.size >= 160) cache.delete(cache.keys().next().value);
    cache.set(text, zh);
  }
  async function run(s, v) {
    if (!valid(s, v) || !inView(s.p)) return;
    const t = s.text;
    if (readable(s.p) !== t) {
      schedule();
      return;
    }
    if (cache.has(t)) {
      s.out.textContent = cache.get(t);
      s.finished = true;
      return;
    }
    if (pending.has(t) || working >= 2 || Date.now() < budgetAt) {
      wait(s, v, Math.max(350, budgetAt - Date.now()));
      return;
    }
    const ac = new AbortController();
    s.abort = ac;
    working++;
    pending.set(t, s);
    s.tries++;
    const expiry = setTimeout(() => ac.abort(), 29000);
    let zh = '';
    s.out.textContent = '翻译中…';
    try {
      const r = await request('translate', { text: t }, ac.signal);
      if (!r.ok) {
        if (r.status === 429) {
          const seconds = Number(r.headers?.get?.('Retry-After'));
          budgetAt = Date.now() + (seconds > 0 ? seconds : 61) * 1000;
        }
        throw Error('HTTP ' + r.status);
      }
      const rd = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let pendingLine = '',
        complete = false;
      for (;;) {
        const part = await rd.read();
        if (part.done) break;
        if (!valid(s, v) || !inView(s.p)) {
          ac.abort();
          return;
        }
        pendingLine += part.value;
        if (pendingLine.length > 160000) throw Error('size');
        const lines = pendingLine.split('\n');
        pendingLine = lines.pop();
        for (const line of lines) {
          const data = JSON.parse(line);
          if (complete) throw Error('framing');
          if (data.done === true) {
            complete = true;
            continue;
          }
          if (typeof data.part !== 'string' || zh.length + data.part.length > 10000) throw Error('invalid');
          zh += data.part;
          s.out.textContent = zh;
        }
      }
      if (!complete || pendingLine || !zh.trim()) throw Error('incomplete');
      remember(t, zh);
      if (valid(s, v)) {
        s.finished = true;
        done++;
      }
    } catch (error) {
      if (!valid(s, v)) return;
      const limited = error.message === 'HTTP 429',
        skip = error.message === 'HTTP 422';
      s.out.textContent = skip
        ? '已跳过可能敏感的片段'
        : limited
          ? '翻译限流，请稍后点击重试'
          : '翻译未完成，点击重试';
      s.finished = true;
      failed++;
      if (!skip) {
        s.out.style.cursor = 'pointer';
        s.out.onclick = e => {
          if (!e.isTrusted) return;
          e.stopPropagation();
          s.tries = 0;
          s.finished = false;
          s.out.onclick = null;
          wait(s, v, 0);
        };
      }
    } finally {
      clearTimeout(expiry);
      working--;
      pending.delete(t);
      if (s.abort === ac) s.abort = null;
    }
  }
  function scan() {
    timer = 0;
    if (!active) return;
    identify();
    for (const s of slots.values()) if (!show(s.p) || !valid(s, s.version) || readable(s.p) !== s.text) shut(s);
    for (const b of boxes()) {
      const k = key(b);
      if (!eligible.has(k) || !show(b) || manual.has(visibleKey(b))) continue;
      const button = b.querySelector(':scope > [data-cds-row] ' + toggle);
      if (!button || button.closest(card) !== b || button.disabled) continue;
      if (button.getAttribute('aria-expanded') === 'false') {
        if (preferences.expand && !known.has(b) && inView(button)) {
          known.add(b);
          button.click();
          opens++;
          schedule(145);
        }
        continue;
      }
      if (!b.hasAttribute('data-open')) continue;
      for (const p of all(sel, b)) {
        if (
          p.closest('[data-cds=TurnStatus]') !== b ||
          !inView(p) ||
          p.closest('pre,code,blockquote,[data-rgby-zh], [aria-hidden=true]') ||
          p.querySelector('img,input,button,textarea')
        )
          continue;
        const t = readable(p);
        if (
          (t.match(/[A-Za-z]/g) || []).length < 6 ||
          (t.match(/[一-龥]/g) || []).length >= t.length * 0.18 ||
          t.length > 2300
        )
          continue;
        let s = slots.get(p) || display(p, b);
        if (!s.out.isConnected || s.out.previousElementSibling !== p) p.after(s.out);
        if (s.text !== t) {
          s.version++;
          s.abort?.abort();
          s.text = t;
          s.tries = 0;
          s.finished = false;
          s.out.onclick = null;
          wait(s, s.version, 450);
        } else if (!s.finished && !s.timer && !s.abort) wait(s, s.version, 150);
      }
    }
  }
  const obs = new MutationObserver(ms => {
    if (
      ms.some(m => !m.target.closest?.('[data-rgby-zh]') && !m.target.parentElement?.closest('[data-rgby-zh]'))
    )
      schedule();
  });
  obs.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: [
      'data-open',
      'data-closed',
      'aria-expanded',
      'data-state',
      'data-item-key',
      'data-is-streaming',
      'data-perf-row-streaming',
      'data-turn-key',
      'data-tool-anchor',
      'data-approval-prompt',
      'aria-hidden',
      'hidden',
      'role',
      'data-cds',
    ],
  });
  const events = [
    ['click', onClick],
    ['keydown', onKey],
    ['scroll', refresh],
    ['visibilitychange', refresh],
  ];
  for (const [n, f] of events) document.addEventListener(n, f, true);
  window.addEventListener('resize', refresh);
  window.addEventListener('popstate', disarm);
  window[id] = {
    version: 2,
    refresh,
    status: () => ({
      v: 2,
      started,
      turns: allowed.size,
      accepted: eligible.size,
      opens,
      done,
      working,
      failed,
      cards: boxes().length,
    }),
    stop() {
      active = false;
      obs.disconnect();
      clearTimeout(timer);
      for (const [n, f] of events) document.removeEventListener(n, f, true);
      window.removeEventListener('resize', refresh);
      window.removeEventListener('popstate', disarm);
      for (const s of slots.values()) shut(s);
      cache.clear();
      seen.clear();
      eligible.clear();
      allowed.clear();
      manual.clear();
      delete window[id];
    },
  };
  scan();
  return () => window[id]?.stop();
}
