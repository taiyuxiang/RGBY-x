// No changes to the app's assets, avatar src, labels, DOM structure or click targets.
function followAgentDots() {
  const key = Symbol.for('rgby.current.agent-dots'),
    attr = 'data-k75-agent-dot';
  const active = window[key];
  if (active?.version === 13) {
    active.refresh();
    return;
  }
  active?.dispose();
  if (!document.body || !window.MutationObserver) return;
  // Local Codex agent art in dark/light pairs. Do not style arbitrary icons or user avatars.
  const art =
    'be806a0053d6 fd96d7a57ebf fbade9c51600 fbcdeca6d0ad be97c010a322 6cc4ce064b83 9575438397a4 eebbd47bda7b cfb2ed7d2387 311c53375160 1000c8981120 a4c3ce2cb480 789d8a305e3d a07835152d28 9bd23e610bec 3670796a1c69 ca2878fb16f6 5ffb7eba5ce3 4ae14032b3d6 165501485a75 93aecf69dfcd 72aea1af296b 81c89f374c47 7035bcea2cd6 aa6b4febb20c 2beff07ab6ca ccf81e82dd70 7ec19c96824f 2cca1967738a 188eecd4c77c 1b6b32da822e 539013c70ba8 a394c0c3b021 09938f40f64c 9e347e9ecef0 5ccbb2046745 f014accb99fb bd8bcbfccc38 3305cca5a1bc 75bb565ee44d 55a27f7d86e2 4f4cecd5d8cf 25344decb8e4 cfd4fccb2ac2 1913394012e2 e00741b67305 282e0efbd592 99aa4c8c65ae 8ef4212bd2ac 6d7f59c3da9b bc7d9a1136fe 0f4f0db9f414 bba986bb0d28 f5f6e7a429f1 6905b9349ca4 e1b3ff323f5f'.split(
      ' '
    );
  const variants = new Set(art);
  const known = new Map(),
    pending = new Set();
  const number = (value) => {
    if (typeof value !== 'string' || value.length > 180) return;
    const leaf = value.startsWith('/') ? value.split('/').at(-1) : value;
    const match = leaf
      .normalize('NFKC')
      .match(/(?:^|[/@\s:：("「“])(?:agent|子智能体|智能体|代理)[\s_#-]*0*([1-9]\d{0,6})(?![\w])/i);
    if (match) return Number(match[1]);
  };
  function isAgent(img) {
    const src = img.getAttribute('src');
    if (!src || src.length > 280) return;
    const match = src.match(/(?:^|\/)assets\/([0-9a-f]{12})\.svg(?:[?#].*)?$/);
    if (!match || !variants.has(match[1])) return;
    try {
      return new URL(src, document.baseURI).protocol === 'app:';
    } catch {}
  }
  function recordNumber(x) {
    const spawn = (x?.thread?.source ?? x?.source)?.subAgent?.thread_spawn;
    return (
      number(x?.displayName) ??
      number(x?.label) ??
      number(x?.agentNickname) ??
      number(x?.agentPath) ??
      number(x?.thread?.agentNickname) ??
      number(x?.thread?.agentPath) ??
      number(spawn?.agent_nickname) ??
      number(spawn?.agent_path)
    );
  }
  // A collapsed group has no label on its images. Its rendered row props
  // carry the same conversation ID as the icon's seed. Only read display
  // metadata, never inspect messages or mutate React's data.
  function identity(img) {
    let seed, n;
    const handle = Object.keys(img).find((k) => k.startsWith('__reactFiber$'));
    let host = handle && img[handle];
    if (host?.alternate) {
      let root = host;
      while (root.return) root = root.return;
      if (root.stateNode?.current && root.stateNode.current !== root) host = host.alternate;
    }
    let node = host?.return;
    for (let depth = 0; node && depth < 26; depth++, node = node.return) {
      const p = node.memoizedProps;
      if (!p) continue;
      if (!seed) {
        if (typeof p.seed === 'string' && p.seed.length <= 180) {
          seed = p.seed;
          n = number(seed);
          if (n) break;
        }
        continue;
      }
      function match(x) {
        if (!x || typeof x !== 'object') return;
        if ([x.agentThreadId, x.threadId, x.conversationId, x.seed, x.id].includes(seed))
          return recordNumber(x);
      }
      n = match(p.item) ?? match(p.row) ?? match(p.backgroundAgent) ?? match(p);
      if (n) break;
      for (const list of [p.backgroundAgents, p.entries, p.rows, p.items]) {
        if (!Array.isArray(list)) continue;
        for (const x of list) {
          n = match(x);
          if (!n && Array.isArray(x?.receiverThreads)) {
            for (const t of x.receiverThreads) if ((n = match(t))) break;
          }
          if (n) break;
        }
        if (n) break;
      }
      if (n) break;
    }
    // Fallback for labeled buttons and rows, including adjacent text-only labels.
    if (!n) {
      const button = img.closest('button,[role="button"],[data-testid="subagent-activity-row"]');
      const label = button?.getAttribute('aria-label');
      if (label && !/(?:agent|智能体|代理)[\s_#-]*\d+.*(?:agent|智能体|代理)[\s_#-]*\d+/i.test(label))
        n = number(label);
      const next = img.nextSibling;
      if (!n && next && (next.nodeType === 3 || next.childElementCount === 0)) n = number(next.textContent);
    }
    return { seed, n };
  }
  const ink = '--k75-agent-ink',
    cache = new Map();
  const opaque = window.matchMedia?.(
    '(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)'
  );
  // Only an opaque six-digit theme color can enter the local SVG.
  function inputFill() {
    const token = getComputedStyle(document.documentElement).getPropertyValue('--k-input').trim();
    return /^#[0-9a-f]{6}$/i.test(token) ? token.toLowerCase() : '#363636';
  }
  let fill = inputFill();
  // Symmetric edge light, scaled to the rendered glyph. The circle stays flat.
  function uniformGel(glyph, fontSize) {
    const scale = (fontSize / 91) * 1.107;
    const width = (w) => Number((w * scale).toFixed(4));
    const light = (w, alpha) =>
      '<use href="#n" stroke-width="' + width(w) + '" stroke-opacity="' + alpha + '"/>';
    return (
      '<defs>' +
      glyph +
      '<clipPath id="inside"><use href="#n"/></clipPath></defs>' +
      '<use href="#n" fill="#f9fafc" fill-opacity="0.387" stroke="#ebf0f7" stroke-width="' +
      width(1.14) +
      '" stroke-opacity=".36" stroke-linejoin="round"/>' +
      '<g clip-path="url(#inside)" fill="none" stroke="#f6f9ff" stroke-linejoin="round">' +
      light(4.6, 0.088) +
      light(2.45, 0.142) +
      light(1.22, 0.224) +
      '</g>'
    );
  }
  function artwork(digits) {
    if (cache.has(digits)) return cache.get(digits);
    // A badge is an isolated SVG image: use the packaged JetBrains Mono outlines.
    const count = /^[1-9][0-9]{0,6}$/.test(digits) ? digits.length : 0;
    const size = !count ? 80 : count === 1 ? 83 : count === 2 ? 59 : 118 / count;
    const scale = size / 1000;
    const glyph = '<g id="n">' + [...(count ? digits : '∙')].map((char, i) => {
      const [x, y, path] = badgePaths[char];
      const at = (i - (Math.max(1, count) - 1) / 2) * 600 * scale;
      return '<path transform="translate(' + (at - x * scale) + ' ' + y * scale +
        ') scale(' + scale + ' ' + (-scale) + ')" d="' + path + '"/>';
    }).join('') + '</g>';
    const paint =
      !count || opaque?.matches
        ? `<g fill="${count ? 'white' : '#a1a1a1'}">${glyph}</g>`
        : uniformGel(glyph, Number(size.toFixed(2)));
    const base = count ? `<circle r="46" fill="${fill}"/>` : '';
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-50 -50 100 100">' + base + paint + '</svg>';
    const value = 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
    if (cache.size >= 128) cache.delete(cache.keys().next().value);
    cache.set(digits, value);
    return value;
  }
  function badge(img, id) {
    // Art variants repeat. Never invent a number for an unresolved seed.
    const digits = String(id ?? ''),
      value = artwork(digits);
    if (img.getAttribute(attr) !== digits) img.setAttribute(attr, digits);
    if (img.style.getPropertyValue(ink) !== value) img.style.setProperty(ink, value);
  }
  function reset(img) {
    img.removeAttribute(attr);
    img.style.removeProperty(ink);
  }
  function paint(batch) {
    let changed = false;
    for (const img of batch) {
      if (!img.isConnected) continue;
      if (!isAgent(img)) {
        if (img.hasAttribute(attr)) reset(img);
        continue;
      }
      const { seed, n } = identity(img);
      if (seed && n && known.get(seed) !== n) {
        if (known.size >= 512) known.delete(known.keys().next().value);
        known.set(seed, n);
        changed = true;
      }
      badge(img, n ?? known.get(seed));
    }
    // A named row can mount after an unlabeled summary.
    if (changed)
      for (const img of document.querySelectorAll('img[' + attr + ']')) {
        const { seed, n } = identity(img);
        const id = !n && known.get(seed);
        if (id) badge(img, id);
      }
  }
  function collect(el) {
    if (el.nodeType !== 1) return;
    if (el.localName === 'img') pending.add(el);
    else if (el.childElementCount) for (const img of el.querySelectorAll('img')) pending.add(img);
  }
  const observer = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'attributes') {
        if (r.attributeName === 'src' || r.target.matches('button,[role="button"]')) collect(r.target);
        continue;
      }
      if (r.type === 'childList') for (const child of r.addedNodes) collect(child);
      const el = r.type === 'characterData' ? r.target.parentElement : r.target;
      const sibling = el?.previousElementSibling;
      if (sibling?.localName === 'img' && sibling.hasAttribute(attr)) pending.add(sibling);
      if (el?.firstElementChild?.localName === 'img' && el.firstElementChild.hasAttribute(attr))
        pending.add(el.firstElementChild);
    }
    if (pending.size) {
      paint(pending);
      pending.clear();
    }
  });
  const refresh = () => {
    const next = inputFill();
    if (next !== fill) {
      fill = next;
      cache.clear();
    }
    paint(document.images);
  };
  const repaint = () => {
    cache.clear();
    refresh();
  };
  window[key] = {
    version: 13,
    refresh,
    dispose() {
      observer.disconnect();
      pending.clear();
      known.clear();
      cache.clear();
      opaque?.removeEventListener('change', repaint);
      for (const img of document.querySelectorAll('img[' + attr + ']')) reset(img);
      delete window[key];
    },
  };
  refresh();
  opaque?.addEventListener('change', repaint);
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['src', 'aria-label'],
  });
}
