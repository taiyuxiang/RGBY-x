// native activity and permission labels. Never replace the app's text nodes.
function followLabels() {
  const key = Symbol.for('rgby.current.labels');
  if (window[key] || !document.body || !window.MutationObserver) return;
  const slot = '[data-activity-text-slot]';
  const permission = 'button[data-composer-navigation-target="permissions"]';
  const picker = '[data-model-picker-view-toggle]',
    level = 'data-k75-level-name';
  const words = {
    轻度: 'Low',
    低: 'Low',
    中: 'Medium',
    中等: 'Medium',
    高: 'High',
    极高: 'Extra',
    超高: 'Extra',
  };
  const selector = [slot, permission, picker].join(','),
    thinking = 'data-k75-thinking',
    full = 'data-k75-hide-full';

  // Sidebar collapse/expand can replace the panel without creating a window.
  const panel = 'aside.app-shell-left-panel';
  const mounts = selector + ',' + panel;
  const marked = new Set();
  function letters(label, on) {
    const strip = label.querySelector(':scope > [data-k75-letters]');
    if (!on) {
      strip?.remove();
      return;
    }
    if (strip) return;
    // Decorative only. The original single text node stays accessible and
    // remains the only source of text for the client's own reconciliation.
    const row = document.createElement('span');
    row.setAttribute('aria-hidden', 'true');
    row.setAttribute('data-k75-letters', '');
    for (const char of 'reasoning...') {
      const glyph = document.createElement('span');
      glyph.setAttribute('data-k75-glyph', char);
      glyph.style.setProperty('--k-delay', row.childElementCount * 95 + 'ms');
      row.append(glyph);
    }
    label.append(row);
  }
  function mark(el, name, on) {
    if (name === thinking) letters(el, on);
    if (on === el.hasAttribute(name)) return;
    el.toggleAttribute(name, on);
    if (on) marked.add(el);
    else marked.delete(el);
  }
  function update(el) {
    if (!el?.isConnected) return;
    if (el.matches(picker)) {
      // The level in the opened model menu, in English like the one beside the model.
      for (const label of el.querySelectorAll('[class*="ViewToggleEffortLabel-"]')) {
        const word = label.childElementCount ? undefined : words[label.textContent.trim()];
        if (word) {
          if (label.getAttribute(level) !== word) label.setAttribute(level, word);
          marked.add(label);
        } else if (label.hasAttribute(level)) {
          label.removeAttribute(level);
          marked.delete(label);
        }
      }
      return;
    }
    if (el.matches(permission)) {
      mark(
        el,
        full,
        options.quietPermissionLabel &&
          !!el.closest('[data-codex-composer-root],[data-composer-body]') &&
          el.querySelector('[data-tooltip-overflow-target]')?.textContent.trim() === '完全访问'
      );
      return;
    }
    const live = !!el.closest('[data-live-response-surface]');
    for (const label of el.querySelectorAll('[class*="cadencedShimmer-"],[' + thinking + ']')) {
      const text = label.firstChild;
      mark(
        label,
        thinking,
        live &&
          !label.closest('[data-activity-outgoing],[inert],[aria-hidden="true"]') &&
          text?.nodeType === 3 &&
          text.data === '正在思考' &&
          [...label.childNodes]
            .slice(1)
            .every(
              (n) => n.nodeType === 1 && n.matches('[class*="cadencedShimmerSweep-"],[data-k75-letters]')
            )
      );
    }
  }
  function clear(el) {
    if (el.hasAttribute(thinking)) letters(el, false);
    el.removeAttribute(level);
    el.removeAttribute(thinking);
    el.removeAttribute(full);
    marked.delete(el);
  }
  // Observe text only within the native labels, never in the editor or transcript.
  const watched = new Map();
  function track(el) {
    if (!el.isConnected || el.matches(panel)) return;
    if (!watched.has(el)) {
      const text = new MutationObserver(() => update(el));
      text.observe(el, { subtree: true, characterData: true });
      watched.set(el, text);
    }
    update(el);
  }
  const refresh = () => {
    document.querySelectorAll(mounts).forEach(track);
  };
  const observer = new MutationObserver((records) => {
    const batch = new Set();
    let cleanup = false;
    for (const change of records) {
      const target = change.target;
      if (target.closest?.('.ProseMirror')) continue;
      if (change.removedNodes.length || change.type === 'attributes') cleanup = true;
      const enclosing = target?.closest(selector);
      if (enclosing) batch.add(enclosing);
      for (const node of change.addedNodes)
        if (node.nodeType === 1) {
          if (node.matches(mounts)) batch.add(node);
          if (node.childElementCount) node.querySelectorAll(mounts).forEach((el) => batch.add(el));
        }
    }
    if (cleanup) {
      for (const [el, text] of watched)
        if (!el.isConnected || !el.matches(selector)) {
          text.disconnect();
          watched.delete(el);
        }
      for (const el of marked) if (!el.isConnected || !el.closest(selector)) clear(el);
    }
    batch.forEach(track);
  });
  window[key] = {
    panelMount: true,
    levels: true,
    timed: true,
    refresh,
    dispose() {
      observer.disconnect();

      for (const text of watched.values()) text.disconnect();
      watched.clear();
      for (const el of marked) clear(el);
      delete window[key];
    },
  };
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: [
      'data-activity-text-slot',
      'data-activity-outgoing',
      'data-composer-navigation-target',
      'data-tooltip-overflow-target',
    ],
  });
  refresh();
}
