# rn-devtool-bridge

A dev tool for React Native: captures API calls (with curl), Redux and your own events in the app, and shows them in a local dashboard that starts with Metro.

## Quick start

```sh
yarn add -D rn-devtool-bridge
```

```js
// metro.config.js: starts the dashboard (http://localhost:8098) with Metro
const { withRnDevtool } = require('rn-devtool-bridge/metro');
module.exports = withRnDevtool(config);
```

```ts
// src/devtool.ts, imported first in index.js
import { createEmitter, captureNetwork } from 'rn-devtool-bridge/emitter';
export const devtool = createEmitter({ appName: 'MyApp' }); // no-op outside __DEV__
captureNetwork(devtool);
```

```ts
// store.ts
enhancers: (getDefault) => getDefault().concat(reduxEnhancer(devtool)),
```

Run `npx react-native start` (or `expo start`) and the dashboard opens. Full setup, dashboard guide and troubleshooting are in the [repo README](../../README.md).

## What's in the package

```
React Native app                                     Dashboard process (Node)
createEmitter() ── WebSocket ws://<host>:8099/app ──▶ createReceiver() / getReceiver()
  captureNetwork()   batched JSON events              onEvent(), on(), getSessions(), getEvents()
  reduxEnhancer()  ◀──────── commands ──────────────  send(sessionId, command)
  emit(type, payload)
```

| Import / command | Runs in | Use |
|---|---|---|
| `rn-devtool-bridge/emitter` | React Native app | `createEmitter`, `captureNetwork`, `reduxEnhancer`, `buildCurl` |
| `rn-devtool-bridge/metro` | `metro.config.js` | `withRnDevtool(config, options)` |
| `npx rn-devtool` | terminal | starts the dashboard by hand (`--help` for options) |
| `rn-devtool-bridge/receiver` | Node.js (never the browser) | `createReceiver`, `getReceiver`, for building your own tooling |
| `rn-devtool-bridge/protocol` | both | event and command types |

## Emitter (React Native app)

```ts
// devtool.ts
import { createEmitter, captureNetwork } from 'rn-devtool-bridge/emitter';

export const devtool = createEmitter({ appName: 'MyApp', appVersion: '1.4.0' });
captureNetwork(devtool); // axios, fetch, RTK Query, Apollo... all go through XHR in RN

// anywhere: send events (your own event names need a type map, see Types)
devtool.emit('LOG', { level: 'info', args: ['checkout opened'] });

// commands from the dev tool (your own commands need a type map too)
devtool.onCommand((cmd) => {
  if (cmd.type === 'DISPATCH') console.log('dev tool dispatched', cmd.action.type);
});
```

```ts
// store.ts — replaces global.__REDUX_STORE__
import { reduxEnhancer } from 'rn-devtool-bridge/emitter';
import { devtool } from './devtool';

export const store = configureStore({
  reducer,
  enhancers: (getDefault) => getDefault().concat(reduxEnhancer(devtool, {
    ignoreActions: [/\/pending$/],
    sanitizeState: (s) => ({ ...s, auth: '[hidden]' }),
  })),
});
```

Import `devtool.ts` at the top of `index.js` so network capture starts before the first request.

- **Off in release builds:** `enabled` defaults to `__DEV__`; when off, every function is a no-op.
- **Host:** found from the Metro bundle URL, so simulators and physical devices both work. Override with `host`. If an Android device can't connect: `adb reverse tcp:8099 tcp:8099`.
- **Never blocks the app:** events go to a bounded queue (2000, oldest dropped) and are sent in batches every 100 ms. Redux diffs are computed after dispatch returns.
- **Redaction:** `authorization`, `cookie`, `set-cookie`, `token`, `password`, etc. are replaced with `[REDACTED]` in headers and bodies.
- **Large bodies:** non-text bodies are skipped, text bodies are cut at 256 KB (`maxBodySize`).
- **curl:** every `API_REQUEST`, `API_RESPONSE` and `API_ERROR` carries a `curl` string you can paste into a terminal or Postman. It uses the real header values by default so it can be replayed; `captureNetwork(devtool, { curl: 'redacted' })` hides auth/cookie/token values, `curl: false` turns it off.

  ```
  curl --location --request POST 'https://api.example.com/login?lang=en' \
    --header 'Authorization: Bearer eyJ...' \
    --header 'Content-Type: application/json' \
    --data-raw '{"user":"a"}'
  ```

## Receiver (dev tool)

```ts
import { getReceiver } from 'rn-devtool-bridge/receiver';

const receiver = getReceiver({ port: 8099 }); // one per process, safe with hot reload
await receiver.ready;

receiver.onEvent((event) => console.log(event.type, event.payload));
receiver.onSessionsChange((sessions) => console.log(sessions.map((s) => s.hello?.appName)));

receiver.getSessions();          // connected and past apps
receiver.getEvents(sessionId);   // stored history (5000 per session)
receiver.send(sessionId, { type: 'GET_STATE' });                       // -> REDUX_STATE event
receiver.send(sessionId, { type: 'DISPATCH', action: { type: 'cart/clear' } });
receiver.send(sessionId, { type: 'SET_STATE', state: savedState });     // time travel / import
```

The bundled dashboard already does this: it starts the receiver at boot, streams events to the browser from `GET /api/rn-events` (SSE) and sends commands with `POST /api/rn-command`.

## Types

Everything is typed. Built-in events and commands work with no setup. For your own, declare one map and use it on both sides:

```ts
// shared types, e.g. devtool-types.ts (copy into both projects or share a file)
export type MyEvents = {
  PAYMENT_STEP: { step: 'card' | 'otp'; amount: number };
};
export type MyCommands = {
  CLEAR_CACHE: {};
  SET_FLAG: { name: string; on: boolean };
};
```

```ts
// React Native app
const devtool = createEmitter<MyEvents, MyCommands>({ appName: 'MyApp' });
devtool.emit('PAYMENT_STEP', { step: 'otp', amount: 10 }); // ✅
devtool.emit('PAYMENT_STEP', { step: 'pin' });              // ❌ type error
devtool.onCommand((cmd) => {
  if (cmd.type === 'SET_FLAG') setFlag(cmd.name, cmd.on);   // cmd narrowed
});
```

```ts
// dev tool
const receiver = getReceiver<MyEvents, MyCommands>();
receiver.onEvent((e) => {
  if (e.type === 'API_RESPONSE') e.payload.status;  // number
  if (e.type === 'PAYMENT_STEP') e.payload.amount;  // number
});
receiver.on('API_REQUEST', (e) => copy(e.payload.curl));     // only that type, payload typed
receiver.getEvents(sessionId, 'REDUX_ACTION');               // typed history
receiver.send(sessionId, { type: 'SET_FLAG', name: 'x', on: true }); // ✅
receiver.send(sessionId, { type: 'REBOOT' });                         // ❌ type error
```

Useful exported types (from `rn-devtool-bridge/protocol`, also re-exported by both entry points): `AnyEvent<E>`, `EventOf<'API_RESPONSE', E>`, `AnyCommand<C>`, `CommandOf<'DISPATCH', C>`, every payload type (`ApiRequestPayload`, `ReduxActionPayload`, ...), `BuiltInEvents`, `BuiltInCommands`.

Types are checked at compile time only. The receiver trusts the event name it gets, so keep the app and dev tool on the same map.

## Events

| type | payload |
|---|---|
| `HELLO` | `appName`, `appVersion`, `platform`, `osVersion`, your `meta` |
| `API_REQUEST` | `requestId`, `method`, `url`, `headers`, `body`, `curl` |
| `API_RESPONSE` | `requestId`, `status`, `headers`, `body`, `bodyTruncated`, `durationMs`, `curl` |
| `API_ERROR` | `requestId`, `kind` (`network` / `timeout` / `abort`), `message`, `durationMs`, `curl` |
| `REDUX_INIT` / `REDUX_STATE` | `seq`, `state` |
| `REDUX_ACTION` | `seq`, `action`, `diff` (`CREATE`/`REMOVE`/`CHANGE` with `path`), `durationMs` |
| anything else | whatever you pass to `emit()` |

Every event has `id`, `sessionId`, `type`, `timestamp`, `payload`. Each app launch gets a new `sessionId`.

## Develop

This package lives in the dashboard's repo at `packages/rn-devtool-bridge`.

```sh
npm install
npm test                  # build, type tests (test/types.ts), then a real emitter against a real receiver over WebSocket
npm run build             # dist/ (ESM + .d.ts)
npm run build:dashboard   # next build of the repo root (standalone) -> dashboard/
npm pack                  # all of the above + tarball (same as what npm publish ships)
```

Metro needs package `exports` support to resolve `rn-devtool-bridge/emitter`; it's on by default from React Native 0.79 (older: `resolver.unstable_enablePackageExports = true`).
