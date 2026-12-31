// Load both extracted launchers as libraries. Never spawn a desktop app in CI.
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Script } from 'node:vm';
import { createRequire } from 'node:module';
const { JSDOM } = createRequire(import.meta.url)('jsdom');

for (const client of ['Codex', 'Claude']) {
  const dir = path.join(process.argv[2], client);
  const filename = path.join(dir, 'windows', 'desktop.mjs');
  const { options, accepts, themeSource } = await import(pathToFileURL(filename));
  const page = {
    type: 'page',
    targetId: 'FED298FA7819123',
    url: client === 'Codex' ? 'app://-/index.html' : 'https://claude.ai/chat/demo',
  };
  assert.ok(accepts(client, page));
  for (const url of [
    'https://claude.ai.invalid/',
    'https://example.org/',
    'https://claude.ai:444/',
    'https://x@claude.ai/chat',
    'http://claude.ai/',
    'https://claude.ai/oauth',
    'app://-/settings/a',
    'app://-/sign-in',
    'https://claude.ai/billing',
    'file:///tmp/test',
    'invalid',
  ]) {
    assert.equal(accepts(client, { ...page, url }), false, url);
  }
  assert.equal(accepts(client, { ...page, type: 'worker' }), false);
  assert.equal(accepts(client, { ...page, targetId: '' }), false);
  assert.equal(accepts('unknown', page), false);
  for (const argv of [
    ['Unknown'],
    ['Sogou', '--theme'],
    [client, '--file'],
    [client, '--personal', '--theme'],
    [client, '--current', '--personal'],
    [client, '--current', '--theme'],
    [client, '--url'],
  ]) {
    assert.throws(() => options(argv));
  }
  assert.equal(options(['Sogou', '--check']).theme, false);
  assert.equal(options([client, '--check']).check, true);
  assert.equal(options([client]).theme, false);
  for (const mode of ['--theme', '--personal', '--current']) {
    const cfg = options([client, mode]);
    const source = themeSource(cfg);
    const selected = readFileSync(
      path.join(dir, 'RGBY-' + client + (cfg.current ? '-Current' : cfg.personal ? '-Personal' : '') + '.js'),
      'utf8'
    );
    assert.ok(source.includes(selected));
    assert.doesNotMatch(source, /getUserMedia|127\.0\.0\.1|fetch\(/);
    const withServices = themeSource(options([client, mode, '--services']));
    assert.match(withServices, /getUserMedia/);
    new Script(withServices);
    const html =
      client === 'Codex' ? '<form data-composer-body></form>' : '<form data-testid="chat-input"></form>';
    const dom = new JSDOM(html, { url: page.url, runScripts: 'outside-only', pretendToBeVisual: true });
    const w = dom.window;
    w.CSSStyleSheet = class {
      replaceSync(text) {
        this.cssRules = [text];
      }
    };
    const keptFace = {};
    w.document.fonts = new Set([keptFace]);
    w.Uint8Array.fromBase64 = value => Buffer.from(value, 'base64');
    w.FontFace = class {
      constructor(name, data, meta) {
        this.family = name;
        this.data = data;
        this.descriptors = meta;
        this.loaded = Promise.resolve(this);
      }
    };
    w.document.adoptedStyleSheets = [];
    const main = new Script(source);
    const run = () => main.runInContext(dom.getInternalVMContext());
    assert.equal(run(), true);
    const fonts = [...w.document.fonts].filter(face => face !== keptFace);
    const meta = JSON.parse(readFileSync(path.join(dir, 'fonts/faces.json'), 'utf8'));
    assert.equal(fonts.length, 6);
    for (const [idx, font] of fonts.entries()) {
      const face = meta[idx];
      assert.equal(font.family, face.family);
      assert.equal(font.descriptors.weight, face.weight);
      assert.equal(font.descriptors.style, face.style);
      assert.equal(font.descriptors.unicodeRange, face.unicodeRange);
      assert.ok(font.data.equals(readFileSync(path.join(dir, 'fonts', face.file))));
    }
    const sheets = w.document.adoptedStyleSheets.length;
    assert.equal(sheets, cfg.personal || (cfg.current && client === 'Claude') ? 2 : 1);
    assert.equal(run(), true);
    assert.equal(w.document.adoptedStyleSheets.length, sheets);
    assert.equal(w.document.fonts.size, 7, 'one set per page');
    w[Symbol.for('rgby.public.' + client.toLowerCase())]();
    assert.equal(w.document.adoptedStyleSheets.length, 0);
    assert.deepEqual([...w.document.fonts], [keptFace], 'only bundle faces are removed');
    assert.equal(run(), true);
    assert.equal(w.document.adoptedStyleSheets.length, 0, 'do not reapply a theme the user removed');
    w.close();
  }
  console.log(client, 'launcher: targets, flags, matching preset and one installation per page OK');
}
