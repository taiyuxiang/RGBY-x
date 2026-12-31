'use strict';
// Offline DOM fixtures only. No running browser, personal data or network requests.
const assert = require('node:assert/strict');
const { readFileSync: read } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const { JSDOM } = require('jsdom');
const cssom = require('rrweb-cssom');
const wait = (ms = 55) => new Promise(ok => setTimeout(ok, ms));
const root = process.argv[2];
const variants = ['Codex', 'Claude'];
const documents = new Set();
const bus = new Set(),
  packets = [];
class Channel {
  constructor(name) {
    this.name = name;
    bus.add(this);
  }
  postMessage(data) {
    packets.push(JSON.stringify(data));
    for (const peer of bus)
      if (peer !== this && peer.name === this.name) {
        queueMicrotask(() => {
          if (bus.has(peer)) peer.onmessage?.({ data });
        });
      }
  }
  close() {
    bus.delete(this);
  }
}
function check(app, opts = {}) {
  const codex = app === 'Codex';
  const file = n => read(path.join(root, app, n), 'utf8');
  let source = file('RGBY-' + app + '.js');
  assert.doesNotMatch(
    source,
    /\b(?:fetch|eval|XMLHttpRequest|WebSocket|localStorage|sessionStorage|sendBeacon|require)\s*[.(]|document\.cookie|clipboard|\.click\(|file:\/\/|https?:\/\/localhost/i
  );
  assert.doesNotMatch(source, /__(?:THEME_CSS|COMPONENTS|APP|NAME|VERSION|OPTIONS|SETUP)__/);
  if (!codex) assert.doesNotMatch(source, /__reactProps|data-inline-rename|rgby-meter/);
  for (const [option, value] of Object.entries(opts)) {
    const pattern = new RegExp('(\\b' + option + ': )(false|true|\\x27\\x27),');
    assert.match(source, pattern);
    source = source.replace(pattern, '$1' + JSON.stringify(value) + ',');
  }
  const code = new vm.Script(source);
  const host = codex ? 'app://-/index.html' : 'https://claude.ai/';
  const item = id =>
    codex
      ? '<li role="listitem" data-app-action-sidebar-thread-row data-app-action-sidebar-thread-id="' +
        id +
        '"><span data-thread-title>Title</span></li>'
      : '<li data-row-key="chat:' + id + '"><button data-row-main-button>Title</button></li>';
  const recent =
    '<ul ' +
    (codex ? 'data-app-action-sidebar-section-heading="Recents"' : 'data-recents-list') +
    '>' +
    ['row-alpha', 'row-bravo', 'row-c', 'row-d'].map(item).join('') +
    '</ul>';
  const body =
    '<aside class="app-shell-left-panel">' +
    recent +
    '<ul data-pinned="true">' +
    item('fixed') +
    '</ul></aside>' +
    (codex
      ? '<main data-app-shell-main-surface><div data-composer-body><div contenteditable="true">Draft</div>' +
        '<button data-composer-navigation-target="permissions">Full access</button><button aria-label="Stop">Stop</button></div></main>'
      : '<form><div data-testid="chat-input" contenteditable="true">Draft</div></form>') +
    '<article data-transcript-row>Untouched reply</article>';
  function make(url = host, content = body) {
    const dom = new JSDOM('<!doctype html><body>' + content + '</body>', {
      url,
      runScripts: 'outside-only',
      pretendToBeVisual: true,
    });
    const w = dom.window,
      doc = w.document;
    documents.add(w);
    Object.defineProperty(w, 'crypto', { value: webcrypto });
    w.BroadcastChannel = Channel;
    w.TextEncoder = TextEncoder;
    const anchor = {};
    doc.adoptedStyleSheets = [anchor];
    w.CSSStyleSheet = class {
      replaceSync(text) {
        this.cssRules = cssom.parse(text).cssRules;
        this.raw = text;
      }
    };
    return { w, doc, anchor, run: () => code.runInContext(dom.getInternalVMContext()) };
  }
  return { codex, host, body, recent, item, make, file };
}
async function basics(app) {
  const { make, host, body, file, codex, recent } = check(app);
  for (const [url, html] of [
    ['https://example.org', body],
    [host, '<form>other</form>'],
  ]) {
    const t = make(url, html);
    assert.doesNotMatch(t.run(), /applied/);
    assert.equal(t.doc.adoptedStyleSheets.length, 1);
    t.w.close();
  }
  const { w, doc: d, run, anchor } = make();
  const markup = d.body.innerHTML;
  assert.match(run(), /applied/);
  assert.equal(d.adoptedStyleSheets.length, 2);
  const css = d.adoptedStyleSheets[1].raw;
  assert.equal(css.trim(), file('theme.css').trim());
  assert.ok(css.toLowerCase().includes(codex ? '#74aa9c' : '#d97757'));
  assert.match(css, /--k-band:linear-gradient/);
  assert.doesNotMatch(css, /text-header-upgrade|Start voice chat|Talk to Claude/);
  const list = d.querySelector('ul');
  const hues = () => [...list.children].map(el => el.dataset.rgbyTone);
  assert.deepEqual(hues(), ['red', 'yellow', 'green', 'blue']);
  if (!codex) assert.ok(d.querySelector('form[data-rgby-card]'));
  const first = list.firstChild;
  list.append(first);
  await wait();
  assert.deepEqual(hues(), ['yellow', 'green', 'blue', 'red']);
  list.prepend(first);
  await wait();
  const same = first.cloneNode(true);
  same.removeAttribute('data-rgby-tone');
  first.replaceWith(same);
  await wait();
  assert.equal(first.hasAttribute('data-rgby-tone'), false);
  assert.equal(d.querySelector('[contenteditable]').textContent, 'Draft');
  assert.equal(d.querySelector('article').textContent, 'Untouched reply');
  if (codex) {
    assert.equal(d.querySelector('[data-composer-navigation-target]').textContent, 'Full access');
    assert.ok(!w[Symbol.for('rgby.public.targets')]);
    assert.match(css, /aria-label="Steer" i/);
    assert.match(css, /aria-busy="true"/);
    assert.match(css, /translateY\(-\.12em\)/);
  }
  assert.match(run(), /removed/);
  assert.equal(d.adoptedStyleSheets.length, 1);
  assert.equal(d.adoptedStyleSheets[0], anchor);
  assert.equal(d.body.innerHTML, markup);
  assert.match(run(), /applied/);
  const old = d.querySelector('aside');
  old.replaceWith(old.cloneNode(false));
  d.querySelector('aside').innerHTML = recent;
  await wait();
  assert.equal(old.querySelectorAll('[data-rgby-tone]').length, 0);
  assert.equal(d.querySelectorAll('[data-rgby-tone]').length, 4);
  assert.match(run(), /removed/);
  assert.equal(d.querySelectorAll('[data-rgby-tone],[data-rgby-card]').length, 0);
  w.close();
  console.log(app, 'origins, CSS, drafts, reordering, remount, pinned rows and removal OK');
}
async function components() {
  const { make, body, host, file } = check('Codex', {
    compact: true,
    sidebarGuard: true,
    profileAlias: 'Local alias',
    mutedSkill: 'demo',
  });
  const more =
    '<div data-live-response-surface><div data-activity-text-slot><span class="cadencedShimmer-x">正在思考</span></div></div>' +
    '<div data-user-message-bubble><span skill-mention-name="demo"></span></div>';
  const { w, doc: d, run } = make(host, body + more);
  d.querySelector('aside').insertAdjacentHTML(
    'beforeend',
    '<button data-sidebar-cycle-item><span class="text-fade-truncate">Original</span></button>'
  );
  const wrap = d.createElement('span');
  wrap.innerHTML =
    '<span role="img" aria-label="25%"><svg><circle stroke-dasharray="100" stroke-dashoffset="75"></circle></svg></span>';
  const ring = wrap.firstChild;
  ring.getBoundingClientRect = () => ({ left: 7, right: 27, top: 60, bottom: 76, width: 20, height: 16 });
  d.querySelector('[data-composer-body]').append(wrap);
  const before = d.body.innerHTML;
  assert.match(run(), /applied/);
  assert.equal(d.adoptedStyleSheets[2].raw.trim(), file('compact.css').trim());
  const text = d.querySelector('.cadencedShimmer-x');
  assert.equal(text.textContent, '正在思考');
  assert.equal(text.querySelectorAll('[data-rgby-glyph]').length, 12);
  assert.equal(text.lastChild.getAttribute('aria-hidden'), 'true');
  text.firstChild.data = 'Ready';
  await wait();
  assert.equal(text.childElementCount, 0);
  text.firstChild.data = '正在思考';
  await wait();
  assert.ok(text.querySelector('[data-rgby-letters]'));
  assert.equal(d.querySelector('[data-rgby-profile]').dataset.rgbyProfile, 'Local alias');
  assert.ok(d.querySelector('[data-rgby-muted-chip]'));
  const over = () => ring.dispatchEvent(new w.Event('pointerover', { bubbles: true }));
  over();
  assert.ok(!wrap.hasAttribute('data-rgby-meter'));
  const data = { usedTokens: 2500, contextWindow: 10000 };
  wrap.__reactProps$fixture = { children: { props: { contextUsage: data } } };
  over();
  await wait(185);
  assert.equal(d.querySelector('#rgby-usage-tooltip')?.textContent, '2,500/10,000 tokens (25.00%)');
  ring.querySelector('circle').setAttribute('stroke-dashoffset', '30');
  await wait();
  assert.ok(!d.querySelector('#rgby-usage-tooltip'));
  ring.querySelector('circle').setAttribute('stroke-dashoffset', '75');
  const guard = w[Symbol.for('rgby.public.targets')];
  assert.ok(guard);
  const a = d.querySelector('li'),
    b = a.nextElementSibling;
  const mouse = (el, name, x) =>
    el.dispatchEvent(new w.MouseEvent(name, { bubbles: true, cancelable: true, button: 0, clientX: x }));
  mouse(a, 'pointerdown', 25);
  assert.equal(mouse(b, 'pointerup', 25), false);
  assert.equal(mouse(b, 'click', 25), false);
  mouse(b, 'pointerdown', 55);
  assert.equal(mouse(b, 'pointerup', 55), true);
  assert.equal(mouse(b, 'click', 55), true);
  assert.match(run(), /removed/);
  assert.ok(!w[Symbol.for('rgby.public.targets')]);
  assert.equal(d.body.innerHTML, before);
  w.close();
  const cl = check('Claude', { compact: true });
  const c = cl.make(
    cl.host,
    '<div data-cds-part="composer-card"><div data-message-box></div></div><button aria-label="Talk to Claude"></button>'
  );
  assert.match(c.run(), /applied/);
  assert.match(c.doc.adoptedStyleSheets[2].raw, /Talk to Claude/);
  assert.doesNotMatch(c.doc.adoptedStyleSheets[2].raw, /dictation-button/);
  assert.ok(!c.doc.querySelector('[data-rgby-card]'));
  c.run();
  c.w.close();
  console.log('Compact mode, glyphs, meter, alias, guard and restoration OK');
}
async function windows(app) {
  const { make } = check(app, { syncWindows: true });
  const one = make(),
    two = make();
  one.doc.querySelector('li').setAttribute('aria-current', 'page');
  two.doc.querySelectorAll('li')[1].setAttribute('aria-current', 'page');
  one.run();
  two.run();
  await wait(170);
  assert.ok(one.doc.querySelectorAll('li')[1].hasAttribute('data-rgby-peer'));
  assert.ok(two.doc.querySelector('li').hasAttribute('data-rgby-peer'));
  assert.ok(packets.every(s => !/row-alpha|row-bravo|Draft|Title/.test(s)));
  const a = one.doc.querySelector('ul'),
    b = two.doc.querySelector('ul');
  a.prepend(a.lastChild);
  await wait(120);
  b.prepend(b.lastChild);
  await wait(120);
  assert.equal(a.firstChild.dataset.rgbyTone, 'yellow');
  assert.equal(b.firstChild.dataset.rgbyTone, 'yellow');
  two.run();
  await wait(60);
  assert.ok(!one.doc.querySelector('[data-rgby-peer]'));
  one.run();
  assert.equal(bus.size, 0);
  one.w.close();
  two.w.close();
  console.log(app, 'two windows, same promotion, hashed keys, close OK');
}
(async () => {
  try {
    for (const app of variants) await basics(app);
    await components();
    for (const app of variants) await windows(app);
  } finally {
    for (const w of documents) {
      for (const key of ['codex', 'claude']) w[Symbol.for('rgby.public.' + key)]?.();
      w.close();
    }
  }
})().catch(e => {
  console.error(e.stack.slice(0, 1500));
  process.exitCode = 1;
});
