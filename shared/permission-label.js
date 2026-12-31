// Optional visual abbreviation only. Keep the original button, icon, focus and accessible text.
function quietPermissions(codex) {
  const selector = codex
    ? 'button[data-composer-navigation-target="permissions"]'
    : '[data-testid="composer-mode-chip"]';
  const marker = 'data-rgby-quiet-label',
    marked = new Set();
  function update(el) {
    const name = codex ? el.querySelector('[data-tooltip-overflow-target],.truncate') : el.firstElementChild;
    const enabled =
      el.matches(selector) &&
      el.isConnected &&
      !el.closest('[role=dialog],[role=alert],[role=menu]') &&
      name &&
      !name.matches('button,svg,[role=button]') &&
      !name.querySelector('button,svg,[role=button]') &&
      (codex ? /^(完全访问|完整访问权限|Full access)$/i : /^(跳过权限确认|Bypass permissions)$/i).test(
        name.textContent.trim()
      );
    if (enabled && !name.hasAttribute(marker)) {
      name.setAttribute(marker, '');
      marked.add(name);
    }
    for (const item of marked) {
      if (!item.isConnected || !item.closest(selector) || (el.contains(item) && (item !== name || !enabled))) {
        item.removeAttribute(marker);
        marked.delete(item);
      }
    }
  }
  const watch = new MutationObserver(records => {
    const changed = new Set();
    for (const record of records) {
      const n = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      if (!n) continue;
      const current = n.closest(selector);
      if (current) changed.add(current);
      for (const el of record.addedNodes)
        if (el.nodeType === 1) {
          if (el.matches(selector)) changed.add(el);
          if (el.childElementCount) el.querySelectorAll(selector).forEach(x => changed.add(x));
        }
    }
    changed.forEach(update);
    for (const el of marked)
      if (!el.isConnected || !el.closest(selector)) {
        el.removeAttribute(marker);
        marked.delete(el);
      }
  });
  document.querySelectorAll(selector).forEach(update);
  watch.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['data-testid', 'data-composer-navigation-target'],
  });
  return () => {
    watch.disconnect();
    for (const label of marked) label.removeAttribute(marker);
    marked.clear();
  };
}
