// Exercise the published snippets and host plugin offline with synthetic conversations.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Script } from 'node:vm';
import { JSDOM, VirtualConsole } from 'jsdom';

const root = process.argv[2];
const asset = (client, name) => readFileSync(join(root, client, name), 'utf8');
const settle = ms => new Promise(resolve => setTimeout(resolve, ms));

const dsh = await import(pathToFileURL(join(root, 'DSH', 'index.mjs')));
const handlers = [];
dsh.apply({on(name, fn) { assert.equal(name, 'webserver/index-inject'); handlers.push(fn); }});
assert.equal(handlers.length, 1);
for (let i = 0; i < 2; i++) {
  const table = [{kind: 'style', text: '/* built-in */'}];
  handlers[0](table);
  assert.equal(table.length, 2);
  assert.deepEqual(table[0], {kind:'style',text:'/* built-in */'});
  assert.equal(table[1].kind, 'style');
  assert.ok(table[1].text.endsWith(asset('DSH','theme.css')));
  const data = [...table[1].text.matchAll(/data:font\/woff2;base64,([A-Za-z0-9+/=]+)/g)];
  assert.equal(data.length, 6);
  const faces = JSON.parse(asset('DSH', 'fonts/faces.json'));
  for (const [idx, match] of data.entries()) {
    assert.ok(Buffer.from(match[1], 'base64').equals(readFileSync(join(root,'DSH','fonts',faces[idx].file))));
  }
  assert.match(table[1].text, /--dsw-alias-brand-primary:var\(--k-accent\)/);
  assert.match(table[1].text, /body\[data-ds-dark-theme\] \[data-composer-card\]::after/);
}
console.log('DSH: one style, no browser script or voice service, native styles preserved');

const html = {
  Codex: '<aside class="app-shell-left-panel"><section data-app-action-sidebar-section-heading="Recents">' +
    '<div id="row" data-app-action-sidebar-thread-row data-app-action-sidebar-thread-id="ex"></div></section></aside>' +
    '<div data-live-response-surface><div data-activity-text-slot><span class="cadencedShimmer-example">正在思考</span></div></div>' +
    '<div data-model-picker-view-toggle><span class="ViewToggleEffortLabel-x">高</span></div>' +
    '<div data-composer-body><textarea>Sentinel</textarea><span id="counter"><i role="img" aria-label="25%">' +
    '<svg><circle stroke-dasharray="100" stroke-dashoffset="75"></circle></svg></i></span></div>',
  Claude: '<aside data-app-frame-sidebar><div data-recents-list>' +
    '<div id="row" data-row-key="chat:ex"><a href="/chat/demo" data-row-main-button>Example</a></div></div>' +
    '<div data-row><button type="button" data-action="search" data-row-main-button><span data-row-label>Search</span></button></div>' +
    '<button data-nav-item="more" aria-expanded="false" aria-controls="more">More</button></aside>' +
    '<div role="menu" id="more"><button data-more-item role="menuitem"><span>Other</span></button></div>' +
    '<div data-cds-part="composer-card"><textarea data-testid="chat-input">Sentinel</textarea>' +
    '<div data-testid="composer-context-meter"><span style="width:25%"></span></div>' +
    '<div data-testid="code-prompt-trailing-controls"><button data-testid="code-prompt-send">Send</button></div></div>' +
    '<div data-selection-bar-escape><div class="contents"><div data-cds="EditorToolbar">' +
    '<button id="ask">Ask</button><button id="quote">Quote</button></div></div></div>',
};
for (const client of ['Codex','Claude']) {
  const code = asset(client, 'RGBY-' + client + '-Current.js');
  const css = asset(client,'current.css');
  assert.ok(code.includes(css));
  for (const hex of ['#FF4D3D','#2E8BFF','#FFD22E','#22D37E',client === 'Claude' ? '#D97757' : '#74AA9C'])
    assert.ok(css.toLowerCase().includes(hex.toLowerCase()));
  const test = new Script(code);
  const codex = client === 'Codex';
  const marker = codex ? 'data-kick75' : 'data-k75';
  for (const valid of [false,true]) {
    const errors = [], console = new VirtualConsole();
    console.on('jsdomError', e => errors.push(e));
    const dom = new JSDOM('<!doctype html><body>'+html[client]+'</body>', {
      url: !valid ? 'https://example.org/' : codex ? 'app://-/index.html' : 'https://claude.ai/chat/demo',
      runScripts:'outside-only', pretendToBeVisual:true, virtualConsole:console,
    });
    const w = dom.window, doc = w.document, el = s => doc.querySelector(s);
    w.CSSStyleSheet = class { replaceSync(text) { this.cssRules = [text]; } };
    w.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
    w.matchMedia = () => ({matches:false, addEventListener(){}, removeEventListener(){}});
    const existing = {};
    doc.adoptedStyleSheets = [existing];
    const run = () => test.runInContext(dom.getInternalVMContext());
    if (!valid) {
      assert.match(run(), /select the main/);
      assert.equal(doc.adoptedStyleSheets.length,1);
      w.close();
      continue;
    }
    const nativeMenu = w.showNativeContextMenu = async () => 'native';
    assert.match(run(), /applied/);
    assert.ok(doc.documentElement.hasAttribute(marker));
    assert.equal(doc.adoptedStyleSheets[1].cssRules[0].trim(), css.trim());
    assert.equal(el('#row').getAttribute('data-k75-tone'), 'red');
    if (codex) {
      assert.equal(el('[data-k75-level-name]').getAttribute('data-k75-level-name'), 'High');
      assert.ok(el('[data-k75-thinking] [data-k75-letters]'));
      assert.equal(await w.showNativeContextMenu([{role:'paste'}],{x:0,y:0}), 'native');
      const ring = el('#counter');
      ring.__reactProps$demo = {children:{props:{contextUsage:{usedTokens:25,contextWindow:100}}}};
      ring.click();
      assert.match(el('#k75-context-panel').textContent,/25%/);
      doc.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape', bubbles:true}));
      assert.equal(el('#k75-context-panel'),null);
      el('circle').setAttribute('stroke-dashoffset','39');
      ring.click();
      assert.equal(el('#k75-context-panel'),null,'do not show a stale count');
      const next=el('#row').cloneNode(true);
      next.id='next';next.setAttribute('data-app-action-sidebar-thread-id','other');
      el('#row').before(next);
      await settle(55);
      assert.equal(el('#next').getAttribute('data-k75-tone'),'yellow');
    } else {
      assert.ok(el('[data-k75-card]'));
      assert.ok(el('svg[data-k75-meter]'));
      assert.equal(el('[data-testid=code-prompt-send]').getAttribute('data-k75-action'),'send');
      el('[data-testid=composer-context-meter] span').style.width='auto';
      let clicks = 0;
      el('[data-action=search]').addEventListener('click',()=>++clicks);
      el('[data-nav-item=more]').setAttribute('aria-expanded','true');
      await settle(55);
      assert.equal(el('svg[data-k75-meter]'),null);
      assert.equal(clicks,0);
      const item = el('[data-k75-more-item]');
      assert.equal(item.textContent,'Search');
      item.click();
      assert.equal(clicks,1);
      const toolbar=el('[data-cds=EditorToolbar]');
      for (const b of toolbar.children) {
        b.getClientRects=()=>[{}];
        b.getBoundingClientRect=()=>({left:b.id==='quote'?0:40});
      }
      el('#quote').focus();
      el('#quote').dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
      assert.equal(doc.activeElement.id,'ask');
      assert.equal(toolbar.firstElementChild.id,'ask','native DOM order remains unchanged');
    }
    assert.match(run(), /removed/);
    assert.equal(doc.documentElement.hasAttribute(marker),false);
    assert.equal(doc.adoptedStyleSheets.length,1);
    assert.equal(doc.adoptedStyleSheets[0],existing);
    assert.equal(w.showNativeContextMenu,nativeMenu);
    assert.equal(el('textarea').value,'Sentinel');
    assert.equal(el('[data-k75-tone],[data-k75-thinking],[data-k75-more-item],[data-k75-meter],[data-k75-card],[data-k75-action]'),null);
    assert.match(run(), /applied/);
    assert.match(run(), /removed/);
    await settle(45);
    w.close();
    assert.deepEqual(errors, []);
  }
  console.log(client,'Current: host guard, live markers, controls, preserved draft, remove and reapply OK');
}
