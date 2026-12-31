// Opt-in. Each origin and client has its own room. Only one-way digests leave this window.
// Digests are linkable, not anonymous. Ignore stale messages and expire vanished tabs.
function openWindowPalette(client, repaint) {
  if (!window.BroadcastChannel || !window.crypto?.subtle || !window.TextEncoder || !crypto.randomUUID)
    return null;
  let channel;
  try {
    channel = new BroadcastChannel('rgby-x.v2.' + client);
  } catch {
    return null;
  }
  const id = crypto.randomUUID(),
    encoder = new TextEncoder();
  const digests = new Map(),
    others = new Map();
  let head = null,
    open = null,
    turn = 0,
    pending = null,
    disposed = false;
  let version = 0,
    announced = false;
  function hash(key) {
    if (typeof key !== 'string') return Promise.resolve(null);
    let cached = digests.get(key);
    if (cached) return cached.promise;
    const item = { value: null };
    item.promise = crypto.subtle
      .digest('SHA-256', encoder.encode(client + ':' + key))
      .then(buf => {
        const hex = Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
        if (!disposed && digests.get(key) === item) {
          item.value = hex;
          if (others.size) repaint();
        }
        return hex;
      })
      .catch(() => null);
    digests.set(key, item);
    return item.promise;
  }
  async function send(hello) {
    const seq = ++version;
    const [active, top] = await Promise.all([hash(open), hash(head)]);
    if (disposed || seq !== version) return;
    channel.postMessage({ id, active, top, turn, hello: hello || !announced });
    announced = true;
  }
  const valid = value => value === null || (typeof value === 'string' && /^[a-f0-9]{64}$/.test(value));
  channel.onmessage = ({ data: m }) => {
    if (disposed || !m || typeof m.id !== 'string' || m.id === id || m.id.length > 64) return;
    if (m.closed) {
      if (others.delete(m.id)) repaint();
      return;
    }
    if (!valid(m.active) || !valid(m.top) || !Number.isSafeInteger(m.turn) || m.turn < 0) return;
    if (others.size > 128 && !others.has(m.id)) return;
    others.set(m.id, { active: m.active, seen: Date.now() });
    if (m.turn > turn) {
      turn = m.turn;
      pending = m.top === digests.get(head)?.value ? null : m.top;
    }
    if (m.hello) send(false);
    repaint();
  };
  const timer = setInterval(() => {
    for (const [peer, state] of others)
      if (Date.now() - state.seen > 90000) {
        others.delete(peer);
        repaint();
      }
    send(false);
  }, 30000);
  const leave = () => {
    if (!disposed) channel.postMessage({ id, closed: true });
  };
  const resume = () => {
    if (!disposed) send(true);
  };
  window.addEventListener('pagehide', leave);
  window.addEventListener('pageshow', resume);
  return {
    update(first, active, promoted, keys) {
      const current = new Set(keys.filter(k => typeof k === 'string'));
      for (const k of digests.keys()) if (!current.has(k)) digests.delete(k);
      for (const k of current) hash(k);
      const changed = first !== head || active !== open;
      if (promoted) {
        if (!pending || pending !== digests.get(first)?.value) turn++;
        pending = null;
      }
      head = first;
      open = active;
      if (changed) send(false);
      return turn % 4;
    },
    contains(key) {
      const h = digests.get(key)?.value;
      return !!h && [...others.values()].some(p => p.active === h);
    },
    close() {
      leave();
      disposed = true;
      clearInterval(timer);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('pageshow', resume);
      channel.close();
      others.clear();
      digests.clear();
    },
  };
}
