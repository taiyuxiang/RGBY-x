// No audio device, network, existing draft or app. Exercise the installed event hooks on a local composer.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';
const { JSDOM } = createRequire(import.meta.url)('jsdom');
const install = Function(
  'return (' + readFileSync(new URL('../services/dictation.js', import.meta.url), 'utf8') + ')'
)();
const startText = '前文后文',
  part = '这是用来模拟一段较长听写内容的测试样本。'.repeat(24),
  tail = '还有另一条联系。',
  complete = part + tail;
const html =
  '<form data-codex-composer-root><div data-composer-body><div data-composer-rows><div><div class="ProseMirror" contenteditable="true" tabindex="0"><p>' +
  startText +
  '</p></div></div><div data-composer-leading-controls></div><div data-composer-trailing-controls><button type="button" data-dictation-button="idle">Mic</button><button type="submit">Send</button></div></div></div></form>';
async function scenario(name) {
  const { window: w } = new JSDOM(
    '<!doctype html><body><main>' + html + '</main><aside>' + html + '</aside></body>',
    { url: 'https://unit.invalid/c/abc', pretendToBeVisual: true }
  );
  const doc = w.document,
    root = doc.querySelector('main'),
    other = doc.querySelector('aside .ProseMirror'),
    q = s => root.querySelector(s);
  const el = q('.ProseMirror'),
    mic = q('button'),
    initial = el.textContent,
    ev = {},
    ops = [],
    track = {
      stop() {
        stops++;
      },
    };
  let audio,
    stops = 0,
    submits = 0,
    writes = 0,
    hold,
    count = 0,
    starts = 0;
  for (const f of doc.forms)
    f.onsubmit = () => {
      submits++;
      return false;
    };
  Object.assign(globalThis, {
    window: w,
    document: doc,
    location: w.location,
    innerWidth: 1500,
    innerHeight: 880,
    InputEvent: w.InputEvent,
    getSelection: w.getSelection.bind(w),
  });
  Object.defineProperty(globalThis, 'navigator', { value: w.navigator, configurable: true });
  const listen = w.addEventListener.bind(w);
  w.addEventListener = (k, f, ...args) => {
    listen(k, f, ...args);
    ev[k] = f;
  };
  Object.defineProperties(w.HTMLElement.prototype, {
    clientWidth: {
      get() {
        return 540;
      },
    },
    clientHeight: {
      get() {
        return 28;
      },
    },
    scrollHeight: {
      get() {
        return 120;
      },
    },
    offsetHeight: {
      get() {
        return 28;
      },
    },
  });
  w.HTMLElement.prototype.getClientRects = () => [{}];
  w.HTMLElement.prototype.getBoundingClientRect = () => ({ width: 540, height: 28, top: 30, left: 30 });
  w.HTMLCanvasElement.prototype.getContext = () => null;
  doc.hasFocus = () => true;
  el.focus();
  w.getSelection().collapse(el.firstChild.firstChild, 2);
  doc.execCommand = (op, _, text) => {
    assert.equal(op, 'insertText');
    const f = doc.activeElement;
    writes++;
    w.getSelection().getRangeAt(0).insertNode(doc.createTextNode(text));
    f.dispatchEvent(new w.InputEvent('input', { bubbles: true }));
    return true;
  };
  Object.defineProperty(w.navigator, 'mediaDevices', {
    value: {
      getUserMedia: async () => {
        starts++;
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
      return (audio = { connect() {}, disconnect() {} });
    }
  };
  const key = Symbol.for('rgby.services.dictation.v1');
  const res = (phase, text = '', reason = '') => ({ phase, text, reason, provider: 'google' });
  const backend = async p => {
    ops.push(p.op);
    if (p.op === 'cancel') return res('cancelled');
    if (p.op === 'start') return res('starting');
    if (p.op === 'stream') {
      count++;
      if (count === 1) return res('recording', part);
      if (name === 'early') return res('error', complete, 'interrupted');
      if (name === 'failure') return res('error', '', 'network');
      if (name === 'link') throw Error('bridge timeout');
      if (name === 'cancelled') return res('cancelled');
      if (name === 'earlyFinal') return res('final', complete);
      if (name === 'backlog' || name === 'late' || name === 'cancel' || name === 'ime')
        return new Promise(ok => {
          hold = ok;
        });
      if (name === 'reset') return res('recording', '末尾');
      return res('recording', complete);
    }
    if (name === 'earlyFinal') return res('error');
    if (name === 'emptyFinal') return res('final', '  ');
    if (name === 'emptyError') return res('error', '', 'empty');
    if (name === 'deadline') return res('finishing');
    if (name === 'reset') return res('final', '末尾');
    if (name === 'finalReset') return res('final', '末尾');
    return res('final', complete);
  };
  let msSinceStart = 0,
    clock = new Map(),
    id = 0;
  const tick = ms => {
    msSinceStart = ms;
    for (const [i, v] of clock)
      if (v.when <= ms) {
        clock.delete(i);
        v.f();
      }
  };
  const realTimer = globalThis.setTimeout,
    realClear = globalThis.clearTimeout;
  globalThis.clearTimeout = h => (clock.has(h) ? clock.delete(h) : realClear(h));
  globalThis.setTimeout = (f, ms, ...rest) => {
    if (ms >= 60000) {
      const h = { id: ++id };
      clock.set(h, { f, when: msSinceStart + ms });
      return h;
    }
    const t = realTimer(f, ms, ...rest);
    if (ms >= 6000) t.unref();
    return t;
  };
  try {
    install(backend, 'codex');
    const voice = w[key];
    const click = target =>
      ev.click({
        type: 'click',
        isTrusted: true,
        button: 0,
        target,
        preventDefault() {},
        stopImmediatePropagation() {},
      });
    const press = (key = 'D') =>
      ev.keydown({
        isTrusted: true,
        key,
        target: el,
        code: key === 'D' ? 'KeyD' : key,
        ctrlKey: key === 'D',
        shiftKey: key === 'D',
        preventDefault() {},
        stopImmediatePropagation() {},
      });
    const frame = () =>
      audio.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(2048).fill(0.13) } });
    click(mic);
    await wait(5);
    frame();
    await wait(4);
    assert.equal(q('[data-rgby-voice-voice-inline] span').textContent, part);
    assert.equal(el.textContent, initial);
    if (name === 'hide') click(q('[data-rgby-voice-speech-action=wave]'));
    if (name === 'ime') ev.compositionstart({ type: 'compositionstart', target: el });
    if (name === 'detach') {
      el.replaceWith(el.cloneNode(true));
      await wait(300);
    } else if (name === 'navigate') {
      w.history.replaceState({}, '', '/c/other');
      frame();
      await wait(5);
    } else {
      frame();
      await wait(5);
      if (name === 'backlog') {
        for (let j = 0; j < 110 && audio.onaudioprocess; j++) frame();
        hold(res('recording', 'stale'));
      }
      if (name === 'cancel') {
        press('Escape');
        hold(res('recording', 'stale'));
      }
      if (name === 'late') {
        hold(res('error', complete, 'network'));
        await wait(5);
      }
      if (name === 'ime') {
        hold(res('error', complete, 'network'));
        await wait(6);
        assert.equal(writes, 0);
        ev.compositionend({ target: el, type: 'compositionend' });
        await wait(165);
      }
      if (['emptyFinal', 'emptyError', 'deadline', 'normal', 'reset', 'finalReset', 'hide'].includes(name))
        press();
      if (name === 'watch') {
        tick(839999);
        assert.ok(voice.active());
        assert.equal(stops, 0);
        tick(840000);
        await wait(5);
        assert.ok(voice.active());
        assert.equal(stops, 0);
        assert.equal(writes, 0);
        frame();
        await wait(5);
        tick(3599999);
        assert.ok(voice.active());
        assert.equal(stops, 0);
        assert.equal(writes, 0);
        frame();
        await wait(5);
        tick(3600000);
        await wait(5);
        assert.equal(stops, 1);
        assert.equal(q('[data-rgby-voice-dictation-status]').textContent, '已到 1 小时，文字已保留');
        assert.equal(ops.filter(x => x === 'stop').length, 1);
        tick(7200000);
        console.log('Active at 14:00 and 59:59.999, stopped once at 60:00');
      }
      if (name === 'normal') {
        tick(3600000);
        assert.equal(ops.filter(x => x === 'stop').length, 1);
      }
      if (name === 'cancel') {
        tick(3600000);
        assert.equal(ops.filter(x => x === 'stop').length, 0);
      }
    }
    await wait(10);
    const len = el.textContent.length - initial.length;
    console.log(
      name,
      'preview=' + part.length,
      'written=' + len,
      'active=' + voice.active(),
      'sends=' + submits,
      'commits=' + writes
    );
    assert.equal(submits, 0);
    assert.equal(other.textContent, initial);
    assert.equal(starts, 1);
    assert.equal(stops, 1);
    assert.equal(voice.active(), false);
    if (['navigate', 'detach', 'cancel'].includes(name)) {
      assert.equal(writes, 0);
      assert.equal(el.textContent, initial);
      if (name === 'detach') {
        const next = q('.ProseMirror');
        next.focus();
        w.getSelection().collapse(next.firstChild.firstChild, 2);
        const b = q('[data-rgby-voice-recover]');
        assert.ok(b);
        click(b);
        await wait(5);
        assert.equal(next.textContent, '前文' + part + '后文');
        assert.equal(writes, 1);
        assert.equal(q('[data-rgby-voice-recover]'), null);
        assert.equal(submits, 0);
      }
    } else {
      const exp = ['failure', 'link', 'cancelled', 'backlog', 'reset'].includes(name) ? part : complete;
      assert.equal(writes, 1);
      assert.equal(el.textContent, '前文' + exp + '后文');
    }
    assert.equal(q('[data-rgby-voice-voice-inline]'), null);
    assert.equal(q('[data-rgby-voice-speech-row]'), null);
    assert.equal(w.localStorage.length, 0);
    assert.equal(w.sessionStorage.length, 0);
  } finally {
    w[key]?.dispose();
    globalThis.setTimeout = realTimer;
    globalThis.clearTimeout = realClear;
    w.close();
  }
}
for (const n of [
  'watch',
  'normal',
  'failure',
  'emptyFinal',
  'cancel',
  'detach',
  'link',
  'navigate',
  'cancelled',
  'backlog',
  'late',
  'ime',
  'emptyError',
  'reset',
  'finalReset',
  'hide',
])
  await scenario(n);
