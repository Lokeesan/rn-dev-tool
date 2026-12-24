# rn-dev-tool

A dev tool for React Native: captures API calls (with curl), Redux and your own events in the app, and shows them in a local dashboard that starts with Metro.

![RN Requests page: every API call from the app with its method, status, path, time and number of calls](../../docs/images/requests.jpg)

## Quick start

```sh
yarn add -D rn-dev-tool
# or
npm install -D rn-dev-tool
```

```js
// metro.config.js: starts the dashboard (http://localhost:8098) with Metro
const { withRnDevtool } = require('rn-dev-tool/metro');
module.exports = withRnDevtool(config);
```

```ts
// src/devtool.ts, imported first in index.js
import { createEmitter, captureNetwork } from 'rn-dev-tool/emitter';
export const devtool = createEmitter({ appName: 'MyApp' }); // no-op outside __DEV__
captureNetwork(devtool);
```

```ts
// index.ts: import it first so network capture starts before the first request
import './src/devtool';
```

```ts
// store.ts (Redux Toolkit)
import { reduxEnhancer } from 'rn-dev-tool/emitter';
import { devtool } from './devtool';

configureStore({
  reducer,
  enhancers: (getDefault) => getDefault().concat(reduxEnhancer(devtool)),
});
```

Run `npx react-native start` (or `expo start`) and the dashboard opens.

**Good to know**

- **Off in release builds:** `enabled` defaults to `__DEV__`. When it is off, every function is a no-op.
- **Host:** found from the Metro bundle URL, so simulators and physical devices both work. Override with `host`. If an Android device can't connect, run `adb reverse tcp:8099 tcp:8099`.
- **Never blocks the app:** events go to a bounded queue and are sent in batches. Redux diffs are computed after `dispatch` returns.
- **Two ports:** the dashboard UI is on `8098` (this machine only). The app connects to the receiver on `8099` (open to your network, so physical devices can reach it).

---

## Reference

### `createEmitter`

```ts
import { createEmitter } from 'rn-dev-tool/emitter';
const devtool = createEmitter({ appName: 'MyApp' });
```

Creates the connection from your app to the dashboard. It reconnects by itself (waits 0.5 s, 1 s, 2 s ... up to 30 s between tries) and sends a `HELLO` event on every connect, so the dashboard always knows which app it is talking to.

**Options**

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `appName` | `string` | **required** | Name shown in the dashboard. |
| `appVersion` | `string` | none | App version, sent in `HELLO`. |
| `host` | `string` | the host Metro serves the bundle from; if that is unknown, `10.0.2.2` on Android and `localhost` elsewhere | Machine that runs the dashboard. Set it if the automatic host is wrong, for example `'192.168.1.20'`. |
| `port` | `number` | `8099` | Receiver port. Must match `receiverPort` in `withRnDevtool`. |
| `enabled` | `boolean` | `__DEV__` (`true` if `__DEV__` is not defined) | When `false`, `createEmitter` returns a no-op emitter and opens no connection. |
| `maxQueue` | `number` | `2000` | Most events kept while disconnected. The oldest are dropped first. |
| `flushInterval` | `number` (ms) | `100` | How often queued events are sent. |
| `batchSize` | `number` | `50` | Most events in one WebSocket message. |
| `meta` | `Record<string, unknown>` | none | Extra fields added to `HELLO`, such as a device name or build number. |

---

### `captureNetwork`

```ts
import { captureNetwork } from 'rn-dev-tool/emitter';
const stop = captureNetwork(devtool, { ignoreUrls: ['/analytics'], curl: 'redacted' });
```

Records every request made through `XMLHttpRequest`. In React Native, `fetch`, axios, ky, RTK Query and Apollo all use it, so one call covers them all. It sends `API_REQUEST`, then `API_RESPONSE` or `API_ERROR`. It returns a function that removes the capture. Calling `captureNetwork` again replaces the previous capture. It does nothing when the emitter is disabled.

**Options**

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `ignoreUrls` | `string[]` | `[]` | Requests whose URL matches are not captured. Each string is used as a **regular expression** (`new RegExp(str)`) on the full URL, so escape special characters, for example `'api\\.example\\.com/health'`. Metro's own `/symbolicate` and `/logs` calls are always ignored. |
| `maxBodySize` | `number` (characters) | `262144` (256 KB) | Longest request or response body kept. A longer text response is cut and flagged with `bodyTruncated`. |
| `curl` | `'full' \| 'redacted' \| false` | `'full'` | Adds a copy-pasteable curl command to every API event. `'full'` keeps the real header values so the command can be replayed. `'redacted'` replaces auth, cookie and token values with `[REDACTED]`. `false` turns curl off. |

```
curl --location --request POST 'https://api.example.com/login?lang=en' \
  --header 'Authorization: Bearer eyJ...' \
  --header 'Content-Type: application/json' \
  --data-raw '{"user":"a"}'
```

> `curl: 'full'` (the default) puts real tokens in the dashboard and in anything you copy from it. Use `'redacted'` if you share your screen or paste curls into tickets.

---

### `reduxEnhancer`

```ts
import { reduxEnhancer } from 'rn-dev-tool/emitter';
reduxEnhancer(devtool, { ignoreActions: [/^persist\//], maxDiff: 200 });
```

A store enhancer that reports the initial state, every action and the state changes it caused. It works with Redux 4 and 5 and Redux Toolkit 1 and 2, and does not import Redux. Add it **after** the default enhancers, as in the quick start, so it records the plain actions that reach your reducers (thunks are already resolved by then). When the emitter is disabled it does nothing.

**Options**

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `ignoreActions` | `(string \| RegExp)[]` | `[]` | Actions that are not reported. A string must match the action type exactly. A `RegExp` is tested against it. |
| `sanitizeState` | `(state) => state` | identity | Remove big or sensitive parts of the state before it leaves the app. Applied to the full state and to the before/after states used for diffs. |
| `sanitizeAction` | `(action) => action` | identity | Same, for each action. |
| `maxDiff` | `number` | `500` | Most changes reported per action. If there are more, the event gets `diffTruncated: true`. |

```ts
reduxEnhancer(devtool, {
  ignoreActions: ['timer/tick', /^persist\//],
  sanitizeState: ({ auth, ...rest }) => rest,                 // never send the auth slice
  sanitizeAction: (a) => (a.type === 'user/login' ? { ...a, payload: '[hidden]' } : a),
});
```

**Commands the enhancer understands** (sent by the dashboard or by your own receiver code): `GET_STATE` (send the current state), `DISPATCH` (run an action) and `SET_STATE` (replace the whole state). `SET_STATE` is applied through the exported `SET_STATE_ACTION` (`'@@rn-dev-tool/SET_STATE'`), which is never reported back as an action.

---

### `withRnDevtool` (Metro)

```js
// metro.config.js
const { withRnDevtool } = require('rn-dev-tool/metro');
module.exports = withRnDevtool(config, { port: 8098, receiverPort: 8099, open: false });
```

Returns your Metro config unchanged and starts the dashboard as a side effect when the dev server starts. It starts only for `start`, `run:ios`, `run:android`, `run-ios` and `run-android`. It never starts for `react-native bundle`, `expo export`, in CI (`CI` is set) or when `NODE_ENV=production`. It stops when Metro stops, and force-kills its server if it doesn't exit within about 1.5 s, so the ports are freed.

**Options**

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `port` | `number` | `8098` | Dashboard port. |
| `receiverPort` | `number` | `8099` | Port the app's emitter connects to. Use the same value as `port` in `createEmitter`. |
| `open` | `boolean` | `true` | Open the browser when the dashboard starts. |
| `enabled` | `boolean` | `true` | `false` never starts the dashboard from Metro. |

The Metro URL used by the dashboard comes from `config.server.port`, then the `RCT_METRO_PORT` variable, then `8081`.

---

### CLI

Run the dashboard without Metro:

```sh
npx rn-dev-tool --port 8098 --receiver-port 8099 --metro-url http://localhost:8081 --no-open
```

| Flag | Default | What it does |
| --- | --- | --- |
| `--port`, `-p <n>` | `8098` | Dashboard port. |
| `--receiver-port <n>` | `8099` | Port the app connects to. |
| `--metro-url <url>` | `http://localhost:8081` | Metro server the dashboard talks to. |
| `--no-open` | off | Don't open the browser. |
| `--quiet` | off | Only print errors. |
| `--version`, `-v` | | Print the version. |
| `--help`, `-h` | | Show help. |

If a dashboard is already running on the port, the command opens it instead of starting a second one.

### Environment variables

| Variable | What it does |
| --- | --- |
| `RN_DEVTOOL=0` (or `false`) | Never start the dashboard from Metro. |
| `RN_DEVTOOL=1` (or `true`) | Always start it, even in CI or for commands that normally don't start it. |
| `RN_DEVTOOL_PORT` | Dashboard port. Takes priority over `--port` and the Metro option. |
| `RN_DEVTOOL_RECEIVER_PORT` | Receiver port. Takes priority over `--receiver-port` and the Metro option. |
| `RCT_METRO_PORT` | Metro port, used when `config.server.port` is not set. |

---
