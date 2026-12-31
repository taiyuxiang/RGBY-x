'use strict';
// The real extracted snippets, synthetic pages and deterministic replies. No external requests or device access.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { Script } = require('node:vm');
const { JSDOM } = require('jsdom');
const { setTimeout: delay } = require('node:timers/promises');
const html = {
  Codex:
    '<main><div data-codex-composer-root><button data-composer-navigation-target="permissions"><svg></svg><span class="truncate">Full access</span></button></div></main>',
  Claude:
    '<main data-cds-part="composer-card"><button data-testid="composer-mode-chip"><span>Bypass permissions</span><svg></svg></button>' +
    '<button data-testid="chat-input-send"></button><section data-epitaxy-transcript-region></section></main>',
};
const url = { Codex: 'app://-/index.html', Claude: 'https://claude.ai/chat/demo' };
const source = (name, variant) =>
  readFileSync(join(process.argv[2], name, 'RGBY-' + name + '-' + variant + '.js'), 'utf8');
const windows = new Set();
function fixture(name, extra = '', page = url[name]) {
  const dom = new JSDOM('<!doctype html><body>' + html[name] + extra + '</body>', {
    url: page,
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  const w = dom.window,
    d = w.document;
  windows.add(w);
  d.adoptedStyleSheets = [];
  w.CSSStyleSheet = class {
    replaceSync(code) {
      this.cssRules = [code];
    }
  };
  w.HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
  w.HTMLElement.prototype.getClientRects = function () {
    return this.closest('[hidden]') ? [] : [{}];
  };
  w.HTMLElement.prototype.getBoundingClientRect = () => ({
    width: 100,
    height: 50,
    top: 50,
    bottom: 100,
    left: 50,
    right: 150,
  });
  w.HTMLElement.prototype.checkVisibility = function () {
    return !this.closest('[hidden]');
  };
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', {
    get() {
      return this.textContent;
    },
  });
  const q = s => d.querySelector(s);
  const run = s => new Script(s).runInContext(dom.getInternalVMContext());
  return { d, w, q, run };
}

async function appearance() {
  const { d, w, q, run } = fixture(
    'Claude',
    '<aside data-recents-list><div data-row-key="chat:outer"><div data-row-key="chat:one"><button data-row-main-button>One</button></div></div>' +
      '<button data-row-key="chat:nav" data-row-nav>Skip</button><div data-row-key="chat:header">Skip</div></aside>' +
      '<div data-testid="composer-context-meter"><span style="width:55%"></span></div>' +
      '<button class="rounded-full" id="round" style="border-radius:50%"></button>'
  );
  const control = q('#round');
  let width = 30;
  Object.defineProperties(control, { offsetWidth: { get: () => width }, offsetHeight: { get: () => 30 } });
  const native = w.getComputedStyle.bind(w);
  w.getComputedStyle = (node, pseudo) =>
    node === control && !pseudo
      ? Object.fromEntries(
          ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map(key => [
            'border' + key + 'Radius',
            node.className === 'rounded-full' ? '50%' : '6px',
          ])
        )
      : native(node, pseudo);
  let paint,
    disconnected = false;
  w.ResizeObserver = class {
    constructor(update) {
      paint = update;
    }
    observe() {}
    unobserve() {}
    disconnect() {
      disconnected = true;
    }
  };
  const script = source('Claude', 'Personal');
  assert.match(run(script), /applied/);
  assert.equal(d.querySelectorAll('[data-rgby-tone]').length, 1);
  assert.equal(q('[data-rgby-tone]').dataset.rowKey, 'chat:one');
  paint([{ target: control, contentRect: { width, height: 30 } }]);
  assert.equal(control.dataset.rgbyShape, 'disc');
  for (const [size, cl, expected] of [
    [120, 'rounded-full', undefined],
    [30, 'rounded-full', 'disc'],
    [30, 'soft', undefined],
    [30, 'rounded-full', 'disc'],
  ]) {
    width = size;
    control.style.width = width + 'px';
    control.className = cl;
    await delay(0);
    assert.equal(control.dataset.rgbyShape, expected);
  }
  const mode = q('[data-testid="composer-mode-chip"] span');
  assert.ok(mode.hasAttribute('data-rgby-quiet-label'));
  mode.firstChild.data = 'Plan';
  await delay(0);
  assert.ok(!mode.hasAttribute('data-rgby-quiet-label'));
  const bar = q('[data-testid="composer-context-meter"] span');
  const ring = () => q('svg[data-rgby-usage] circle:last-child');
  for (const [size, color] of [
    ['0%', 'none'],
    ['43%', 'accent'],
    ['75%', 'warning'],
    ['90%', 'danger'],
    ['100%', 'danger'],
    ['120%', null],
    ['12px', null],
    ['', null],
  ]) {
    bar.style.width = size;
    await delay(1);
    if (!color) assert.equal(ring(), null);
    else {
      assert.ok(ring().getAttribute('stroke').includes(color));
      const pct =
        100 *
        (1 -
          Number(ring().getAttribute('stroke-dashoffset')) / Number(ring().getAttribute('stroke-dasharray')));
      assert.ok(Math.abs(pct - parseFloat(size)) < 0.001);
    }
  }
  bar.style.width = '65%';
  await delay(0);
  assert.ok(ring());
  bar.textContent = '65%';
  await delay(0);
  assert.equal(ring(), null);
  bar.textContent = '';
  await delay(0);
  assert.ok(ring());
  bar.remove();
  await delay(0);
  assert.equal(ring(), null);
  assert.match(run(script), /removed/);
  assert.ok(disconnected);
  assert.equal(q('[data-rgby-circles],[data-rgby-tone],[data-rgby-usage],[data-rgby-shape]'), null);
  w.close();
  const x = fixture(
    'Codex',
    '<div data-user-message-bubble><span skill-mention-name="formal-research"></span>' +
      '<b data-prompt-link-label="$formal-research" data-prompt-link-href="/skills/formal-research/SKILL.md"></b>' +
      '<i skill-mention-name="different"></i></div><div skill-mention-name="formal-research"></div>'
  );
  const code = source('Codex', 'Personal');
  assert.match(x.run(code), /applied/);
  assert.equal(x.d.querySelectorAll('[data-rgby-muted-chip]').length, 2);
  const permission = x.q('[data-rgby-quiet-label]');
  assert.ok(permission);
  assert.equal(permission.closest('button').disabled, false);
  permission.textContent = 'On request';
  await delay(0);
  assert.equal(x.q('[data-rgby-quiet-label]'), null);
  x.run(code);
  assert.equal(x.q('[data-rgby-muted-chip]'), null);
  const main = x.q('main');
  main.insertAdjacentHTML('beforeend', '<div class="thread-scroll-container"></div>');
  const pane = x.q('.thread-scroll-container');
  let held = 0;
  pane['__reactFiber$fixture'] = {
    memoizedProps: {
      value: {
        getScrollElement: () => pane,
        shouldFollowContentGrowth: () => true,
        holdViewport() {
          held++;
        },
      },
    },
  };
  x.run(code.replace('holdReading: false', 'holdReading: true'));
  assert.equal(held, 1);
  x.w.dispatchEvent(new x.w.Event('blur'));
  assert.equal(held, 2);
  x.run(code);
  x.w.dispatchEvent(new x.w.Event('blur'));
  assert.equal(held, 2);
  x.w.close();
  console.log(
    'Personal presets: circles, dynamic resizing, context meter, labels, navigation, reading and cleanup OK'
  );
}

function turn(key, text, more = '') {
  return (
    '<article data-perf-row data-perf-row-from-tail="0"><div data-testid="assistant-message" data-turn-key="' +
    key +
    '">' +
    '<div data-cds="TurnStatus" data-item-key="' +
    key +
    ':grp:th1" data-open><div data-cds-row>' +
    '<button data-cds-row-toggle aria-expanded="true"></button></div><div data-cds-row-panel data-open>' +
    '<div class="prose"><p>' +
    text +
    '</p>' +
    more +
    '</div></div></div></div></article>'
  );
}

async function services(name) {
  const script = source(name, 'Services'),
    client = name.toLowerCase();
  for (const page of [
    'https://example.org/',
    name === 'Claude' ? 'https://claude.ai/login' : 'app://-/billing',
  ]) {
    const it = fixture(name, '', page);
    assert.match(it.run(script), /select/);
    assert.equal(it.q('[data-rgby-services-panel]'), null);
    it.w.close();
  }
  const { w, d, q, run } = fixture(name);
  Object.assign(w, { TextDecoderStream, AbortController, AbortSignal });
  let root,
    opened = 0;
  const events = {},
    real = d.addEventListener.bind(d);
  d.addEventListener = (k, fn, ...opts) => {
    events[k] = fn;
    real(k, fn, ...opts);
  };
  const attach = w.Element.prototype.attachShadow;
  w.Element.prototype.attachShadow = function (o) {
    assert.equal(o.mode, 'closed');
    return (root = attach.call(this, o));
  };
  w.AudioContext = class {};
  Object.defineProperty(w.navigator, 'mediaDevices', {
    value: {
      getUserMedia() {
        opened++;
        throw Error('no real devices');
      },
    },
  });
  const region = q('[data-epitaxy-transcript-region]');
  if (region) region.innerHTML = turn('prior', 'An old paragraph not for translation.');
  const calls = [],
    session = 'z'.repeat(43),
    pairCode = 's'.repeat(32);
  w.fetch = async (address, request) => {
    const kind = address.split('/').pop(),
      payload = JSON.parse(request.body);
    calls.push({ kind, payload });
    assert.equal(address, 'http://127.0.0.1:50000/' + kind);
    assert.equal(request.credentials, 'omit');
    assert.equal(request.redirect, 'error');
    assert.equal(request.headers['X-RGBY-Session'], kind === 'pair' ? pairCode : session);
    if (kind === 'pair') {
      assert.deepEqual(payload, { client });
      return Response.json({ session, client, voice: true, deepseek: name === 'Claude', offline: false });
    }
    if (kind === 'translate') return new Response('{"part":"读"}\n{"part":"取"}\n{"done":true}\n');
    if (kind === 'disconnect') return Response.json({ closed: true });
    throw Error('unexpected request');
  };
  assert.match(run(script), /No cloud/);
  assert.equal(calls.length, 0);
  const panel = s => root.querySelector(s);
  const input = panel('input'),
    next = panel('button.primary');
  const activate = () => next.onclick({ isTrusted: true });
  await next.onclick({ isTrusted: false });
  assert.equal(calls.length, 0);
  input.value = 'not a code';
  await activate();
  assert.equal(calls.length, 0);
  input.value = '50000:' + pairCode;
  await activate();
  assert.equal(input.value, '');
  assert.equal(calls.length, 1);
  const choices = root.querySelectorAll('section input');
  assert.equal(choices[0].checked, false);
  await activate();
  assert.equal(opened, 0);
  assert.ok(panel('dialog').open);
  choices[0].checked = true;
  if (name === 'Claude') choices[2].checked = true;
  await activate();
  assert.ok(!panel('dialog').open);
  assert.equal(opened, 0);
  assert.ok(w[Symbol.for('rgby.services.dictation.v1')]);
  if (region) {
    const button = q('[data-testid="chat-input-send"]');
    events.click({ target: button, isTrusted: false });
    region.insertAdjacentHTML('beforeend', turn('stale', 'Not requested.'));
    await delay(170);
    assert.equal(calls.length, 1);
    events.click({ target: button, isTrusted: true });
    region.insertAdjacentHTML(
      'beforeend',
      '<div data-perf-row data-perf-row-from-tail="1"><div data-testid="user-message" data-turn-key="fresh"></div></div>' +
        turn(
          'answer',
          'Reading <code>skip this</code>the file<a href="https://example.org/">external</a><span hidden>hidden</span>.',
          '<p hidden>Hidden text is never sent.</p><blockquote><p>Quoted content outside scope</p></blockquote>'
        )
    );
    await delay(740);
    assert.deepEqual(
      calls.map(c => c.kind),
      ['pair', 'translate']
    );
    assert.deepEqual(calls[1].payload, { text: 'Reading  […] the file […] .' });
    assert.equal(q('[data-rgby-zh]').textContent, '读取');
    q('[data-turn-key="answer"] [data-cds="TurnStatus"]').setAttribute('data-tool-anchor', '');
    await delay(180);
    assert.equal(q('[data-rgby-zh]'), null);
    w.dispatchEvent(new w.Event('popstate'));
    region.insertAdjacentHTML('beforeend', turn('no-request', 'This is another chat.'));
    await delay(200);
    assert.equal(calls.length, 2);
  }
  assert.equal(opened, 0);
  panel('.status').onclick({ isTrusted: true });
  assert.equal(calls.at(-1).kind, 'disconnect');
  assert.equal(q('[data-rgby-services-panel]'), null);
  assert.equal(w[Symbol.for('rgby.services.dictation.v1')], undefined);
  assert.equal(w[Symbol.for('rgby.visible.zh')], undefined);
  w.close();
  console.log(name, 'services: origin, pairing, opt-in, no implicit capture, content scope and teardown OK');
}

(async () => {
  await appearance();
  for (const name of ['Codex', 'Claude']) await services(name);
})()
  .catch(e => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    for (const w of windows) w.close();
  });
