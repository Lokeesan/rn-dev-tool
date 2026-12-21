// Metro integration: starts the rn-devtool dashboard when Metro starts.
//
//   // metro.config.js
//   const { withRnDevtool } = require('rn-devtool-bridge/metro');
//   module.exports = withRnDevtool(config);            // config from getDefaultConfig(...)
//
// It only starts for commands that run the dev server (react-native start, expo start,
// expo run:ios / run:android), never for `react-native bundle`, `expo export` or CI.
// RN_DEVTOOL=0 turns it off, RN_DEVTOOL=1 forces it on.

const { spawn } = require('node:child_process');
const path = require('node:path');

const DEV_SERVER_COMMANDS = ['start', 'run:ios', 'run:android', 'run-ios', 'run-android'];
const STARTED = Symbol.for('rn-devtool-bridge.metro.started');

function shouldStart() {
  if (process.env.RN_DEVTOOL === '0' || process.env.RN_DEVTOOL === 'false') return false;
  if (process.env.RN_DEVTOOL === '1' || process.env.RN_DEVTOOL === 'true') return true;
  if (process.env.CI) return false;
  if (process.env.NODE_ENV === 'production') return false;
  const args = process.argv.slice(2);
  return args.some((a) => DEV_SERVER_COMMANDS.includes(a));
}

/**
 * @param {object} config Metro config
 * @param {{ port?: number, receiverPort?: number, open?: boolean, enabled?: boolean }} [options]
 */
function withRnDevtool(config, options = {}) {
  if (options.enabled === false || globalThis[STARTED] || !shouldStart()) return config;
  globalThis[STARTED] = true;

  const metroPort = (config && config.server && config.server.port) || Number(process.env.RCT_METRO_PORT) || 8081;
  const args = [
    path.join(__dirname, 'bin', 'rn-devtool.mjs'),
    '--quiet',
    '--metro-url', `http://localhost:${metroPort}`,
    '--parent-pid', String(process.pid),
  ];
  if (options.port) args.push('--port', String(options.port));
  if (options.receiverPort) args.push('--receiver-port', String(options.receiverPort));
  if (options.open === false) args.push('--no-open');

  try {
    // stdout ignored so Metro's terminal UI stays clean; errors still show.
    const child = spawn(process.execPath, args, { stdio: ['ignore', 'ignore', 'inherit'], env: process.env });
    // Metro's own Ctrl+C reaches the dashboard too (same process group). For any other
    // exit, kill it here; and the CLI watches --parent-pid in case Metro is killed hard.
    process.on('exit', () => { try { child.kill('SIGTERM'); } catch {} });
    console.log(`[rn-devtool] dashboard: http://localhost:${options.port || 8098}`);
  } catch (err) {
    console.warn('[rn-devtool] could not start the dashboard:', err && err.message);
  }
  return config;
}

module.exports = { withRnDevtool };
