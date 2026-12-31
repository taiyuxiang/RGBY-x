// Windows companion. Only a newly launched, verified package child; never a TCP debug port.
// The only page code is the local theme and (when requested) the optional pairing UI.
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { StringDecoder } from 'node:string_decoder';

const folder = path.dirname(fileURLToPath(import.meta.url));
const clients = new Set(['Codex', 'Claude', 'Sogou']);
const modes = new Set(['--theme', '--personal', '--current', '--services', '--check']);
const hosts = {
  Codex: ['app://-'],
  Claude: ['https://claude.ai', 'https://app.claude.ai', 'https://claude.com', 'app://localhost'],
};

export function options(argv) {
  const [client, ...flags] = argv;
  if (
    flags.filter(f => ['--personal', '--theme', '--current'].includes(f)).length > 1 ||
    !clients.has(client) ||
    flags.some(flag => !modes.has(flag)) ||
    (client === 'Sogou' && flags.some(flag => flag !== '--check'))
  )
    throw Error('Use Codex, Claude or Sogou and documented options.');
  return {
    client,
    theme: flags.some(f => f !== '--check'),
    current: flags.includes('--current'),
    personal: flags.includes('--personal'),
    services: flags.includes('--services'),
    check: flags.includes('--check'),
  };
}
export function accepts(client, target) {
  if (!Object.hasOwn(hosts, client) || target?.type !== 'page' || !/^[0-9a-f-]{10,64}$/i.test(target.targetId))
    return false;
  try {
    const u = new URL(target.url);
    if (u.username || u.password || !hosts[client].includes(u.protocol + '//' + u.host)) return false;
    return !/^\/(?:login|auth|oauth|settings|sign-in|signup|billing)(?:[/?#]|$)/i.test(u.pathname);
  } catch {
    return false;
  }
}
function cleanEnv() {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      ([k]) => !/^(?:RGBY_.*|NODE_OPTIONS|NODE_PATH|ELECTRON_RUN_AS_NODE|ELECTRON_NO_ATTACH_CONSOLE)$/i.test(k)
    )
  );
}
function registration(client) {
  if (process.platform !== 'win32')
    throw Error('Use a signed Windows installation, or run the portable snippet manually.');
  const ps = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return JSON.parse(
    execFileSync(
      ps,
      ['-NoProfile', '-NonInteractive', '-File', path.join(folder, 'Check-Desktop.ps1'), '-Client', client],
      {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 18000,
        env: { ...cleanEnv(), PSModulePath: path.join(path.dirname(ps), 'Modules') },
      }
    )
  );
}
function readAsset(client, suffix = '') {
  const code = readFileSync(path.join(folder, '..', 'RGBY-' + client + suffix + '.js'), 'utf8');
  if (!code.startsWith('// RGBY-x') || !code.split('\n', 1)[0].includes('1.4.1'))
    throw Error('Use the matching, extracted RGBY-x package.');
  return code;
}
export function themeSource(opt) {
  if (!Object.hasOwn(hosts, opt.client)) throw Error('Unknown client.');
  const offline = readAsset(opt.client, opt.current ? '-Current' : opt.personal ? '-Personal' : '');
  const name = opt.client.toLowerCase();
  const extra = opt.services ? readAsset(opt.client, '-Services') : '';
  const ready = 'rgby.launch.' + name;
  const cssSelector =
    opt.client === 'Codex'
      ? '[data-composer-body],[data-codex-composer-root],[data-app-shell-frame]'
      : '[data-cds-part="composer-card"],[data-message-box],[data-testid="chat-input"],[data-testid="code-prompt-input"],[data-app-frame-sidebar]';
  // Readiness only. Do not return the page, chat text, form values or cookies to the host.
  return (
    '(()=>{if(window!==top||!document.body||!' +
    JSON.stringify(hosts[opt.client]) +
    '.includes(location.protocol+"//"+location.host))return false;' +
    'const key=Symbol.for(' +
    JSON.stringify(ready) +
    ');if(window[key])return true;' +
    'if(/^\\/(?:login|auth|oauth|settings|sign-in|signup|billing)(?:[/?#]|$)/i.test(location.pathname))return false;' +
    'if(!document.querySelector(' +
    JSON.stringify(cssSelector) +
    '))return false;' +
    'const theme=Symbol.for(' +
    JSON.stringify('rgby.public.' + name) +
    ');if(!window[theme]){\n' +
    offline +
    '\n}' +
    'if(!window[theme])return false;' +
    (extra
      ? 'if(!window[Symbol.for(' + JSON.stringify('rgby.services.' + name) + ')]){\n' + extra + '\n}'
      : '') +
    (extra ? 'if(!window[Symbol.for(' + JSON.stringify('rgby.services.' + name) + ')])return false;' : '') +
    'window[key]=true;return true})()'
  );
}

async function host(child, opt, expression) {
  const [outgoing, incoming] = child.stdio.slice(3);
  const decoder = new StringDecoder('utf8'),
    waiting = new Map(),
    pages = new Map();
  // Once mounted, send a tiny readiness check, not the entire source every few seconds.
  const ready = 'window[Symbol.for(' + JSON.stringify('rgby.launch.' + opt.client.toLowerCase()) + ')]===true';
  let seq = 0,
    raw = '',
    closed = false,
    last = false,
    busy = false;
  function shutdown() {
    if (closed) return;
    closed = true;
    for (const fn of waiting.values()) fn(null);
    waiting.clear();
    pages.clear();
    outgoing.destroy();
    incoming.destroy();
    child.unref();
  }
  child.once('exit', shutdown);
  child.once('error', shutdown);
  incoming.on('end', shutdown).on('error', shutdown);
  outgoing.on('error', shutdown);
  incoming.on('data', data => {
    const parts = (raw + decoder.write(data)).split('\0');
    raw = parts.pop();
    if (raw.length > 2097152) return shutdown();
    for (const frame of parts) {
      if (!frame) continue;
      let msg;
      try {
        msg = JSON.parse(frame);
      } catch {
        continue;
      }
      if (msg.id) waiting.get(msg.id)?.(msg.result ?? null);
      else if (msg.method === 'Target.detachedFromTarget') {
        for (const [id, sid] of pages) if (sid === msg.params?.sessionId) pages.delete(id);
      }
    }
  });
  function call(method, params, sessionId) {
    if (closed) return Promise.resolve(null);
    return new Promise(resolve => {
      const id = ++seq;
      const timeout = setTimeout(() => waiting.get(id)?.(null), 4500);
      waiting.set(id, data => {
        clearTimeout(timeout);
        waiting.delete(id);
        resolve(data);
      });
      outgoing.write(JSON.stringify({ id, method, params, sessionId }) + '\0');
    });
  }
  async function update() {
    if (closed || busy) return;
    busy = true;
    try {
      const targets = await call('Target.getTargets', { filter: [{ type: 'page' }, { exclude: true }] });
      if (!targets?.targetInfos) return;
      const current = new Set(targets.targetInfos.filter(t => accepts(opt.client, t)).map(t => t.targetId));
      for (const [id, sessionId] of pages)
        if (!current.has(id)) {
          pages.delete(id);
          await call('Target.detachFromTarget', { sessionId });
        }
      for (const id of current) {
        if (closed) return;
        let sessionId = pages.get(id);
        if (!sessionId) {
          sessionId = (await call('Target.attachToTarget', { targetId: id, flatten: true }))?.sessionId;
          if (!sessionId) continue;
          pages.set(id, sessionId);
        }
        const present = await call(
          'Runtime.evaluate',
          { expression: ready, returnByValue: true, silent: true },
          sessionId
        );
        if (!present) {
          pages.delete(id);
          continue;
        }
        if (present.result?.value === true) continue;
        const applied = await call(
          'Runtime.evaluate',
          { expression, returnByValue: true, silent: true },
          sessionId
        );
        if (applied?.result?.value === true && !last) {
          last = true;
          console.log('RGBY-x: theme attached.');
        }
      }
    } finally {
      busy = false;
    }
  }
  const timer = setInterval(update, 3500);
  const fallback = setTimeout(() => {
    if (!last) {
      console.warn(
        'No supported theme session confirmed. Use the reviewed snippet if your client supports it.'
      );
      shutdown();
    }
  }, 32000);
  const finish = () => {
    clearInterval(timer);
    clearTimeout(fallback);
    shutdown();
  };
  child.once('exit', finish);
  child.once('error', finish);
  incoming.once('close', finish);
  process.once('SIGINT', finish);
  await update();
}

export async function main(argv) {
  const opt = options(argv);
  const info = registration(opt.client);
  if (info.client !== opt.client || !path.isAbsolute(info.entry))
    throw Error('Invalid registered application.');
  if (opt.check) {
    if (opt.theme) themeSource(opt);
    console.log(
      'Verified ' + opt.client + '; ' + (opt.theme ? 'matching theme assets found.' : 'registration OK.')
    );
    return;
  }
  const env = cleanEnv();
  if (opt.client === 'Sogou') {
    console.log('Shortcuts > Services while typing > Toolbox. Use Backspace to clear only that binding.');
    spawn(info.entry, ['-page=confignormal'], { env, stdio: 'ignore', cwd: path.dirname(info.entry) }).unref();
    return;
  }
  if (!opt.theme) {
    spawn(path.join(process.env.SystemRoot, 'explorer.exe'), ['shell:AppsFolder\\' + info.registered], {
      env,
      stdio: 'ignore',
    }).unref();
    return;
  }
  if (info.elevated || info.running)
    throw Error(
      'Use a regular terminal after closing the selected client normally. No active session was changed.'
    );
  const code = themeSource(opt);
  console.log('RGBY-x: starting ' + opt.client + ' with a private, child-only theme channel.');
  const child = spawn(info.entry, ['--remote-debugging-pipe'], {
    env,
    cwd: path.dirname(info.image),
    stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'],
  });
  child.once('error', () => {
    console.error('Desktop unavailable.');
    process.exitCode = 1;
  });
  await host(child, opt, code);
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch(e => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
