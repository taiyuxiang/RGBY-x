function installMenu() {
  const key = Symbol.for('rgby.current.menu');
  if (window[key] || typeof window.showNativeContextMenu !== 'function') return;
  const native = window.showNativeContextMenu;
  let close = null,
    shown = 0,
    passed = 0;
  // Cut, copy and paste by role are carried out by the main process: those menus stay with Windows.
  const plain = (items) =>
    Array.isArray(items) &&
    items.length > 0 &&
    items.every((i) => i && !i.role && (!i.submenu || plain(i.submenu)));
  const keyName = (a) =>
    String(a)
      .replace(/CmdOrCtrl|CommandOrControl|Control/gi, 'Ctrl')
      .replace(/\bPlus\b/g, '+');
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  function icon(src) {
    // Never resolve a menu icon against a remote origin.
    if (
      typeof src !== 'string' ||
      !/^(?:data:image\/(?:svg\+xml|png)[;,]|(?:app:\/\/-)?\/assets\/[\w.-]+\.(?:png|svg)$)/i.test(src)
    )
      return el('span', 'k75-menu-icon');
    const box = el('span', 'k75-menu-icon');
    box.setAttribute('aria-hidden', 'true');
    if (src.startsWith('data:image/svg+xml') || src.endsWith('.svg')) {
      box.style.maskImage = 'url("' + src.replace(/["\\\n]/g, (c) => encodeURIComponent(c)) + '")';
      box.classList.add('k75-menu-mask');
    } else {
      const img = document.createElement('img');
      img.alt = '';
      img.src = src;
      box.append(img);
    }
    return box;
  }
  function show(items, at) {
    close?.(null);
    return new Promise((done) => {
      const life = new AbortController(),
        levels = [];
      let timer = 0,
        typed = '',
        typedAt = 0;
      const finish = (id) => {
        if (life.signal.aborted) return;
        life.abort();
        clearTimeout(timer);
        close = null;
        levels.forEach((l) => l.box.remove());
        done({ id: id ?? null });
      };
      close = finish;
      const cut = (n) => {
        while (levels.length > n) {
          const l = levels.pop();
          l.box.remove();
          l.owner?.setAttribute('aria-expanded', 'false');
        }
      };
      const mark = (level, row) => {
        level.rows.forEach((r) => r.node.toggleAttribute('data-on', r === row));
        level.at = row || null;
        if (row) {
          level.box.setAttribute('aria-activedescendant', row.node.id);
          row.node.scrollIntoView({ block: 'nearest' });
        } else level.box.removeAttribute('aria-activedescendant');
      };
      const place = (box, anchor, owner) => {
        const z = box.currentCSSZoom || 1,
          r = box.getBoundingClientRect(),
          gap = 4;
        let x, y;
        if (owner) {
          x = owner.right;
          if (x + r.width > innerWidth - gap) x = owner.left - r.width;
          y = owner.top - 5;
        } else {
          x = anchor.x;
          y = anchor.y;
          if (x + r.width > innerWidth - gap) x -= r.width;
          if (y + r.height > innerHeight - gap) y -= r.height;
        }
        x = Math.max(gap, Math.min(x, innerWidth - r.width - gap));
        y = Math.max(gap, Math.min(y, innerHeight - r.height - gap));
        box.style.left = x / z + 'px';
        box.style.top = y / z + 'px';
      };
      const enter = (level, row, first) => {
        cut(level.depth + 1);
        row.node.setAttribute('aria-expanded', 'true');
        const next = open(row.item.submenu, level.depth + 1, row.node);
        if (first) mark(next, next.rows[0]);
      };
      const choose = (level, row) => (row.item.submenu ? enter(level, row, true) : finish(row.item.id));
      function open(list, depth, owner) {
        const box = el('div', 'k75-menu');
        box.setAttribute('role', 'menu');
        box.tabIndex = -1;
        const level = { box, depth, owner, rows: [], at: null },
          icons = list.some((i) => i.icon),
          radio = list.some((i) => i.type === 'radio');
        list.forEach((item, n) => {
          if (item.type === 'separator') {
            const s = el('div', 'k75-menu-line');
            s.setAttribute('role', 'separator');
            box.append(s);
            return;
          }
          const node = el('div', 'k75-menu-row');
          node.id = 'k75-menu-' + depth + '-' + n;
          node.setAttribute('role', item.type === 'radio' ? 'menuitemradio' : 'menuitem');
          if (radio) {
            node.setAttribute('aria-checked', String(!!item.checked));
            node.append(el('span', 'k75-menu-icon', item.checked ? '✓' : ''));
          }
          if (icons) node.append(item.icon ? icon(item.icon) : el('span', 'k75-menu-icon'));
          node.append(el('span', 'k75-menu-label', item.label));
          const keys = item.acceleratorLabel || (item.accelerator ? keyName(item.accelerator) : '');
          if (keys) node.append(el('span', 'k75-menu-keys', keys));
          if (item.toolTip) node.title = item.toolTip;
          if (item.submenu) {
            node.setAttribute('aria-haspopup', 'menu');
            node.setAttribute('aria-expanded', 'false');
            node.append(el('span', 'k75-menu-more'));
          }
          box.append(node);
          if (item.enabled === false) {
            node.setAttribute('aria-disabled', 'true');
            return;
          }
          const row = { node, item };
          level.rows.push(row);
          node.addEventListener('pointermove', () => {
            if (level.at === row) return;
            mark(level, row);
            clearTimeout(timer);
            timer = setTimeout(() => {
              cut(depth + 1);
              if (item.submenu) enter(level, row, false);
            }, 140);
          });
          node.addEventListener('click', () => {
            clearTimeout(timer);
            choose(level, row);
          });
        });
        box.addEventListener('pointerleave', () => {
          if (levels.at(-1) === level) mark(level, null);
        });
        for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'])
          box.addEventListener(t, (e) => {
            e.stopPropagation();
            if (t === 'mousedown') e.preventDefault();
          });
        box.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
        });
        document.body.append(box);
        levels.push(level);
        place(box, at, owner?.getBoundingClientRect());
        return level;
      }
      const inside = (e) => levels.some((l) => l.box.contains(e.target)),
        on = { capture: true, signal: life.signal };
      open(items, 0, null).box.focus({ preventScroll: true });
      document.addEventListener(
        'pointerdown',
        (e) => {
          if (!inside(e)) finish(null);
        },
        on
      );
      document.addEventListener(
        'wheel',
        (e) => {
          if (!inside(e)) finish(null);
        },
        { ...on, passive: true }
      );
      window.addEventListener(
        'blur',
        (e) => {
          if (e.target === window) finish(null);
        },
        on
      );
      window.addEventListener('resize', () => finish(null), on);
      window.addEventListener(
        'keydown',
        (e) => {
          if (e.isComposing) return;
          const level = levels.at(-1),
            i = level.rows.indexOf(level.at),
            k = e.key,
            count = level.rows.length;
          if (['Control', 'Shift', 'Alt', 'Meta'].includes(k)) return;
          e.preventDefault();
          e.stopImmediatePropagation();
          if (!count && k !== 'Escape' && k !== 'ArrowLeft') return;
          if (k === 'Escape') {
            if (level.depth) cut(level.depth);
            else finish(null);
          } else if (k === 'Tab') finish(null);
          else if (k === 'ArrowDown') mark(level, level.rows[(i + 1) % count]);
          else if (k === 'ArrowUp') mark(level, level.rows[i <= 0 ? count - 1 : i - 1]);
          else if (k === 'Home') mark(level, level.rows[0]);
          else if (k === 'End') mark(level, level.rows[count - 1]);
          else if (k === 'ArrowLeft') {
            if (level.depth) cut(level.depth);
          } else if (k === 'ArrowRight') {
            if (level.at?.item.submenu) enter(level, level.at, true);
          } else if (k === 'Enter' || k === ' ') {
            if (level.at) choose(level, level.at);
          } else if (k.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
            const now = performance.now();
            typed = (now - typedAt < 800 ? typed : '') + k.toLowerCase();
            typedAt = now;
            const start = typed.length > 1 ? Math.max(i, 0) : i + 1,
              order = [...level.rows.slice(start), ...level.rows.slice(0, start)];
            const hit = order.find((r) => r.item.label.trim().toLowerCase().startsWith(typed));
            if (hit) mark(level, hit);
          }
        },
        on
      );
    });
  }
  const mine = async (items, at) => {
    const ok =
      document.documentElement.hasAttribute('data-kick75') &&
      at &&
      Number.isFinite(at.x) &&
      Number.isFinite(at.y) &&
      plain(items);
    if (!ok) {
      passed++;
      return native(items, at);
    }
    try {
      shown++;
      return await show(items, at);
    } catch {
      close?.(null);
      return native(items, at);
    }
  };
  window.showNativeContextMenu = mine;
  window[key] = {
    version: 1,
    health: () => shown + '/' + passed,
    dispose() {
      close?.(null);
      if (window.showNativeContextMenu === mine) window.showNativeContextMenu = native;
      delete window[key];
    },
  };
}
