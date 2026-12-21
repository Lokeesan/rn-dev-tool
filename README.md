# RN DevTool

A local dev tool for React Native apps. Install one package in your app, add a few lines, and a dashboard opens when you start Metro. It shows your API calls (with ready-to-run curl), Redux state, console logs, profiling, deep links and more.

```
React Native app (dev build)                         Your machine
┌──────────────────────────────┐                     ┌────────────────────────────────────────┐
│ createEmitter()              │  WebSocket :8099    │ Dashboard (Next.js, localhost:8098)    │
│  ├ captureNetwork()  ────────┼────────────────────▶│  ├ receiver: keeps events per device   │
│  ├ reduxEnhancer()           │◀──── commands ──────│  ├ Requests, Store, Logs, Profiler...  │
│  └ emit('YOUR_EVENT', …)     │                     │  └ talks to Metro (CDP) on :8081       │
└──────────────────────────────┘                     └────────────────────────────────────────┘
   Metro + withRnDevtool(config) starts the dashboard for you
```

This repo contains:

| Path | What |
|---|---|
| `src/` | The dashboard (Next.js app) |
| `packages/rn-devtool-bridge/` | The npm package your RN app installs: emitter, receiver, Metro plugin, CLI, and a prebuilt copy of the dashboard |

---

## 1. Set up your React Native app

### Install

Until the package is published to npm, build a tarball from this repo and install that:

```sh
# in this repo
cd packages/rn-devtool-bridge
npm install
npm pack                       # builds everything -> rn-devtool-bridge-0.1.0.tgz

# in your RN app
yarn add -D ../rn-devtool/packages/rn-devtool-bridge/rn-devtool-bridge-0.1.0.tgz
# or: npm install -D <path-to>/rn-devtool-bridge-0.1.0.tgz
```

Once published: `yarn add -D rn-devtool-bridge`.

Requirements: Node 18.17+. React Native 0.79+ resolves the package's `exports` out of the box; on older versions add `config.resolver.unstable_enablePackageExports = true` to `metro.config.js`.

### Start the dashboard with Metro

```js
// metro.config.js
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');
const { withRnDevtool } = require('rn-devtool-bridge/metro');

const config = mergeConfig(getDefaultConfig(__dirname), {
  /* your config */
});

module.exports = withRnDevtool(config);
```

Expo: `module.exports = withRnDevtool(getDefaultConfig(__dirname));` with `getDefaultConfig` from `expo/metro-config`.

Now `yarn start`, `npx react-native start`, `npx expo start` or `npx expo run:ios` also start the dashboard and open http://localhost:8098. It stops when Metro stops. It does **not** start for `react-native bundle`, `expo export` or on CI.

Options: `withRnDevtool(config, { port: 8098, receiverPort: 8099, open: true })`. Env: `RN_DEVTOOL=0` turns it off, `RN_DEVTOOL=1` forces it on.

You can also run it by hand: `npx rn-devtool` (see `npx rn-devtool --help`).

### Connect the app

```ts
// src/devtool.ts
import { createEmitter, captureNetwork } from 'rn-devtool-bridge/emitter';

export const devtool = createEmitter({ appName: 'MyApp', appVersion: '1.0.0' });
captureNetwork(devtool); // every axios / fetch call, with curl
```

```js
// index.js: import it first, so capture starts before the first request
import './src/devtool';
```

```ts
// store.ts: Redux state and actions
import { reduxEnhancer } from 'rn-devtool-bridge/emitter';
import { devtool } from './devtool';

export const store = configureStore({
  reducer,
  enhancers: (getDefault) => getDefault().concat(reduxEnhancer(devtool)),
});
```

In release builds (`__DEV__` false) all of this is a no-op: no socket, no patching, no Redux hooks.

You can now remove the old wiring:
- the `debugCurl` axios interceptor (calls and curl are captured automatically), and
- `global.__REDUX_STORE__ = store`.

### Physical devices

The app connects to the same host it loads the JS bundle from, so simulators, emulators and devices on the same Wi-Fi work without config. If an Android device can't connect, run `adb reverse tcp:8099 tcp:8099`. To point it somewhere else: `createEmitter({ appName, host: '192.168.1.20', port: 8099 })`.

---

## 2. Use the dashboard

| Page | What you get |
|---|---|
| **Requests** | Every API call: method, status, path, time, payload, response, and how often each endpoint is called. **Open** loads the call's curl into the curl studio. Secrets are redacted in the table; the curl keeps real values so it can be replayed. |
| **Store** | Current Redux state. Filter by path (`cart.items`), pin paths, auto-refresh. Read from the app through the bridge, or from `global.__REDUX_STORE__` via Metro for apps without the emitter. |
| **logger** | Metro console logs |
| **curls** | Run and edit curl requests |
| **Profiler**, **Deep Link**, **Restart app** | Through Metro's debugger connection |

Several devices can be connected at once; each app launch is its own session. Apps that still log API calls with console groups keep showing up in Requests too.

### Your own events and commands

```ts
type MyEvents = { PAYMENT_STEP: { step: 'card' | 'otp'; amount: number } };
type MyCommands = { CLEAR_CACHE: {} };

const devtool = createEmitter<MyEvents, MyCommands>({ appName: 'MyApp' });
devtool.emit('PAYMENT_STEP', { step: 'otp', amount: 10 }); // type-checked
devtool.onCommand((cmd) => {
  if (cmd.type === 'CLEAR_CACHE') clearCache();
});
```

The dashboard server streams all events to the browser from `GET /api/rn-events` (Server-Sent Events) and sends commands with `POST /api/rn-command` `{ "sessionId": "...", "command": { "type": "CLEAR_CACHE" } }`. See [the package README](packages/rn-devtool-bridge/README.md) for the full API.

### Ports

| Port | Used by | Change with |
|---|---|---|
| 8098 | Dashboard UI (this machine only) | `withRnDevtool(config, { port })`, `--port`, `RN_DEVTOOL_PORT` |
| 8099 | Receiver the app connects to (all network interfaces, so devices can reach it) | `receiverPort` / `--receiver-port` / `RN_DEVTOOL_RECEIVER_PORT`, plus `createEmitter({ port })` in the app |
| 8081 | Metro | read from your Metro config, or `METRO_URL` |

### Privacy

Everything stays on your machine. The emitter does nothing outside `__DEV__`. `authorization`, `cookie`, `set-cookie`, `token`, `password` and similar fields are redacted in captured headers and bodies. Use `captureNetwork(devtool, { curl: 'redacted' })` to redact the curl too, and `reduxEnhancer(devtool, { sanitizeState })` to hide parts of the state.

### Troubleshooting

- **Dashboard doesn't open:** Metro has to be started with a dev server command (`start`, `run:ios`, `run:android`) and `RN_DEVTOOL` must not be `0`. Run `npx rn-devtool` in the app folder to see its output.
- **"Waiting for app":** the app isn't connected. Check that `src/devtool.ts` is imported in `index.js`, that it's a dev build, and that port 8099 is reachable (Android: `adb reverse tcp:8099 tcp:8099`).
- **Port already in use:** a dashboard is already running. The CLI reuses it; otherwise stop it or change the ports.
- **Store says "App did not answer":** the app is connected but `reduxEnhancer` isn't added to the store.

---

## 3. Develop this repo

```sh
npm install
npm run dev               # dashboard with hot reload; also starts the receiver on :8099
```

To use the dev server instead of the packaged dashboard, start Metro with `RN_DEVTOOL=0`; the app connects to the receiver in `npm run dev`.

The package:

```sh
cd packages/rn-devtool-bridge
npm install
npm test                  # build, type tests, emitter <-> receiver over a real WebSocket
npm run build:dashboard   # next build (standalone) -> packages/rn-devtool-bridge/dashboard
npm pack                  # build + dashboard + tarball
npm publish               # when ready (runs the same build)
```

The dashboard imports the receiver straight from `packages/rn-devtool-bridge/src` (see `paths` in `tsconfig.json`), so changes to either show up in `npm run dev` without building the package.
