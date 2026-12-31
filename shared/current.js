// RGBY-x — __NAME__ Current • __VERSION__. Run the same snippet again to remove it.
(() => {
  'use strict';
  const options = {
    syncWindows: true,          // Same-origin row digests only. Disable for window-local colors.
    quietPermissionLabel: true, // Compact the matching label only. Never change permissions.
    /*__OPTIONS__*/
  };
  const app = '__APP__';
  const codex = app === 'codex';
  const hosts = codex ? ['app://-'] :
    ['https://claude.ai', 'https://app.claude.ai', 'https://claude.com', 'app://localhost'];
  if (window !== window.top || !document.body || !hosts.includes(location.protocol + '//' + location.host)
      || /^\/(?:login|auth|oauth|settings|sign-in|signup|billing)(?:[/?#]|$)/i.test(location.pathname)) {
    return 'RGBY-x: select the main chat window.';
  }
  const key = Symbol.for('rgby.public.' + app);
  if (typeof window[key] === 'function') {
    window[key]();
    return 'RGBY-x: removed.';
  }
  const root = document.documentElement;
  const marker = codex ? 'data-kick75' : 'data-k75';
  if (root.hasAttribute(marker)) return 'RGBY-x: remove the previous theme first.';
  const shell = codex ? '[data-app-shell-frame],[data-composer-body],[data-codex-composer-root],[data-turn-transcript]'
    : '[data-cds-part="composer-card"],[data-epitaxy-chat-column],[data-app-frame-sidebar],[data-testid="code-prompt-input"],[data-testid="chat-input"],[data-message-box],[data-composer-editor]';
  if (!document.querySelector(shell)) return 'RGBY-x: open a chat first.';
  if (!window.CSSStyleSheet?.prototype.replaceSync || !document.adoptedStyleSheets)
    return 'RGBY-x: this window does not support constructed stylesheets.';
  const cleanups = [];
  const sheet = new CSSStyleSheet();
  let disposed = false;
  function teardown() {
    if (disposed) return;
    disposed = true;
    for (const dispose of cleanups.reverse()) {
      try { dispose(); } catch { /* Restore the other independent components. */ }
    }
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(item => item !== sheet);
    root.removeAttribute(marker);
    if (window[key] === teardown) delete window[key];
  }
  /*__COMPONENTS__*/
  try {
    cleanups.push(installThemeFonts());
    sheet.replaceSync('__CURRENT_CSS__');
    if (!sheet.cssRules.length) throw Error('RGBY-x: empty stylesheet.');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    root.setAttribute(marker, codex ? '' : 'clay');
    startCurrent();
    window[key] = teardown;
  } catch (error) {
    teardown();
    throw error;
  }
  return 'RGBY-x: applied. Run this snippet again to remove it.';
})();
