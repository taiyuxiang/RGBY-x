// RGBY-x optional __APP__ services • __VERSION__. Review before running; run again to remove.
(() => {
  'use strict';
  const client = '__CLIENT__',
    codex = client === 'codex';
  const hosts = codex
    ? ['app://-']
    : ['https://claude.ai', 'https://app.claude.ai', 'https://claude.com', 'app://localhost'];
  const shell = codex
    ? '[data-codex-composer-root],[data-composer-body],[data-composer-input]'
    : '[data-cds-part="composer-card"],[data-testid="chat-input"],[data-testid="code-prompt-input"],[data-message-box]';
  const key = Symbol.for('rgby.services.' + client);
  if (window === top && typeof window[key] === 'function') return window[key]();
  if (
    window !== top ||
    !hosts.includes(location.protocol + '//' + location.host) ||
    /^\/(?:login|auth|oauth|settings|sign-in|signup|billing)(?:[/?#]|$)/i.test(location.pathname) ||
    !document.querySelector(shell)
  )
    return 'RGBY-x: select the intended desktop chat window first.';
  const voiceKey = Symbol.for('rgby.services.dictation.v1');
  let disposed = false,
    activated = false,
    address = '',
    token = '',
    stopTranslation = null,
    voice = null;
  let session = null;
  const stop = new AbortController();

  /*__VOICE__*/
  /*__TRANSLATION__*/

  function request(kind, data, signal = stop.signal) {
    if (!address || !token || disposed || !['voice', 'pair', 'translate', 'disconnect'].includes(kind))
      return Promise.reject(Error('not paired'));
    const timeout = AbortSignal.timeout(kind === 'translate' ? 30000 : 5500);
    return fetch(address + '/' + kind, {
      method: 'POST',
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json', 'X-RGBY-Session': token },
      body: JSON.stringify(data),
      signal: AbortSignal.any([timeout, signal]),
    });
  }
  async function send(data) {
    if (!activated || !session?.voice) throw Error('not enabled');
    let response;
    try {
      response = await request('voice', data);
    } catch (error) {
      if (!disposed) status.textContent = 'Disconnected · 点击停用并重新配对';
      throw error;
    }
    if (!disposed && response.status === 403) status.textContent = 'Expired · 点击停用并重新配对';
    if (!response.ok) return { phase: 'error', reason: response.status === 409 ? 'busy' : 'network' };
    return response.json();
  }
  const host = document.createElement('div');
  host.setAttribute('data-rgby-services-panel', '');
  const panel = host.attachShadow({ mode: 'closed' });
  const el = (tag, text, parent, cls) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (cls) node.className = cls;
    parent.append(node);
    return node;
  };
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(
    ':host{all:initial}*{box-sizing:border-box}dialog{position:fixed;inset:0;margin:auto;background:#202020;color:#e1e1e1;' +
      'border:1px solid #555;padding:22px 24px;max-width:min(465px,92vw);max-height:90vh;overflow:auto;' +
      'font:14px/1.5 var(--k-ui,"RGBY Dash","RGBY UI","Open Sans","RGBY Han","Source Han Serif SC","Source Han Serif CN","思源宋体",serif);color-scheme:dark;}dialog::backdrop{background:#0008}' +
      'h2{margin:0;font:600 18px/1.45 var(--k-ui,"RGBY Dash","RGBY UI","Open Sans","RGBY Han","Source Han Serif SC","Source Han Serif CN","思源宋体",serif)}p{margin:10px 0}label{display:block;margin:10px 0}' +
      'button,input{font:inherit;accent-color:var(--tint)}input[type=password]{display:block;width:100%;padding:7px}' +
      'button{cursor:pointer;border:0;padding:6px 11px;background:#414141;color:#eee}' +
      'button.primary{background:var(--tint);color:#171717}button:disabled{opacity:.5}button:focus-visible{outline:2px solid white}' +
      'footer{display:flex;gap:10px;justify-content:flex-end;margin-top:14px}' +
      '.error{color:#ffb692}.status{position:fixed;z-index:2147483000;right:0;top:40%;max-width:45vw;' +
      'font:12px/1.15 var(--k-ui,"RGBY Dash","RGBY UI","Open Sans","RGBY Han","Source Han Serif SC","Source Han Serif CN","思源宋体",serif);padding:6px 8px;border-left:3px solid var(--tint);color:#eee;background:#303030}' +
      '.status:not(:focus-visible,:hover){width:23px;overflow:hidden;white-space:nowrap;font-size:0}' +
      '.status:not(:focus-visible,:hover)::before{content:"×";font-size:12px;color:var(--tint)}' +
      '[hidden]{display:none!important}'
  );
  panel.adoptedStyleSheets = [sheet];
  host.style.setProperty('--tint', codex ? '#74aa9c' : '#d97757');
  const dialog = el('dialog', '', panel);
  const heading = el('h2', 'RGBY-x · ' + (codex ? 'Codex' : 'Claude'), dialog);
  heading.id = 'rgby-title';
  dialog.setAttribute('aria-labelledby', heading.id);
  const directions = el(
    'p',
    'Start the local bridge. Enter its temporary pairing code, never an API key. Use only in a trusted client.',
    dialog
  );
  const label = el('label', 'Pairing code · 本机配对码', dialog);
  const input = el('input', '', label);
  input.type = 'password';
  input.autocomplete = 'off';
  input.maxLength = 42;
  input.placeholder = 'port:code';
  const options = el('section', '', dialog);
  const error = el('p', '', dialog, 'error');
  error.setAttribute('role', 'status');
  const actions = el('footer', '', dialog);
  const cancel = el('button', 'Cancel · 取消', actions);
  const next = el('button', 'Pair · 配对', actions, 'primary');
  const status = el('button', 'RGBY · Disconnect', panel, 'status');
  status.hidden = true;
  document.body.append(host);
  const preferences = {};
  function choice(id, title, checked = false) {
    const control = el('label', '', options);
    const item = el('input', '', control);
    item.type = 'checkbox';
    item.checked = checked;
    control.append(document.createTextNode(' ' + title));
    preferences[id] = item;
  }
  function remove(force = false) {
    if (voice?.active() && !force) return 'RGBY-x: finish dictation first to keep your words.';
    if (disposed) return 'RGBY-x: disconnected.';
    voice?.dispose();
    stopTranslation?.();
    if (session) request('disconnect', {}, AbortSignal.timeout(1200)).catch(() => {});
    disposed = true;
    stop.abort();
    address = token = input.value = '';
    session = null;
    window.removeEventListener('pagehide', onLeave);
    dialog.close?.();
    host.remove();
    delete window[key];
    return 'RGBY-x: disconnected.';
  }
  function onLeave() {
    remove(true);
  }
  window.addEventListener('pagehide', onLeave, { once: true });
  window[key] = () => remove(false);
  cancel.onclick = () => remove();
  dialog.oncancel = e => {
    e.preventDefault();
    remove();
  };
  status.onclick = e => {
    if (!e.isTrusted) return;
    if (voice?.active()) {
      status.textContent = 'Stop dictation first · 请先停止听写';
      return;
    }
    remove();
  };
  // Keep keystrokes in the pairing panel out of the host composer.
  for (const evt of ['keydown', 'keyup', 'paste']) dialog.addEventListener(evt, e => e.stopPropagation());
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.isTrusted && !e.isComposing) {
      e.preventDefault();
      next.onclick(e);
    }
  });
  next.onclick = async e => {
    if (!e.isTrusted || next.disabled || disposed) return;
    error.textContent = '';
    if (!session) {
      const code = /^([1-9]\d{3,4}):([A-Za-z0-9_-]{32})$/.exec(input.value.trim());
      input.value = '';
      if (!code || Number(code[1]) < 1024 || Number(code[1]) > 65535) {
        error.textContent = 'Invalid pairing code.';
        return;
      }
      address = 'http://127.0.0.1:' + code[1];
      token = code[2];
      next.disabled = true;
      try {
        const response = await request('pair', { client });
        if (!response.ok) throw Error('pair');
        const info = await response.json();
        if (disposed) return;
        if (
          info.client !== client ||
          typeof info.session !== 'string' ||
          !/^[A-Za-z0-9_-]{43}$/.test(info.session)
        )
          throw Error('identity');
        session = info;
        token = info.session;
        label.hidden = true;
        directions.textContent =
          'Select only what you want to share. Cloud providers may charge your account. No service is active before you confirm.';
        if (info.voice) {
          choice(
            'voice',
            'Google · Send microphone audio for live dictation on click or shortcut. 听写时发送音频。'
          );
          if (codex) {
            choice('f1', 'Also use F1 in the composer · 输入框启用 F1', true);
            choice(
              'vocabulary',
              'Optional: check local draft and conversation for approved technology names; send matched names to Google.'
            );
          } else choice('hour', 'One-hour dictation limit instead of 14 minutes.');
        }
        if (!codex && (info.deepseek || info.offline)) {
          choice(
            'translate',
            info.deepseek
              ? 'DeepSeek · Automatically translate new visible English status summaries. 新的可见英文状态摘要会发送到云端。'
              : 'Translate new visible English status summaries on this device only. 仅离线翻译。'
          );
          choice('expand', 'Expand new status summaries · 自动展开新的状态摘要');
        }
        next.textContent = 'Enable · 启用';
      } catch {
        token = '';
        error.textContent =
          'Could not pair. Check the client, code and local network permissions. No service started.';
      } finally {
        next.disabled = false;
      }
      return;
    }
    const o = Object.fromEntries(Object.entries(preferences).map(([k, v]) => [k, v.checked]));
    if (!o.voice && !o.translate) {
      error.textContent = 'Choose dictation or translation, or cancel.';
      return;
    }
    try {
      activated = true;
      if (o.voice) {
        if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext || !installVoice(send, client, o))
          throw Error('voice');
        voice = window[voiceKey];
      }
      if (o.translate && !codex) stopTranslation = installTranslation(request, o);
      const services = [
        o.voice ? 'Google mic' : '',
        o.translate ? (session.deepseek ? 'DeepSeek' : 'Local EN→ZH') : '',
      ].filter(Boolean);
      status.textContent = 'RGBY · ' + services.join(' + ') + ' · ×';
      status.title = 'Disconnect RGBY services · 停用服务';
      status.hidden = false;
      dialog.close();
    } catch {
      remove(true);
      console.warn('RGBY-x: service setup unavailable. The theme is unchanged.');
    }
  };
  try {
    dialog.showModal();
    input.focus();
  } catch {
    remove(true);
    return 'RGBY-x: a native modal dialog is required.';
  }
  return 'RGBY-x: pairing dialog opened. No cloud service is active yet.';
})();
