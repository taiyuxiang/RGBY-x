import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
const install = Function(
  'return (' + readFileSync(new URL('../services/dictation.js', import.meta.url), 'utf8') + ')'
)();
const { JSDOM } = createRequire(import.meta.url)('jsdom');
const input = '<div class="ProseMirror" tabindex=0 contenteditable="true"><p>草稿</p></div>';
const main =
  '<div data-codex-composer-root><div data-composer-body><div data-composer-rows><div>' +
  input +
  '</div><div data-composer-leading-controls></div><div data-composer-trailing-controls><button type="button" class="size-token-button-composer">Send</button></div></div></div></div>';
const create =
  '<div data-browser-comment-create-actions><span class="inline-flex"><button type=button data-browser-comment-submit>OK</button></span></div>';
const edit =
  '<div data-browser-comment-editor-footer-actions><div></div><div><button type=button>Cancel</button><button type="submit">Save</button></div></div>';
const comment = (kind, field = input) =>
  '<div data-browser-comment-editor-surface><div data-browser-comment-editor-tray-surface><input type=search></div><div data-browser-comment-editor-input-shell><div inert aria-hidden="true">' +
  input +
  '</div><div style="position:relative">' +
  field +
  '</div></div>' +
  (kind === 'edit'
    ? edit
    : '<div data-browser-comment-editor-footer-actions aria-hidden="true"></div>' + create) +
  '</div>';
const button = '[data-rgby-mic]';
const winKey = Symbol.for('rgby.services.dictation.v1');
async function run(action, kind = 'create', plain = false) {
  const dom = new JSDOM(
    '<!doctype html><body><main><section data-thread-find-target="conversation"><div data-user-message-bubble>Markdown ExampleTerm</div></section>' +
      main +
      '</main><aside>' +
      main +
      '</aside><input type="search"><textarea id=unrelated></textarea></body>',
    { url: 'https://unit.invalid/', pretendToBeVisual: true }
  );
  const w = dom.window,
    doc = w.document,
    events = {},
    log = [],
    send = async p => {
      log.push(p);
      return p.op === 'cancel'
        ? { phase: 'cancelled' }
        : p.op === 'status'
          ? { phase: 'final', provider: 'google', text: '听写' }
          : p.op === 'stop'
            ? { phase: 'finishing' }
            : { phase: 'recording', text: '预览' };
    };
  Object.assign(globalThis, {
    window: w,
    document: doc,
    location: w.location,
    innerWidth: 1350,
    innerHeight: 850,
    getSelection: w.getSelection.bind(w),
    InputEvent: w.InputEvent,
  });
  Object.defineProperty(globalThis, 'navigator', { value: w.navigator, configurable: true });
  const listen = w.addEventListener.bind(w);
  w.addEventListener = (n, f, ...args) => {
    listen(n, f, ...args);
    events[n] = f;
  };
  let grabs = 0,
    stops = 0,
    commits = 0,
    submit = 0,
    proc;
  const track = {
    stop() {
      stops++;
    },
  };
  Object.defineProperty(w.navigator, 'mediaDevices', {
    value: {
      getUserMedia: async () => {
        grabs++;
        return { getTracks: () => [track], getAudioTracks: () => [track] };
      },
    },
  });
  globalThis.AudioContext = class {
    constructor() {
      this.sampleRate = 16000;
      this.state = 'running';
    }
    async resume() {}
    async close() {}
    createMediaStreamSource() {
      return { connect() {}, disconnect() {} };
    }
    createScriptProcessor() {
      return (proc = { connect() {}, disconnect() {} });
    }
  };
  w.HTMLElement.prototype.getClientRects = function () {
    return this.closest('[hidden]') ? [] : [{}];
  };
  w.HTMLElement.prototype.getBoundingClientRect = () => ({ left: 2, top: 1, width: 105, height: 25 });
  Object.defineProperties(w.HTMLElement.prototype, {
    clientWidth: {
      get() {
        return 105;
      },
    },
    clientHeight: {
      get() {
        return 25;
      },
    },
    scrollHeight: {
      get() {
        return 45;
      },
    },
    offsetHeight: {
      get() {
        return 27;
      },
    },
  });
  w.HTMLCanvasElement.prototype.getContext = () => ({
    setTransform() {},
    beginPath() {},
    clearRect() {},
    roundRect() {},
    fill() {},
  });
  doc.hasFocus = () => true;
  doc.execCommand = (op, _, text) => {
    commits++;
    const f = doc.activeElement;
    if (f.tagName === 'TEXTAREA') f.setRangeText(text, f.selectionEnd, f.selectionEnd, 'end');
    else w.getSelection().getRangeAt(0).insertNode(doc.createTextNode(text));
    f.dispatchEvent(new w.InputEvent('input', { bubbles: true }));
    return true;
  };
  const click = (b, type = 'click') => {
    let captured = false;
    events[type]({
      type,
      button: 0,
      isTrusted: true,
      target: b,
      preventDefault() {
        captured = true;
      },
      stopImmediatePropagation() {},
    });
    return captured;
  };
  const press = (el, key = 'D') => {
    let captured = false;
    events.keydown({
      type: 'keydown',
      isTrusted: true,
      key,
      keyCode: 0,
      code: key === 'D' ? 'KeyD' : key,
      ctrlKey: key === 'D',
      shiftKey: key === 'D',
      target: el,
      preventDefault() {
        captured = true;
      },
      stopImmediatePropagation() {},
    });
    return captured;
  };
  install(send, 'codex');
  assert.equal(doc.querySelectorAll(button).length, 2);
  for (const f of doc.querySelectorAll('input,#unrelated')) {
    f.focus();
    assert.equal(press(f), false);
  }
  const host = doc.createElement('div'),
    field = plain ? '<textarea>草稿</textarea>' : input;
  host.setAttribute('data-selected-text-annotation-editor', '');
  if (action === 'dialog') {
    host.setAttribute('role', 'dialog');
    host.setAttribute('aria-modal', 'true');
  }
  host.innerHTML = '<form>' + comment(kind, field) + '</form>';
  host.querySelector('form').onsubmit = () => {
    submit++;
    return false;
  };
  (action === 'nested' ? doc.querySelector('[data-codex-composer-root]') : doc.body).append(host);
  await wait(5);
  const el = host.querySelector('[data-browser-comment-editor-input-shell]>div:last-child').firstElementChild;
  const value = () => (plain ? el.value : el.textContent);
  let mic = host.querySelector(button);
  assert.ok(mic, action + ' initial mic');
  assert.ok(
    mic.closest(
      kind === 'edit' ? '[data-browser-comment-editor-footer-actions]' : '[data-browser-comment-create-actions]'
    )
  );
  assert.equal(mic.type, 'button');
  if (mic.hasAttribute('data-rgby-mic')) {
    const glyph = mic.querySelector('svg.icon-leading');
    assert.ok(glyph);
    assert.equal(glyph.getAttribute('width'), '16');
    assert.equal(glyph.getAttribute('height'), '16');
    assert.equal(glyph.getAttribute('viewBox'), '0 0 20 20');
    assert.ok(mic.classList.contains('size-token-button-composer'));
  }
  assert.equal(doc.querySelectorAll(button).length, 3);
  const search = host.querySelector('input');
  search.focus();
  assert.equal(press(search), false);
  if (action === 'remount') {
    const row = mic.parentElement;
    row.innerHTML = '<span><button data-browser-comment-submit>OK</button></span>';
    await wait(8);
    assert.equal(host.querySelectorAll(button).length, 1);
    const native = doc.createElement('button');
    native.setAttribute('data-dictation-button', 'idle');
    row.prepend(native);
    await wait(8);
    assert.equal(host.querySelectorAll(button).length, 0);
    native.remove();
    await wait(8);
    mic = host.querySelector(button);
    assert.ok(mic);
  }
  if (action === 'late') {
    el.removeAttribute('contenteditable');
    await wait(5);
    assert.equal(host.querySelectorAll(button).length, 0);
    el.setAttribute('contenteditable', 'true');
    await wait(5);
    mic = host.querySelector(button);
    assert.ok(mic);
  }
  el.focus();
  if (plain) el.setSelectionRange(1, 1);
  else w.getSelection().collapse(el.firstChild.firstChild, 1);
  if (['click', 'edit', 'remount', 'nested'].includes(action)) {
    assert.equal(click(mic, 'pointerdown'), true);
    assert.equal(click(mic, 'mousedown'), true);
    assert.equal(grabs, 0);
    assert.equal(click(mic.querySelector('svg')), true);
  } else assert.equal(press(el), true);
  await wait(7);
  assert.equal(grabs, 1);
  assert.equal(log[0].op, 'start');
  assert.equal(log[0].hints, undefined);
  assert.equal(host.querySelectorAll('[data-rgby-voice-speech-row=compact]').length, 1);
  proc.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(2048).fill(0.14) } });
  await wait(10);
  const stop = host.querySelector('[data-rgby-voice-speech-action=stop]'),
    toggle = host.querySelector('[data-rgby-voice-speech-action=wave]');
  assert.equal(stop.disabled, false);
  assert.equal(value(), '草稿');
  assert.equal(host.querySelectorAll('[data-rgby-voice-meter] > span').length, 5);
  assert.equal(host.querySelectorAll('canvas').length, 0);
  assert.equal(host.querySelector('[data-rgby-voice-elapsed]').textContent, '00:00');
  assert.equal(host.querySelector('[data-rgby-voice-voice-inline]').textContent, '草预览稿');
  assert.equal(w.getComputedStyle(el).opacity, '0');
  click(toggle);
  assert.equal(host.querySelector('[data-rgby-voice-voice-inline]'), null);
  click(toggle);
  assert.equal(host.querySelectorAll('[data-rgby-voice-voice-inline]').length, 1);
  if (action === 'cancel') click(host.querySelector('[data-rgby-voice-speech-action=cancel]'));
  else if (action === 'esc') assert.equal(press(el, 'Escape'), true);
  else if (action === 'close') host.remove();
  else if (action === 'replace') host.innerHTML = '<form>' + comment('create') + '</form>';
  else if (action === 'hide') host.hidden = true;
  else if (action === 'enter') assert.equal(press(el, 'Enter'), true);
  else if (action === 'key' || action === 'dialog') assert.equal(press(el), true);
  else {
    assert.equal(click(stop), true);
    if (action === 'lateClose') host.remove();
    if (action === 'focusMoved') doc.querySelector('aside .ProseMirror').focus();
  }
  await wait(235);
  assert.equal(w[winKey].active(), false);
  assert.equal(stops, 1);
  assert.equal(grabs, 1);
  assert.equal(submit, 0);
  const expected = !['close', 'cancel', 'esc', 'replace', 'hide', 'lateClose'].includes(action);
  assert.equal(value(), expected ? '草听写稿' : '草稿', action);
  assert.ok(commits <= 1);
  assert.equal(log.filter(p => p.op === 'start').length, 1);
  assert.equal(log.filter(p => p.op === 'stop').length <= 1, true);
  assert.equal(
    doc.querySelectorAll(
      '[data-rgby-voice-speech-row],[data-rgby-voice-voice-inline],[data-rgby-voice-live-flow]'
    ).length,
    0
  );
  assert.equal(doc.querySelector('main .ProseMirror').textContent, '草稿');
  assert.equal(doc.querySelector('aside .ProseMirror').textContent, '草稿');
  if (action === 'focusMoved') assert.equal(doc.activeElement, doc.querySelector('aside .ProseMirror'));
  assert.equal(
    doc.querySelectorAll('main [data-codex-composer-root] > [data-composer-body] ' + button).length,
    1
  );
  assert.equal(doc.querySelectorAll('aside ' + button).length, 1);
  if (host.isConnected && !host.hidden) assert.equal(host.querySelectorAll(button).length, 1);
  w[winKey].dispose();
  assert.equal(doc.querySelectorAll(button).length, 0);
  w.close();
  console.log(action, kind, plain ? 'textarea' : 'rich', 'pass');
}
for (const x of [
  'click',
  'key',
  'remount',
  'late',
  'nested',
  'dialog',
  'esc',
  'cancel',
  'close',
  'lateClose',
  'replace',
  'focusMoved',
  'enter',
  'hide',
])
  await run(x);
await run('edit', 'edit');
await run('key', 'edit', true);
await run('click', 'create', true);
