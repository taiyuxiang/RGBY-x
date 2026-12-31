// In-memory editor and microphone doubles. Never connects to any cloud service.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
const require = createRequire(import.meta.url);
const installVoice = Function(
  'return (' + readFileSync(new URL('../services/dictation.js', import.meta.url), 'utf8') + ')'
)();
const { JSDOM } = require('jsdom');
const mode = 'test',
  pcm = Buffer.alloc(8192);
async function one(id, editor = 'rich', action = 'success', how = 'mic') {
  const c = id === 'codex';
  const dom = new JSDOM(
    '<!doctype html><body><div data-composer-body><form>' +
      (editor === 'rich'
        ? '<div class="ProseMirror" contenteditable="true" tabindex="0"><p>原稿</p></div>'
        : '<textarea>原稿</textarea>') +
      '<button type="button" ' +
      (c ? 'data-dictation-button' : 'aria-label="Start dictation"') +
      '>Mic</button><button id="send" type="submit" aria-label="Send message"></button></form></div></body>',
    { url: 'https://test.invalid/', pretendToBeVisual: true }
  );
  const win = dom.window,
    doc = win.document,
    events = {};
  const mic = doc.querySelector('button'),
    el = doc.querySelector('.ProseMirror,textarea'),
    get = () => (editor === 'rich' ? el.textContent : el.value);
  el.getClientRects = () => [{}];
  el.focus();
  doc.hasFocus = () => true;
  let submitted = 0,
    stopped = 0,
    audio,
    started = 0,
    writes = 0;
  doc.querySelector('form').onsubmit = () => {
    submitted++;
    return false;
  };
  doc.execCommand = (op, ui, t) => {
    assert.equal(op, 'insertText');
    writes++;
    if (editor === 'rich') {
      const r = win.getSelection().getRangeAt(0);
      r.insertNode(doc.createTextNode(t));
    } else el.setRangeText(t, el.selectionStart, el.selectionEnd, 'end');
    el.dispatchEvent(new win.InputEvent('input', { bubbles: true }));
    return true;
  };
  if (editor === 'plain') el.setSelectionRange(2, 2);
  else {
    const sel = win.getSelection();
    sel.collapse(el.firstChild.firstChild, action === 'middle' ? 1 : action === 'first' ? 0 : 2);
  }
  const old = win.addEventListener.bind(win);
  win.addEventListener = (name, cb, ...args) => {
    old(name, cb, ...args);
    events[name] = cb;
  };
  const track = {
    stop() {
      stopped++;
    },
  };
  Object.defineProperty(win.navigator, 'mediaDevices', {
    value: {
      getUserMedia: async () => {
        started++;
        return { getTracks: () => [track], getAudioTracks: () => [track] };
      },
    },
  });
  Object.assign(globalThis, {
    window: win,
    document: doc,
    location: win.location,
    innerWidth: 1000,
    innerHeight: 840,
    getSelection: win.getSelection.bind(win),
    InputEvent: win.InputEvent,
  });
  Object.defineProperty(globalThis, 'navigator', { value: win.navigator, configurable: true });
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
      return (audio = { connect() {}, disconnect() {} });
    }
  };
  let handler,
    previewed = false;
  if (mode === 'test') {
    const fake = async p => {
      if (action === 'error' && p.op === 'stop') return { phase: 'error', reason: 'timeout' };
      if (p.op === 'status') return { phase: 'final', text: '测试修订稿。' };
      if (p.op === 'cancel') return { phase: 'cancelled' };
      return { phase: p.op === 'stop' ? 'finishing' : 'recording', text: '临时，不应写入' };
    };
    installVoice(fake, id);
  }
  const click = (b = mic, flags = {}) =>
    events.click({
      isTrusted: true,
      target: b,
      button: 0,
      preventDefault() {},
      stopImmediatePropagation() {},
      ...flags,
    });
  const esc = () =>
    events.keydown({
      isTrusted: true,
      key: 'Escape',
      target: el,
      preventDefault() {},
      stopImmediatePropagation() {},
    });
  const enter = (target, mods = {}) => {
    let blocked = false;
    events.keydown({
      isTrusted: true,
      key: 'Enter',
      target,
      preventDefault() {
        blocked = true;
      },
      stopImmediatePropagation() {},
      ...mods,
    });
    return blocked;
  };
  const box = () => doc.querySelector('[data-rgby-voice-dictation]');
  const state = () => box()?.firstChild?.textContent || '';
  click(doc.querySelector('#send'));
  click(mic, { isTrusted: false });
  click(mic, { altKey: true });
  assert.equal(started, 0);
  const dkey = (opts = {}) => {
    let blocked = 0;
    events.keydown({
      isTrusted: true,
      key: 'D',
      code: 'KeyD',
      ctrlKey: true,
      shiftKey: true,
      target: el,
      preventDefault() {
        blocked |= 1;
      },
      stopImmediatePropagation() {
        blocked |= 2;
      },
      ...opts,
    });
    assert.ok(blocked === 0 || blocked === 3);
    return blocked;
  };
  const f1 = (opts = {}) => dkey({ key: 'F1', code: 'F1', ctrlKey: false, shiftKey: false, ...opts });
  if (how === 'f1' || how === 'f1mixed') {
    for (const no of [
      { isTrusted: false },
      { shiftKey: true },
      { ctrlKey: true },
      { altKey: true },
      { metaKey: true },
      { isComposing: true },
      { keyCode: 229 },
      { key: 'F2', code: 'F2' },
    ])
      assert.equal(f1(no), 0);
    assert.equal(f1({ repeat: true }), 3);
    assert.equal(started, 0);
    const box2 = doc.createElement('input');
    doc.body.appendChild(box2);
    box2.focus();
    assert.equal(f1({ target: box2 }), 0);
    box2.remove();
    el.focus();
    if (editor === 'rich') win.getSelection().collapse(el.firstChild.firstChild, 2);
    else el.setSelectionRange(2, 2);
    el.setAttribute('data-codex-shortcut-capture', '');
    assert.equal(f1(), 0);
    el.removeAttribute('data-codex-shortcut-capture');
    const over = doc.createElement('section');
    over.setAttribute('aria-modal', 'true');
    doc.body.appendChild(over);
    assert.equal(f1(), 0);
    over.remove();
    assert.equal(started, 0);
  }
  const startKey = how === 'key' || how === 'keyclick' || how === 'keyenter';
  if (startKey) {
    assert.equal(dkey({ code: 'KeyM', key: 'm', shiftKey: false, altKey: true }), 0);
    for (const no of [
      { isTrusted: false },
      { shiftKey: false },
      { ctrlKey: false },
      { altKey: true },
      { metaKey: true },
      { isComposing: true },
      { keyCode: 229 },
      { code: 'KeyV', key: 'V' },
    ])
      assert.equal(dkey(no), 0);
    assert.equal(dkey({ repeat: true }), 3);
    assert.equal(started, 0);
    assert.equal(dkey({ defaultPrevented: true }), 0);
    assert.equal(started, 0);
    mic.setAttribute('data-dictation-button', 'dictating');
    assert.equal(dkey(), 3);
    assert.equal(started, 0);
    mic.setAttribute('data-dictation-button', 'idle');

    const f = doc.createElement('input');
    doc.body.appendChild(f);
    f.focus();
    assert.equal(dkey({ target: f }), 0);
    assert.equal(started, 0);
    f.remove();
    el.focus();
    if (editor === 'rich') win.getSelection().collapse(el.firstChild.firstChild, 2);
    else el.setSelectionRange(2, 2);
    el.setAttribute('data-codex-shortcut-capture', '');
    assert.equal(dkey(), 0);
    el.removeAttribute('data-codex-shortcut-capture');
    const dialog = doc.createElement('section');
    dialog.setAttribute('aria-modal', 'true');
    doc.body.appendChild(dialog);
    assert.equal(dkey(), 0);
    dialog.remove();
    assert.equal(dkey(), 3);
    assert.equal(dkey({ repeat: true }), 3);
  } else if (how === 'f1' || how === 'f1mixed') {
    assert.equal(f1(), 3);
    assert.equal(f1({ repeat: true }), 3);
  } else click();
  await pause(8);

  const phase = () => mic.getAttribute('data-rgby-voice-mic-state');
  assert.equal(started, 1);
  assert.ok(audio);
  assert.equal(phase(), 'starting');
  assert.ok(mic.querySelector('svg animateTransform'));
  const start = Date.now();
  for (let i = 0; i < pcm.length; i += 4096) {
    const frame = Buffer.alloc(4096);
    pcm.copy(frame, 0, i, i + 4096);
    const a = Float32Array.from(new Int16Array(frame.buffer, frame.byteOffset, 2048), v => v / 32768);
    assert.ok(audio.onaudioprocess, 'audio ended: ' + state());
    if (i > 0) a.fill(0.15);
    audio.onaudioprocess({
      inputBuffer: {
        getChannelData() {
          return a;
        },
      },
    });
    assert.equal(phase(), 'recording');
    const bars = mic.querySelectorAll('svg[data-rgby-voice-level] line');
    assert.equal(bars.length, 5);
    assert.equal(Number(bars[2].getAttribute('y2')) > 15, i > 0);
    if (mode === 'test') await pause(1);
    else await pause(Math.max(0, start + (i + 4096) / 32 - Date.now()));
    assert.equal(box(), null);
    previewed = true;
  }
  assert.equal(get(), '原稿');
  assert.ok(previewed, 'no preview: ' + state());
  assert.equal(el.getAttribute('data-rgby-voice-interim'), 'live');
  const layer = doc.querySelector('[data-rgby-voice-voice-inline]');
  assert.equal(layer.querySelector('span').textContent, '临时，不应写入');
  assert.ok(layer.textContent.includes('原') && layer.textContent.includes('稿'));
  assert.equal(layer.querySelector('span').style.getPropertyValue('-webkit-text-fill-color'), 'currentcolor');
  assert.equal(layer.querySelector('span').style.color, c ? 'rgb(184, 184, 184)' : 'rgb(200, 200, 200)');
  if (editor === 'plain') assert.ok(el.hasAttribute('data-rgby-voice-growing'));
  if (action === 'cancel') esc();
  else if (action === 'navigate') {
    el.remove();
    await pause(300);
  } else {
    if (action === 'blur') doc.hasFocus = () => false;
    if (action === 'refused') doc.execCommand = () => false;
    if (action === 'focusMoved') doc.querySelector('#send').focus();
    if (action === 'editing') {
      el.append(doc.createTextNode('临时输入'));
      el.dispatchEvent(new win.InputEvent('input', { bubbles: true }));
    }
    assert.equal(enter(doc.querySelector('#send')), false);
    for (const mod of ['shiftKey', 'isComposing', 'ctrlKey', 'altKey', 'metaKey'])
      assert.equal(enter(el, { [mod]: true }), false);
    if (how === 'f1') {
      assert.equal(f1(), 3);
      assert.equal(f1({ repeat: true }), 3);
      assert.equal(f1(), 3);
      assert.equal(started, 1);
    } else if (how === 'f1mixed') {
      assert.equal(dkey(), 3);
      assert.equal(started, 1);
    } else if (how === 'key' || how === 'clickkey') {
      assert.equal(dkey(), 3);
      assert.equal(dkey({ repeat: true }), 3);
      assert.equal(dkey(), 3);
      assert.equal(started, 1);
    } else if (how === 'keyclick' || action === 'editing' || action === 'error') click();
    else {
      assert.equal(enter(action === 'first' ? mic : action === 'middle' ? doc.body : el), true);
      assert.equal(enter(el), true);
    }
    assert.equal(phase(), 'finishing');
    assert.equal(mic.querySelector('animateTransform').getAttribute('to'), '-360 10 10');
    const limit = Date.now() + (mode === 'test' ? 480 : 40000);
    while (win[Symbol.for('rgby.services.dictation.v1')].active() && Date.now() < limit) await pause(30);
  }
  assert.equal(stopped, 1);
  assert.equal(submitted, 0);
  assert.equal(enter(el), false);
  assert.ok(!el.hasAttribute('data-rgby-voice-interim'));
  assert.equal(doc.head.querySelectorAll('style').length, 2);
  assert.equal(box(), null);
  assert.ok(!doc.querySelector('[data-rgby-voice-voice-inline]'));
  assert.equal(phase(), action === 'error' ? 'error' : null);
  assert.ok(doc.head.querySelector('style').textContent.includes(c ? 'var(--k-ink' : '#FFFFFF'));
  if (action !== 'error') assert.equal(mic.getAttribute('aria-label'), c ? null : 'Start dictation');
  if (['success', 'middle', 'first'].includes(action)) {
    assert.equal(state(), '');
    assert.equal(writes, 1);
    assert.equal(
      get(),
      action === 'middle' ? '原测试修订稿。稿' : action === 'first' ? '测试修订稿。原稿' : '原稿测试修订稿。'
    );
  } else if (action === 'editing') {
    assert.ok(get().includes('临时输入'));
    assert.ok(get().includes('测试修订稿。'));
  } else if (['blur', 'refused', 'focusMoved'].includes(action)) {
    assert.equal(get(), '原稿测试修订稿。');
    if (action === 'focusMoved') assert.equal(doc.activeElement, doc.querySelector('#send'));
  } else if (action === 'error' && c) {
    assert.equal(writes, 1);
    assert.equal(get(), '原稿临时，不应写入');
  } else {
    assert.equal(writes, 0);
    assert.equal(get(), '原稿');
  }

  win[Symbol.for('rgby.services.dictation.v1')]?.dispose();
  dom.window.close();
  console.log(id, editor, action, how, 'ok');
}
{
  for (const ed of ['rich', 'plain']) {
    for (const how of ['f1', 'f1mixed']) await one('codex', ed, 'success', how);
    for (const how of ['key', 'keyclick', 'clickkey', 'keyenter']) await one('codex', ed, 'success', how);
    await one('codex', ed, 'cancel', 'key');
  }
  for (const name of ['claude', 'codex']) {
    for (const action of [
      'success',
      'middle',
      'first',
      'cancel',
      'editing',
      'navigate',
      'error',
      'refused',
      'blur',
      'focusMoved',
    ])
      await one(name, 'rich', action);
    for (const a of ['success', 'cancel', 'error', 'refused', 'blur', 'navigate']) await one(name, 'plain', a);
  }
}
