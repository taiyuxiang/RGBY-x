// RGBY-Codex: optional sidebar click and rename protection. No transcript, storage, IPC or simulated input.
function protectSidebarTargets() {
  const key = Symbol.for('rgby.public.targets');
  const revision = 4;
  if (window[key]?.revision === revision) return () => {};
  window[key]?.dispose?.();
  const panel = 'aside.app-shell-left-panel';
  const row =
    '[data-app-action-sidebar-thread-row],[data-sidebar-archive-thread-id],[data-sidebar-archive-chatgpt-id]';
  const section =
    '[data-app-action-sidebar-section],[data-app-action-sidebar-section-heading],[data-sidebar-project-container-id="chats"]';
  const menu = '[role="menu"]';
  const inline = 'input[data-inline-rename-input]';
  const dialog = '[role="dialog"],dialog';
  const field =
    'input[aria-label="聊天标题"],input[aria-label="Chat title"],input[aria-label="對話標題"],input[aria-label="聊天標題"]';
  const attr = [
    'data-sidebar-archive-thread-id',
    'data-sidebar-archive-chatgpt-id',
    'data-app-action-sidebar-thread-id',
    'data-app-action-sidebar-thread-host-id',
  ];
  const events = [],
    translations = new Map();
  // A departing editor is never allowed to own the next pointer gesture.
  // Keep a short, element-specific guard through native blur/focusout only.
  const departing = new WeakMap();
  let lock = null,
    nav = null,
    timer = 0,
    blocked = 0,
    disposed = false;
  const on = (type, fn, capture = true) => {
    window.addEventListener(type, fn, capture);
    events.push([type, fn, capture]);
  };
  const closest = (x, s) => x?.closest?.(s) ?? null;
  function rowOf(x) {
    const r = closest(x, row);
    return r && r.closest(panel) && !r.closest('[data-sidebar-thread-drag-overlay]') ? r : null;
  }
  function identity(r) {
    if (!r) return null;
    const ids = attr.map(k => r.getAttribute(k) || '');
    return ids[0] || ids[1] || ids[2] ? JSON.stringify(ids) : null;
  }
  function sameThread(id, r) {
    const now = identity(r);
    if (!id || !now) return false;
    if (now === id) return true;
    const a = JSON.parse(id),
      b = JSON.parse(now);
    // Optional row attributes may be filled in as a chat loads. Require a
    // common immutable ID and reject conflicts, including a host change.
    return (
      a[3] === b[3] &&
      a.slice(0, 3).some((v, i) => v && v === b[i]) &&
      a.slice(0, 3).every((v, i) => !v || !b[i] || v === b[i])
    );
  }
  const groupOf = r => r.closest(section) || r.closest(panel);
  const members = g =>
    Array.from(g.querySelectorAll(row)).filter(r => rowOf(r) === r && groupOf(r) === g && identity(r));
  function restore(el) {
    const old = translations.get(el);
    if (!old) return;
    if (el.style.getPropertyValue('translate') === old.applied) {
      if (old.value) el.style.setProperty('translate', old.value, old.priority);
      else el.style.removeProperty('translate');
    }
    translations.delete(el);
  }
  function shift(el, dy) {
    if (Math.abs(dy) < 0.4) {
      restore(el);
      return;
    }
    let old = translations.get(el);
    if (!old) {
      const value = el.style.getPropertyValue('translate');
      if (value && value !== 'none') return;
      old = { value, priority: el.style.getPropertyPriority('translate'), dy: 0 };
      translations.set(el, old);
    }
    if (Math.abs(dy - old.dy) < 0.4) return;
    old.dy = dy;
    el.style.setProperty('translate', '0px ' + dy + 'px', 'important');
    old.applied = el.style.getPropertyValue('translate');
  }
  // Identity guards outlive visual pinning. An archived row no longer owns a slot.
  function unfreeze() {
    for (const r of translations.keys()) restore(r);
  }
  function freeze(s) {
    const rows = new Map(),
      present = new Set(),
      slots = [];
    for (const r of members(s.group)) {
      const rect = r.getBoundingClientRect(),
        id = identity(r);
      if (!rect.height) continue;
      if (rows.has(id)) {
        if (id === s.id) stale(s);
        else unfreeze();
        return;
      }
      const top = rect.top - (translations.get(r)?.dy || 0);
      rows.set(id, { r, top });
      present.add(r);
      slots.push(top);
    }
    // Slot indices only make sense while the original rows still exist.
    // A removal can coincide with a new row, so comparing counts isn't enough.
    for (const id of s.order)
      if (!rows.has(id)) {
        unfreeze();
        s.order = new Set(rows.keys());
        return;
      }
    for (const r of translations.keys()) if (!present.has(r)) restore(r);
    slots.sort((a, b) => a - b);
    let i = 0;
    for (const id of new Set([...s.order, ...rows.keys()])) {
      const { r, top } = rows.get(id);
      shift(r, slots[i++] - top);
    }
  }
  function alive(s) {
    return (
      !!s &&
      !s.invalid &&
      s.el.isConnected &&
      identity(s.el) === s.id &&
      rowOf(s.el) === s.el &&
      s.group.isConnected &&
      groupOf(s.el) === s.group
    );
  }
  function finish() {
    clearTimeout(timer);
    watch.disconnect();
    overlay.disconnect();
    unfreeze();
    lock = null;
  }
  function later(ms) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (lock && !lock.editor && !lock.popup && !lock.down) finish();
    }, ms);
  }
  function stop(e) {
    if (e.cancelable) e.preventDefault();
    e.stopImmediatePropagation();
    blocked++;
  }
  // The inline editor has two native save paths: blur/Enter and a separate ref cleanup.
  // Suppress only the implicit unmount fallback; normal blur and Enter still use the app.
  function guardUnmount(f) {
    if (f?.matches(inline) && !f.dataset.acceptedSuggestion) f.dataset.acceptedSuggestion = 'rgby-unmount';
  }
  function stale(s) {
    s.invalid = true;
    unfreeze();
    // A layout event isn't a write. Never poison a mounted editor with a
    // permanent cancelRename flag merely because a node was replaced.
  }
  const currentRow = () =>
    document.querySelector(
      panel +
        ' [data-app-action-sidebar-thread-active="true"],' +
        panel +
        ' [aria-current="page"][data-app-action-sidebar-thread-row]'
    );
  function checkEditor(s) {
    const f = s.editor;
    if (!f?.isConnected || !s.id) return false;
    const active = currentRow();
    if (active && s.activeAtStart && !sameThread(s.activeAtStart, active) && !sameThread(s.id, active))
      return false;
    if (s.dialog) {
      if (!s.dialog.isConnected || !s.dialog.contains(f) || s.wrongDialog) return false;
      return s.el.isConnected
        ? sameThread(s.id, s.el)
        : [...document.querySelectorAll(row)].filter(r => rowOf(r) === r && sameThread(s.id, r)).length === 1;
    }
    return sameThread(s.id, rowOf(f));
  }
  function start(r) {
    if (!identity(r)) return null;
    if (lock?.el === r && alive(lock)) return lock;
    finish();
    const group = groupOf(r);
    const order = new Set(members(group).map(identity));
    lock = { el: r, id: identity(r), group, order, down: false, editor: null, popup: null, invalid: false };
    watch.observe(group, { childList: true, subtree: true, attributes: true, attributeFilter: attr });
    return lock;
  }
  function edit(f) {
    if (!f || !lock || lock.editor === f) return;
    const s = lock,
      r = rowOf(f),
      d = closest(f, dialog);
    const local = r && f.matches(inline);
    if (!local && !(d && f.matches(field) && (s.engaged || s.allowImmediateDialog))) return;
    if (local && !sameThread(s.id, r)) return;
    nav = null;
    s.editor = f;
    s.dialog = local ? null : d;
    s.popup = null;
    s.down = false;
    s.activeAtStart = identity(currentRow());
    s.initial = f.value;
    s.touched = false;
    clearTimeout(timer);
    guardUnmount(f);
    if (s.dialog) {
      const initial =
        s.el.getAttribute('data-app-action-sidebar-thread-title') ||
        s.el.querySelector('[data-thread-title]')?.textContent;
      // An extra veto, not an identifier: identical titles never authorize a different ID.
      if (initial && f.value && initial.trim() !== f.value.trim()) s.wrongDialog = true;
    }
    overlay.observe(document.body, { childList: true, subtree: true });
  }
  function track() {
    const s = lock;
    if (!s) return;
    if (s.editor) {
      if (!s.editor.isConnected) {
        finish();
        return;
      }
      if (!checkEditor(s)) stale(s);
      return;
    }
    if (!s.engaged) return;
    const popup =
      closest(document.activeElement, menu) || document.querySelector('[role="menu"][data-state="open"]');
    if (popup && popup !== s.priorMenu && popup.getAttribute('data-state') !== 'closed') {
      s.popup = popup;
      clearTimeout(timer);
    } else if (s.popup && (!s.popup.isConnected || s.popup.getAttribute('data-state') === 'closed')) {
      s.popup = null;
      later(500);
    }
  }
  const overlay = new MutationObserver(changes => {
    if (!lock) return;
    if (lock.editor) {
      if (!lock.editor.isConnected || !lock.el.isConnected) track();
      return;
    }
    if (lock.popup && !lock.popup.isConnected) {
      track();
      return;
    }
    if (
      changes.some(c =>
        [...c.addedNodes].some(
          n =>
            n.nodeType === 1 &&
            (n.matches(menu + ',' + dialog + ',' + inline) ||
              n.querySelector(menu + ',' + dialog + ',' + inline))
        )
      )
    )
      track();
  });
  const watch = new MutationObserver(changes => {
    const s = lock;
    if (!s) return;
    if (!alive(s)) stale(s);
    else if (
      changes.some(
        m =>
          m.type === 'attributes' ||
          [...m.addedNodes, ...m.removedNodes].some(
            el => el.nodeType === 1 && (el.matches(row) || el.querySelector(row))
          )
      )
    )
      freeze(s);
    track();
  });
  function engage(s) {
    if (!s.engaged) {
      s.engaged = true;
      s.priorMenu = document.querySelector('[role="menu"][data-state="open"]');
      overlay.observe(document.body, { childList: true, subtree: true });
    }
    later(750);
  }
  function hover(e) {
    if (e.pointerType === 'touch' || e.buttons || lock?.down || lock?.editor || lock?.popup) return;
    const r = rowOf(e.target);
    if (!r || !identity(r)) return;
    if (lock?.complete && !alive(lock) && !sameSpot(lock, e)) finish();
    if (lock?.engaged) return;
    if (lock && !alive(lock)) {
      if (sameSpot(lock, e)) {
        if (!lock.invalid) stale(lock);
        later(600);
        return;
      }
      finish();
    }
    if (lock && lock.el !== r && sameSpot(lock, e)) return;
    clearTimeout(timer);
    if (lock && groupOf(r) === lock.group) {
      if (!lock.order.has(identity(r))) return;
      lock.el = r;
      lock.id = identity(r);
    } else start(r);
    if (lock) {
      lock.lastX = e.clientX;
      lock.lastY = e.clientY;
    }
  }
  function sameSpot(s, e) {
    return Math.abs(s.lastX - e.clientX) < 3 && Math.abs(s.lastY - e.clientY) < 3;
  }
  function pointerMoved(e) {
    if (!lock || nav || e.buttons || lock.down || lock.popup || lock.editor || lock.engaged) return;
    const r = rowOf(e.target);
    if (r === lock.el) {
      lock.lastX = e.clientX;
      lock.lastY = e.clientY;
    } else if (r && !sameSpot(lock, e)) hover(e);
  }
  function modified(s) {
    return s.touched || s.editor.value !== s.initial;
  }
  // A primary press on a thread is a navigation, not the start of a
  // speculative rename. Only compare the conversation on that press with
  // the one receiving its release/click. Do not compare element instances.
  function isBody(e, r) {
    if (
      !r ||
      e.button !== 0 ||
      closest(e.target, 'input,textarea,select,[contenteditable=true],[role=menuitem],' + menu)
    )
      return false;
    if (closest(e.target, '[data-thread-title],[data-interactive-row-link]')) return true;
    const control = closest(e.target, 'button,[role="button"],a,[aria-haspopup],[data-sidebar-preview-action]');
    return !control || control === r || !r.contains(control);
  }
  function navDown(r, e) {
    const old = lock;
    // Preserve only the pre-press race where an actual reorder substituted
    // a different live row under a stationary mouse. An expired hover, a
    // remount of the same thread and a previous click do not count.
    const switched =
      old &&
      !old.complete &&
      !old.engaged &&
      !old.down &&
      !old.editor &&
      !old.popup &&
      old.el !== r &&
      alive(old) &&
      sameSpot(old, e) &&
      !sameThread(old.id, r);
    if (old?.editor?.matches(inline) && old.el !== r && !old.submitted) departing.set(old.editor, old);
    if (switched) {
      nav = { id: old.id, reject: true };
      finish();
      stop(e);
      return;
    }
    if (old && (old.editor || old.popup || old.engaged || !alive(old) || old.el !== r)) finish();
    const s = start(r);
    nav = { id: identity(r), reject: false };
    if (s) {
      s.complete = false;
      s.down = true;
      s.lastX = e.clientX;
      s.lastY = e.clientY;
    }
  }
  function navEvent(e, r) {
    const press = nav;
    if (!press || !(e.type === 'pointerup' || e.type === 'click') || e.button !== 0) return false;
    if (!r) {
      nav = null;
      if (lock && !lock.editor && !lock.popup) finish();
      return false;
    }
    if (press.id && !sameThread(press.id, r)) press.reject = true;
    if (e.type === 'click') {
      nav = null;
      const s = lock;
      if (s && !s.editor && !s.popup) {
        s.down = false;
        s.complete = true;
        // Some builds mount a native modal synchronously on a row action.
        // No document-wide search for fields or popup tracking on navigation.
        if (e.target === r && !press.reject) s.allowImmediateDialog = true;
        queueMicrotask(() => {
          if (lock === s && !s.editor && !s.popup) finish();
        });
      }
    } else if (lock && !lock.editor && !lock.popup) {
      lock.down = false;
      later(600);
    }
    if (press.reject) stop(e);
    return true;
  }

  function down(e) {
    const r = rowOf(e.target);
    nav = null;
    if (isBody(e, r)) {
      navDown(r, e);
      return;
    }
    if (lock?.editor && !lock.editor.isConnected) finish();
    if (lock?.editor) {
      const s = lock;
      if (!checkEditor(s)) stale(s);
      if (s.dialog || !r || r === s.el || !s.editor.matches(inline)) return;
      // Switching rows isn't a rename. Let a clean, valid field close natively.
      // A changed field must not submit implicitly to another conversation.
      departing.set(s.editor, s);
      finish();
    }
    if (lock?.complete && !lock.popup && !lock.down && !alive(lock)) finish();
    if (lock?.popup && lock.popup.contains(e.target)) return;
    if (!r) {
      if (lock) finish();
      return;
    }
    if (
      lock &&
      (lock.invalid || !alive(lock) || (lock.el !== r && (lock.down || e.detail > 1 || sameSpot(lock, e))))
    ) {
      stale(lock);
      stop(e);
      lock.down = false;
      lock.complete = true;
      later(750);
      return;
    }
    if (lock?.el !== r && lock && groupOf(r) === lock.group && !lock.engaged) {
      lock.el = r;
      lock.id = identity(r);
    }
    const s = start(r);
    if (!s) return;
    s.complete = false;
    s.down = true;
    s.lastX = e.clientX;
    s.lastY = e.clientY;
    engage(s);
  }
  function action(e) {
    const s = lock,
      r = rowOf(e.target);
    if (e.type === 'dblclick') {
      if (isBody(e, r)) {
        if (e.cancelable) e.preventDefault();
        e.stopImmediatePropagation();
      }
      return;
    }
    if (navEvent(e, r)) return;
    if (e.type === 'click' && isBody(e, r) && !s?.down) {
      // Key activation and accessibility clicks need no prior pointer lock.
      // Do not let a synthetic click complete a just-invalidated menu action.
      if (s?.invalid && s.engaged && !s.editor && !sameThread(s.id, r) && sameSpot(s, e)) stop(e);
      return;
    }
    if (s?.editor) {
      if (!checkEditor(s)) {
        stale(s);
        if (s.dialog?.contains(e.target) && closest(e.target, 'button[type="submit"]')) stop(e);
      }
      return;
    }
    if (s?.popup?.contains(e.target)) {
      if (!alive(s)) stop(e);
      return;
    }
    if (!s && r) {
      const a = start(r);
      if (a) engage(a);
      return;
    }
    if (!s || (!r && !s.down)) return;
    if (!r && e.type === 'pointerup') {
      s.down = false;
      later(500);
      return;
    }
    if (e.type === 'pointerup') s.down = false;
    if (e.type === 'click' || e.type === 'auxclick') s.complete = true;
    if (!alive(s) || r !== s.el) {
      stale(s);
      s.down = false;
      stop(e);
      later(700);
      return;
    }
    if (e.type !== 'contextmenu') s.down = false;
    engage(s);
  }
  on('pointerover', hover);
  on('pointermove', pointerMoved);
  on('pointerout', e => {
    if (!lock || lock.down || lock.editor || lock.popup || lock.engaged) return;
    if (!rowOf(e.relatedTarget)) later(90);
  });
  on('pointerdown', down);
  for (const type of ['pointerup', 'click', 'auxclick', 'dblclick', 'contextmenu']) on(type, action);
  on('pointercancel', () => {
    nav = null;
    if (lock) {
      lock.down = false;
      later(600);
    }
  });
  on('dragstart', () => {
    nav = null;
    if (!lock?.editor) finish();
  });
  on('scroll', e => {
    if (lock && !lock.down && !lock.editor && !lock.popup && closest(e.target, panel)) finish();
  });
  on('focusin', e => {
    const f = e.target,
      r = rowOf(f);
    if (r && f.matches(inline)) {
      departing.delete(f);
      if (!lock?.engaged || !sameThread(lock.id, r)) start(r);
    }
    if (f.matches?.(inline + ',' + field)) edit(f);
    else if (lock?.engaged && closest(f, menu)) track();
  });
  function commit(e) {
    const leaving = departing.get(e.target);
    const blur = e.type === 'blur' || e.type === 'focusout';
    if (leaving && blur) {
      guardUnmount(leaving.editor);
      if (!checkEditor(leaving) || modified(leaving)) {
        // Only reject the implicit commit, not the next row's click. Never
        // set a sticky state that would disable an explicit Enter later.
        if (e.type === 'focusout') departing.delete(e.target);
        stop(e);
        return;
      }
      if (e.type === 'focusout') departing.delete(e.target);
      return;
    }
    const s = lock;
    if (!s?.editor) return;
    if (e.target !== s.editor && !(e.type === 'submit' && s.dialog?.contains(e.target))) return;
    guardUnmount(s.editor);
    if (!checkEditor(s)) {
      stale(s);
      stop(e);
      if (e.type === 'focusout' && lock === s) finish();
      return;
    }
    // A valid Enter belongs to the native rename handler. Drop our session
    // immediately, before the handler refocuses the row or replaces its DOM.
    // Keep its native selection and unmount guards intact.
    if (!s.dialog && (e.type === 'keydown' || e.type === 'focusout')) {
      s.submitted = true;
      nav = null;
      finish();
    } else if (s.dialog && e.type === 'submit') {
      s.submitted = true;
      nav = null;
      finish();
    }
  }
  on('keydown', e => {
    if (e.key === 'Escape') {
      nav = null;
      if (lock && !lock.editor) finish();
      return;
    }
    if (e.target === lock?.editor) {
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) commit(e);
      return;
    }
    if (e.target?.matches?.(inline)) return;
    if (lock?.editor) return;
    if (lock?.popup?.contains(e.target)) {
      if (!alive(lock) && (e.key === 'Enter' || e.key === ' ')) stop(e);
      return;
    }
    const r = rowOf(e.target);
    if (r && ['Enter', 'F2', 'ContextMenu', ' '].includes(e.key)) {
      const s = start(r);
      if (s) engage(s);
    }
  });
  on('submit', commit);
  on('blur', commit);
  on('focusout', commit);
  on('input', e => {
    const f = e.target;
    if (f === lock?.editor) {
      lock.touched = true;
      queueMicrotask(() => {
        if (f === lock?.editor) guardUnmount(f);
      });
    }
  });
  on(
    'input',
    e => {
      if (e.target === lock?.editor) guardUnmount(e.target);
    },
    false
  );
  on('pagehide', () => {
    nav = null;
    finish();
  });
  on('blur', e => {
    if (e.target === window && lock && !lock.editor) finish();
  });
  const api = {
    revision,
    get active() {
      return !!lock;
    },
    get prevented() {
      return blocked;
    },
    get rows() {
      return document.querySelector(panel)?.querySelectorAll(row).length || 0;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const field of document.querySelectorAll(
        'input[data-inline-rename-input][data-accepted-suggestion="rgby-unmount"]'
      ))
        delete field.dataset.acceptedSuggestion;
      nav = null;
      finish();
      for (const [type, fn, capture] of events) window.removeEventListener(type, fn, capture);
      if (window[key] === api) delete window[key];
    },
  };
  window[key] = api;
  return () => api.dispose();
}
