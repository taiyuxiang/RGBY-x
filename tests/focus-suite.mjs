import { lab, part, final } from './test-env.mjs';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
const passes = [],
  failures = [];
const realTimer = globalThis.setTimeout;
async function test(name, opts = {}, pane = 'main') {
  const label = pane + ' ' + name;
  let grant;
  if (name === 'startup') opts.slowStart = new Promise(r => (grant = r));
  const a = await lab({ ...opts, pane });
  const { el, doc, event, keyD, click, other, stop, container, out, rail, w, frame, q, rec, ops } = a;
  const press = b => {
    assert.ok(b, 'no button');
    event('pointerdown', b.firstElementChild || b);
    event('mousedown', b);
  };
  const release = (b, options = {}) => event('pointerup', b, options);
  const square = () => {
    const b = stop();
    press(b);
    assert.ok(release(b));
    click(b);
  };
  const live = () => {
    assert.equal(rec.stops, 0);
    assert.ok(a.voice.active());
    assert.equal(el.textContent, '前后');
  };
  const ended = (expected = final) => {
    assert.equal(a.voice.active(), false);
    assert.equal(rec.starts, 1);
    assert.equal(rec.stops, 1);
    assert.equal(rec.closed, 1);
    assert.equal(rail(), null);
    assert.equal(q('[data-rgby-voice-voice-inline]'), null);
    assert.equal(el.textContent, '前' + expected + '后');
    assert.ok(rec.writes <= 1);
    assert.ok(ops.filter(x => x === 'stop').length <= 1);
    assert.equal(
      doc.querySelectorAll(
        '[data-rgby-voice-voice-editor],[data-rgby-voice-mic-state=recording],[data-rgby-voice-live-flow]'
      ).length,
      0
    );
  };
  try {
    if (name === 'deadline-before-stop')
      globalThis.setTimeout = (f, ms, ...args) => realTimer(f, ms === 35000 ? 125 : ms, ...args);
    if (name === 'orphan') doc.execCommand = () => false;
    if (name === 'native') {
      const b = q('[data-task] path');
      assert.ok(b);
      for (const t of ['pointerdown', 'mousedown', 'pointerup', 'click']) assert.equal(event(t, b), false);
      assert.equal(rec.starts, 0);
      assert.equal(ops.length, 0);
      return;
    }
    await a.start();
    if (name === 'startup') {
      square();
      grant();
      await wait(10);
      ended('');
      assert.deepEqual(ops, []);
      return;
    }
    if (name === 'ime-away') event('compositionstart', el);
    if (name === 'outside-app') {
      event('blur', w);
      rec.focused = false;
      await wait(5);
      rec.focused = true;
      event('focus', w);
    } else if (name !== 'ime-open' && name !== 'ime-end') a.away();
    if (name === 'ime-open' || name === 'ime-end') event('compositionstart', el);
    if (name === 'covered' || name === 'covered-long') {
      container.setAttribute('aria-hidden', 'true');
      await wait(name === 'covered' ? 16 : 2200);
      assert.equal(rec.stops, 1, 'capture left running under overlay');
      container.removeAttribute('aria-hidden');
      await wait(166);
      if (name === 'covered-long') {
        assert.equal(el.textContent, '前后');
        assert.ok(q('[data-rgby-voice-recover]'));
        el.focus();
        w.getSelection().collapse(el.firstChild.firstChild, 1);
        click(q('[data-rgby-voice-recover]'));
      }
      ended();
      assert.ok(!ops.includes('cancel'));
      return;
    }
    if (name === 'hidden' || name === 'hidden-return') {
      a.hidden(true);
      assert.equal(rec.stops, 1);
      a.hidden(false);
      await wait(12);
      if (name === 'hidden') {
        ended();
        return;
      }
    } else if (name === 'idle-resume') {
      for (let i = 0; i < 13; i++) {
        a.away();
        frame();
        await wait(3);
      }
      live();
      assert.equal(q('[data-rgby-voice-elapsed]').textContent, '00:01');
      square();
    } else if (name === 'release-no-click' || name === 'outside-app') {
      press(stop());
      assert.ok(release(stop()));
      assert.equal(rec.stops, 1);
    } else if (name === 'outside-button') {
      out.focus();
      live();
      click(stop().firstChild);
    } else if (name === 'focus-other' || name === 'shortcut') {
      other.focus();
      live();
      if (name === 'shortcut') keyD();
      else square();
    } else if (name === 'callback-late' || name === 'deadline-before-stop') {
      frame();
      await wait(12);
      square();
    } else if (name === 'replace-on-press' || name === 'release-on-parent' || name === 'clone-on-press') {
      let b = stop();
      press(b);
      const p = rail().parentElement;
      if (name === 'clone-on-press') rail().replaceWith(rail().cloneNode(true));
      else rail().remove();
      if (name !== 'release-on-parent') await wait(12);
      assert.ok(release(name === 'release-on-parent' ? p : stop()));
      assert.equal(rec.stops, 1);
      click(p);
    } else if (name === 'replace-button' || name === 'replace-strip' || name === 'clone-rail') {
      let b = name === 'replace-button' ? stop() : name === 'replace-strip' ? rail().firstChild : rail();
      b.replaceWith(b.cloneNode(true));
      assert.ok(click(stop().firstChild));
    } else if (name === 'clone-async') {
      rail().replaceWith(rail().cloneNode(true));
      await wait(15);
      assert.equal(container.querySelectorAll('[data-rgby-voice-speech-row]').length, 1);
      square();
    } else if (name === 'ignore-outsiders') {
      const b = stop();
      press(b);
      assert.equal(release(out, { clientX: 700 }), false);
      click(out);
      live();
      press(b);
      event('pointercancel', b);
      release(b);
      live();
      press(b);
      release(b, { pointerId: 55 });
      live();
      event('pointercancel', b);
      press(b);
      event('blur', w);
      release(b);
      live();
      press(b);
      release(other);
      live();
      for (const type of ['pointerdown', 'mousedown', 'pointerup', 'click']) {
        event(type, b, { isTrusted: false });
        event(type, b, { altKey: true });
        event(type, b, { button: 2 });
        live();
      }
      const fake = doc.createElement('button');
      fake.setAttribute('data-rgby-voice-speech-action', 'stop');
      other.parentElement.append(fake);
      assert.equal(click(fake), false);
      live();
      square();
    } else if (name === 'keyboard') {
      click(stop(), { detail: 0 });
    } else if (name === 'navigate-down') {
      press(stop());
      w.history.replaceState({}, '', '/c/different');
      release(stop());
      await wait(5);
      ended('');
      assert.ok(!q('[data-rgby-voice-recover]'));
      return;
    } else if (name === 'esc') {
      event('keydown', el, { key: 'Escape' });
      await wait(7);
      ended('');
      assert.ok(!q('[data-rgby-voice-recover]'));
      return;
    } else if (name === 'cross') {
      click(q('[data-rgby-voice-speech-action=cancel]'));
      await wait(7);
      ended('');
      assert.ok(!q('[data-rgby-voice-recover]'));
      return;
    } else if (name === 'native-under') {
      const b = stop(),
        task = q('[data-task] path');
      press(b);
      assert.ok(release(b));
      await wait(9);
      assert.equal(click(task), true, 'one physical stop propagated to task control');
      ended();
      for (const t of ['pointerdown', 'mousedown', 'pointerup', 'click'])
        assert.equal(event(t, task), false, 'fresh user gesture blocked');
      return;
    } else if (name === 'blur-while-started') {
      rec.focused = false;
      square();
    } else if (
      name === 'ime-away' ||
      name === 'ime-end' ||
      name === 'ime-open' ||
      name === 'proc-gone' ||
      name === 'source-gone' ||
      name === 'fast-double' ||
      name === 'slow-keep' ||
      name === 'stop-then-type'
    ) {
      square();
    } else throw Error(name);
    assert.equal(rec.stops, 1, 'mic did not stop on gesture');
    if (name === 'ime-end') {
      await wait(20);
      assert.equal(rec.writes, 0);
      event('compositionend', el);
      await wait(160);
    }
    if (name === 'ime-open') {
      await wait(2250);
      assert.ok(q('[data-rgby-voice-recover]'));
      assert.equal(el.textContent, '前后');
      assert.equal(a.voice.active(), false);
      event('compositionend', el);
      click(q('[data-rgby-voice-recover]'));
      assert.equal(q('[data-rgby-voice-recover]'), null);
    }
    if (name === 'fast-double') {
      await wait(12);
      assert.equal(stop().disabled, true);
      click(stop());
      assert.equal(rec.stops, 1);
      assert.equal(el.textContent, '前后');
      a.release({ phase: 'final', provider: 'google', text: final });
    }
    if (name === 'stop-then-type') {
      el.firstElementChild.firstChild.textContent = '修改';
      event('input', el);
      a.release({ phase: 'final', provider: 'google', text: final });
      await wait(12);
      assert.ok(el.textContent.includes('修改'));
      assert.ok(el.textContent.includes(final));
      assert.equal(a.voice.active(), false);
      return;
    }
    if (name === 'deadline-before-stop') {
      await wait(220);
      ended(part);
      a.release({ phase: 'recording', text: '迟到' });
      await wait(12);
      ended(part);
      return;
    }
    if (['hidden-return', 'callback-late', 'slow-keep'].includes(name)) {
      await wait(1610);
      assert.ok(stop() && !stop().disabled);
      assert.ok(stop().getAttribute('aria-label').includes('保留'));
      square();
      await wait(6);
      ended(part);
      assert.equal(rec.stops, 1);
      assert.equal(ops.filter(x => x === 'cancel').length, 1);
      a.release({ phase: 'final', text: '旧会话迟到' });
      await wait(12);
      ended(part);
      return;
    }
    await wait(15);
    ended();
    if (['shortcut', 'focus-other'].includes(name)) assert.equal(doc.activeElement, other);
    if (name === 'outside-button') assert.equal(doc.activeElement, out);
    assert.equal(ops.filter(x => x === 'stop').length, 1);
  } catch (e) {
    failures.push(label);
    console.log('FAILED', label, e.stack.slice(0, 425), a.status());
    return;
  } finally {
    globalThis.setTimeout = realTimer;
    assert.equal(rec.submits, 0);
    assert.equal(other.textContent, '前后');
    if (!failures.includes(label)) {
      passes.push(label);
      console.log('PASS', label);
    }
    a.cleanup();
  }
}
for (const pane of ['main', 'aside', 'section']) {
  for (const name of [
    'outside-app',
    'outside-button',
    'focus-other',
    'shortcut',
    'ime-away',
    'release-no-click',
    'replace-on-press',
    'clone-on-press',
    'replace-button',
    'replace-strip',
    'clone-rail',
    'clone-async',
    'keyboard',
    'release-on-parent',
    'ignore-outsiders',
    'esc',
    'cross',
    'navigate-down',
  ])
    await test(name, {}, pane);
}
for (const name of [
  'startup',
  'ime-end',
  'ime-open',
  'covered',
  'covered-long',
  'idle-resume',
  'hidden',
  'blur-while-started',
  'native',
  'native-under',
  'proc-gone',
  'source-gone',
  'fast-double',
  'slow-keep',
  'hidden-return',
  'stop-then-type',
  'callback-late',
  'deadline-before-stop',
]) {
  await test(name, {
    holdFinal: ['fast-double', 'slow-keep', 'hidden-return', 'stop-then-type'].includes(name),
    holdStream: ['callback-late', 'deadline-before-stop'].includes(name),
    throwProc: name === 'proc-gone',
    throwSource: name === 'source-gone',
  });
}
console.log('RESULT:', passes.length, 'passed;', failures.length, 'failed', failures);
if (failures.length) process.exitCode = 1;
