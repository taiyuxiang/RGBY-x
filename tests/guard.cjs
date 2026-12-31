'use strict';
// Synthetic navigation and edit races; never attaches to a running app.
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const guardCode = new vm.Script(
  '(' + readFileSync(path.join(__dirname, '../codex/sidebar-guard.js'), 'utf8') + ')()'
);
async function runTests() {
  const tick = () => new Promise(r => setImmediate(r));
  const key = Symbol.for('rgby.public.targets'),
    row = '[data-app-action-sidebar-thread-row]',
    attr = 'data-app-action-sidebar-thread-id';
  function fixture(guard = true) {
    const dom = new JSDOM(
      '<aside class="app-shell-left-panel"><div data-app-action-sidebar-section data-app-action-sidebar-section-heading="最近"></div></aside><main class="main-surface"><div data-composer-body><div contenteditable="true"></div></div></main>',
      { url: 'app://-/', runScripts: 'outside-only' }
    );
    const w = dom.window,
      doc = w.document,
      g = doc.querySelector('aside>div');
    const make = (id, host = 'local') => {
      const e = doc.createElement('div');
      e.setAttribute('data-app-action-sidebar-thread-row', '');
      e.setAttribute(attr, id);
      e.setAttribute('data-app-action-sidebar-thread-host-id', host);
      e.setAttribute('data-app-action-sidebar-thread-title', 'title ' + id);
      e.innerHTML = '<span data-thread-title>title ' + id + '</span><button aria-haspopup="menu">...</button>';
      e.getBoundingClientRect = () => ({
        top:
          30 * Array.from(e.parentNode.children).indexOf(e) +
          (parseFloat(e.style.translate.split(' ')[1]) || 0),
        height: 30,
        width: 180,
      });
      return e;
    };
    const a = make('A'),
      b = make('B'),
      c = make('C');
    g.append(a, b, c);
    const ev = (where, name, init = {}) => {
      const cfg = { bubbles: true, cancelable: true, ...init };
      const event = name === 'keydown' ? new w.KeyboardEvent(name, cfg) : new w.MouseEvent(name, cfg);
      return where.dispatchEvent(event);
    };
    const start = (r = a) => {
      ev(r, 'pointerover', { clientY: 9 });
      ev(r, 'pointerdown', { clientY: 9 });
    };
    const edit = (r = a) => {
      const f = doc.createElement('input');
      f.setAttribute('data-inline-rename-input', '');
      r.append(f);
      f.value = 'filename';
      let count = 0;
      f.addEventListener('focusout', () => {
        if (f.dataset.cancelRename !== 'true') count++;
      });
      f.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.isComposing && f.dataset.cancelRename !== 'true') count++;
      });
      f.addEventListener('input', () => delete f.dataset.acceptedSuggestion);
      f.focus();
      ev(f, 'input');
      const unmount = () => {
        if (!count && !f.dataset.acceptedSuggestion && f.value) count++;
        f.remove();
      };
      return { f, calls: () => count, unmount };
    };
    const install = () => guardCode.runInContext(dom.getInternalVMContext());
    if (guard) install();
    return {
      w,
      doc,
      g,
      a,
      b,
      c,
      ev,
      start,
      make,
      edit,
      install,
      top: r => r.getBoundingClientRect().top,
      api: w[key],
      close() {
        w[key]?.dispose();
        w.close();
      },
    };
  }

  const run = (r, type, ev, detail = 1) =>
    ev(r.firstChild, type, { clientX: 30, clientY: r.getBoundingClientRect().top + 12, detail });
  const pressRow = (r, ev, detail = 1) => {
    for (const type of ['pointerover', 'pointerdown', 'pointerup', 'click'])
      assert(run(r, type, ev, detail), type);
  };
  for (const pinned of [false, true]) {
    const h = fixture(),
      { doc, a, b, c, api, ev } = h;
    try {
      b.setAttribute('data-app-action-sidebar-thread-pinned', String(pinned));
      let opened = 0,
        renamed = 0;
      for (const r of [a, b, c]) {
        r.firstChild.innerHTML = '<span dir="auto">中文 Title</span>';
        r.addEventListener('dblclick', e => {
          if (e.target.closest('[data-thread-title]')) renamed++;
        });
        r.addEventListener('click', e => {
          if (e.target.closest('[data-thread-title]')) opened++;
        });
      }
      for (let i = 0; i < 12; i++) {
        const r = [a, b, c][i % 3];
        pressRow(r, ev);
        pressRow(r, ev, 2);
        assert(!ev(r.firstChild.firstChild, 'dblclick', { detail: 2 }));
        assert(!ev(r, 'dblclick', { detail: 2 }));
        assert.equal(renamed, 0);
        assert.equal(api.prevented, 0);
        await tick();
      }
      assert.equal(opened, 24);
      assert(ev(b.lastChild, 'dblclick'));
      assert(ev(doc.querySelector('[contenteditable]'), 'dblclick'));
      assert.equal(doc.querySelector('[role=status]'), null);
      console.log('PASS navigation-only (pinned=' + pinned + '), fast clicks, no edit, other controls native');
    } finally {
      h.close();
    }
  }
  for (const how of ['menu', 'F2']) {
    const h = fixture(),
      { doc, a, b, c, api, ev } = h;
    try {
      if (how === 'F2') assert(ev(b, 'keydown', { key: 'F2' }));
      else {
        assert(ev(b, 'contextmenu'));
        const menu = doc.createElement('div');
        menu.setAttribute('role', 'menu');
        menu.dataset.state = 'open';
        menu.innerHTML = '<button role=menuitem>Rename</button>';
        doc.body.append(menu);
        menu.firstChild.focus();
        await tick();
        assert(ev(menu.firstChild, 'click'));
        menu.remove();
      }
      let saves = 0,
        closes = 0,
        opened = 0;
      const f = doc.createElement('input');
      f.setAttribute('data-inline-rename-input', '');
      f.value = 'title B';
      f.addEventListener('focusout', () => {
        if (f.dataset.cancelRename !== 'true') {
          if (f.value !== 'title B') saves++;
          closes++;
          f.remove();
        }
      });
      c.addEventListener('click', () => opened++);
      b.append(f);
      f.focus();
      await tick();
      assert(ev(f, 'dblclick'));
      assert(run(c, 'pointerdown', ev));
      f.blur();
      assert(run(c, 'pointerup', ev));
      assert(run(c, 'click', ev));
      await tick();
      assert.equal(opened, 1);
      assert.equal(saves, 0);
      assert.equal(closes, 1);
      assert(!f.isConnected);
      assert.equal(api.prevented, 0);
      assert(!doc.querySelector('[role=status]'));
      pressRow(a, ev);
      pressRow(c, ev);
      assert.equal(opened, 2);
      console.log('PASS ' + how + ' unchanged edit exits on navigation, no false warning, later click works');
    } finally {
      h.close();
    }
  }
  {
    const h = fixture(),
      { a, b, c, doc, ev, api } = h;
    try {
      pressRow(a, ev);
      a.remove();
      await tick();
      pressRow(b, ev);
      pressRow(c, ev);
      assert.equal(api.prevented, 0);
      assert(!doc.querySelector('[role=status]'));
      console.log('PASS completed gesture cannot poison next click after row replacement');
    } finally {
      h.close();
    }
  }
  {
    const h = fixture(),
      { a, b, c, ev, api } = h;
    try {
      h.start(a);
      a.setAttribute(attr, 'recycled');
      assert(!ev(b, 'pointerup'));
      assert(!ev(b, 'click'));
      const count = api.prevented;
      pressRow(c, ev);
      assert.equal(api.prevented, count);
      console.log('PASS actual mismatch blocked; new gesture available immediately without idle wait');
    } finally {
      h.close();
    }
  }
  {
    const h = fixture(),
      { a, ev, edit, api } = h;
    try {
      ev(a, 'keydown', { key: 'F2' });
      const f = edit(a);
      f.f.value = 'New';
      ev(f.f, 'input');
      assert(ev(f.f, 'keydown', { key: 'Enter' }));
      assert.equal(f.calls(), 1);
      f.unmount();
      await tick();
      assert(!api.active);
      console.log('PASS explicit rename + Enter once');
    } finally {
      h.close();
    }
  }
}
runTests().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
