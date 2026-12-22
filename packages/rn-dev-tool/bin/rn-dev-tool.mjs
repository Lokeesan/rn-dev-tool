#!/usr/bin/env node
// rn-dev-tool: starts the dashboard (prebuilt Next.js server in ../dashboard) and,
// inside it, the receiver that React Native apps connect to. Opens the browser.
//
//   npx rn-dev-tool [--port 8098] [--receiver-port 8099] [--metro-url http://localhost:8081] [--no-open]

import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const pkgDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const server = join(pkgDir, 'dashboard', 'server.js');
const { version } = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));

function parseArgs(argv) {
  const opts = { port: 8098, receiverPort: 8099, metroUrl: undefined, open: true, quiet: false, parentPid: 0 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--port' || a === '-p') opts.port = Number(next());
    else if (a === '--receiver-port') opts.receiverPort = Number(next());
    else if (a === '--metro-url') opts.metroUrl = next();
    else if (a === '--no-open') opts.open = false;
    else if (a === '--quiet') opts.quiet = true;
    else if (a === '--parent-pid') opts.parentPid = Number(next()); // used by the Metro integration
    else if (a === '--version' || a === '-v') { console.log(version); process.exit(0); }
    else if (a === '--help' || a === '-h') {
      console.log(`rn-dev-tool ${version}

Usage: rn-dev-tool [options]

  --port, -p <n>         Dashboard port (default 8098)
  --receiver-port <n>    Port the RN app connects to (default 8099)
  --metro-url <url>      Metro server (default http://localhost:8081)
  --no-open              Don't open the browser
  --quiet                Only print errors`);
      process.exit(0);
    }
  }
  if (process.env.RN_DEVTOOL_PORT) opts.port = Number(process.env.RN_DEVTOOL_PORT);
  if (process.env.RN_DEVTOOL_RECEIVER_PORT) opts.receiverPort = Number(process.env.RN_DEVTOOL_RECEIVER_PORT);
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const url = `http://localhost:${opts.port}`;
const log = (...a) => { if (!opts.quiet) console.log('[rn-dev-tool]', ...a); };

async function isUp() {
  try {
    const res = await fetch(`${url}/api/rn-devices`, { signal: AbortSignal.timeout(1000) });
    return res.status < 500 || res.status === 503;
  } catch {
    return false;
  }
}

function openBrowser() {
  if (!opts.open) return;
  const [cmd, args] =
    process.platform === 'darwin' ? ['open', [url]]
    : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]]
    : ['xdg-open', [url]];
  try {
    spawn(cmd, args, { stdio: 'ignore', detached: true }).unref();
  } catch {
    /* no browser available: the URL is printed anyway */
  }
}

if (!existsSync(server)) {
  console.error(`[rn-dev-tool] Dashboard build not found at ${server}.
This happens when the package is used from source. Build it with:
  npm run build:dashboard   (inside packages/rn-dev-tool)`);
  process.exit(1);
}

if (await isUp()) {
  log(`dashboard already running at ${url}`);
  openBrowser();
  process.exit(0);
}

const child = spawn(process.execPath, [server], {
  cwd: dirname(server),
  stdio: opts.quiet ? ['ignore', 'ignore', 'inherit'] : 'inherit',
  env: {
    ...process.env,
    NODE_ENV: 'production',
    PORT: String(opts.port),
    HOSTNAME: '127.0.0.1', // dashboard UI: this machine only
    RN_DEVTOOL_RECEIVER_PORT: String(opts.receiverPort), // receiver: 0.0.0.0 so devices can reach it
    ...(opts.metroUrl ? { METRO_URL: opts.metroUrl } : {}),
    NEXT_TELEMETRY_DISABLED: '1',
  },
});

const childAlive = () => child.exitCode === null && child.signalCode === null;
const kill = (sig) => { if (childAlive()) { try { child.kill(sig); } catch { /* already gone */ } } };

// The server ignores SIGTERM while an app or browser is still connected (open WebSocket /
// event stream), which left it holding the receiver port after Metro stopped. Ask nicely,
// then force-kill after a short grace period so the ports are always freed.
let stopping = false;
function shutdown(code) {
  if (stopping) return;
  stopping = true;
  kill('SIGTERM');
  if (!childAlive()) process.exit(code);
  const force = setTimeout(() => { kill('SIGKILL'); process.exit(code); }, 1500);
  child.once('exit', () => { clearTimeout(force); process.exit(code); });
}
const stop = () => shutdown(0);

process.on('SIGINT', () => shutdown(130));
process.on('SIGTERM', () => shutdown(143));
process.on('SIGHUP', () => shutdown(129));
process.on('exit', () => kill('SIGKILL')); // last resort: never leave the server behind
child.on('exit', (code) => process.exit(code ?? 0));

// Started by Metro: stop when Metro is gone, even if it was killed without cleanup.
if (opts.parentPid) {
  setInterval(() => {
    try {
      process.kill(opts.parentPid, 0);
    } catch {
      stop();
      process.exit(0);
    }
  }, 2000).unref();
}

for (let i = 0; i < 100; i++) {
  if (await isUp()) {
    log(`dashboard: ${url}   app connects to ws://<this machine>:${opts.receiverPort}/app`);
    openBrowser();
    break;
  }
  await new Promise((r) => setTimeout(r, 200));
}
