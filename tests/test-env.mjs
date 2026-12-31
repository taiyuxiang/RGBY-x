// Local event-level tests, no OS input, speech service or audio device.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';
const { JSDOM } = createRequire(import.meta.url)('jsdom');
const code = readFileSync(new URL('../services/dictation.js', import.meta.url), 'utf8');
const install = Function('return (' + code + ')')();
const entry = '<div><div class="ProseMirror" contenteditable="true" tabindex="0"><p>前后</p></div></div>';
const html =
  '<form data-codex-composer-root><div data-composer-body><div data-composer-rows>' +
  entry +
  '<div data-composer-leading-controls><button type="button" data-add>+</button></div><div data-composer-trailing-controls><button type="button" data-composer-navigation-target="reasoning">Model</button><button type="button" data-dictation-button="idle">Mic</button><button type="button" aria-label="停止" data-task><svg><path/></svg></button></div></div></div></form>';
const note =
  '<section data-selected-text-annotation-editor><div data-browser-comment-editor-surface><div data-browser-comment-editor-input-shell>' +
  entry +
  '</div><div data-browser-comment-create-actions><button data-browser-comment-submit>OK</button></div></div></section>';
const key = Symbol.for('rgby.services.dictation.v1');
export const part = '中间的实时稿',
  final = '中间的终稿。';
export async function lab(opts = {}) {
  const { window: w } = new JSDOM(
    '<!doctype html><body><button id="out">外面</button><main>' +
      html +
      '</main><aside>' +
      html +
      '</aside>' +
      note +
      '</body>',
    { url: 'https://unit.invalid/c/one', pretendToBeVisual: true }
  );
  const doc = w.document,
    container = doc.querySelector(opts.pane || 'main'),
    other = doc.querySelector((opts.pane === 'aside' ? 'main' : 'aside') + ' .ProseMirror'),
    q = s => container.querySelector(s);
  const el = q('.ProseMirror'),
    ev = {},
    ops = [],
    evlog = [],
    track = {
      stop() {
        rec.stops++;
      },
    };
  const rec = { stops: 0, starts: 0, writes: 0, submits: 0, closed: 0, focused: true, hidden: false };
  let audio, hold;
  for (const f of doc.forms)
    f.onsubmit = () => {
      rec.submits++;
      return false;
    };
  Object.assign(globalThis, {
    window: w,
    document: doc,
    location: w.location,
    innerWidth: 1460,
    innerHeight: 970,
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
  w.HTMLElement.prototype.getClientRects = function () {
    return this.closest('[hidden],[data-zero]') ? [] : [{}];
  };
  w.HTMLElement.prototype.getBoundingClientRect = function () {
    return this.matches('[data-rgby-voice-speech-action="stop"]')
      ? { width: 28, height: 28, top: 100, left: 500, right: 528, bottom: 128 }
      : { width: 540, height: 28, top: 30, left: 30, right: 570, bottom: 58 };
  };
  doc.hasFocus = () => rec.focused;
  Object.defineProperty(doc, 'hidden', { get: () => rec.hidden });
  el.focus();
  w.getSelection().collapse(el.firstChild.firstChild, 1);
  doc.execCommand = (op, _, text) => {
    assert.equal(op, 'insertText');
    const f = doc.activeElement;
    assert.equal(f, el, 'not original editor');
    rec.writes++;
    w.getSelection().getRangeAt(0).insertNode(doc.createTextNode(text));
    f.dispatchEvent(new w.InputEvent('input', { bubbles: true }));
    return true;
  };
  Object.defineProperty(w.navigator, 'mediaDevices', {
    value: {
      getUserMedia: async () => {
        rec.starts++;
        if (opts.slowStart) await opts.slowStart;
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
    async close() {
      rec.closed++;
    }
    createMediaStreamSource() {
      return {
        connect() {},
        disconnect() {
          if (opts.throwSource) throw Error('source detached');
        },
      };
    }
    createScriptProcessor() {
      return (audio = {
        connect() {},
        disconnect() {
          if (opts.throwProc) throw Error('proc detached');
        },
      });
    }
  };
  const backend = async p => {
    ops.push(p.op);
    if (p.op === 'cancel') return { phase: 'cancelled' };
    if (p.op === 'start') return { phase: 'starting' };
    if (p.op === 'stream') {
      if (opts.holdStream && ops.filter(op => op === 'stream').length > 1) return new Promise(r => (hold = r));
      return { phase: 'recording', provider: 'google', text: opts.empty ? '' : part };
    }
    if (p.op === 'stop' && opts.holdFinal) return new Promise(r => (hold = r));
    return { phase: 'final', provider: 'google', text: final };
  };
  if (opts.fallback || process.env.VOICE_TEST_FALLBACK === '1')
    for (const b of doc.querySelectorAll('[data-dictation-button]')) b.remove();
  install(
    opts.pipe
      ? async p => {
          ops.push(p.op);
          return opts.pipe.run(p);
        }
      : backend,
    'codex'
  );
  const voice = w[key],
    mic = q('[data-dictation-button],[data-rgby-mic]'),
    out = doc.querySelector('#out');
  const stop = () => q('[data-rgby-voice-speech-action=stop]'),
    rail = () => q('[data-rgby-voice-speech-row]');
  const event = (type, target, overrides = {}) => {
    let prevented = false,
      stopped = false;
    const e = {
      type,
      target,
      isTrusted: true,
      button: 0,
      buttons: type.endsWith('down') ? 1 : 0,
      pointerType: 'mouse',
      pointerId: 23,
      isPrimary: true,
      clientX: 514,
      clientY: 114,
      detail: 1,
      cancelable: true,
      preventDefault() {
        prevented = true;
      },
      stopImmediatePropagation() {
        stopped = true;
      },
      ...overrides,
    };
    ev[type]?.(e);
    evlog.push({ type, prevented, stopped });
    return prevented || stopped;
  };
  const click = (b, overrides) => event('click', b, overrides);
  const keyD = (target = doc.activeElement) =>
    event('keydown', target, { code: 'KeyD', key: 'D', ctrlKey: true, shiftKey: true });
  const frame = () =>
    audio?.onaudioprocess?.({ inputBuffer: { getChannelData: () => new Float32Array(2048).fill(0.12) } });
  const status = () => ({
    live: voice.active(),
    track: rec.stops,
    ops: ops.join('/'),
    rail: container.querySelectorAll('[data-rgby-voice-speech-row]').length,
    finishing: q('[data-rgby-voice-voice-phase]')?.textContent,
    blocked: stop()?.disabled,
    draft: el.textContent,
    recover: !!q('[data-rgby-voice-recover]'),
  });
  async function start() {
    assert.ok(mic);
    click(mic);
    await wait(4);
    if (!opts.slowStart) {
      frame();
      await wait(3);
      assert.ok(stop() && !stop().disabled, 'no usable stop');
    }
  }
  function away() {
    out.focus();
    event('blur', el, { relatedTarget: out });
    rec.focused = false;
    event('blur', w);
    rec.focused = true;
    event('focus', w);
  }
  function hidden(flag) {
    rec.hidden = flag;
    event('visibilitychange', doc);
  }
  function cleanup() {
    try {
      voice.dispose();
    } finally {
      w.close();
    }
  }
  return {
    w,
    voice,
    doc,
    container,
    other,
    el,
    q,
    ev,
    ops,
    evlog,
    rec,
    track,
    frame,
    event,
    click,
    keyD,
    stop,
    rail,
    start,
    away,
    hidden,
    out,
    status,
    cleanup,
    release: r => hold?.(r),
  };
}
