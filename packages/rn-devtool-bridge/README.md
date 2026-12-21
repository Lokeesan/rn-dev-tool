# rn-devtool-bridge

Send structured events from a React Native app to your dev tool, and commands back.

```
React Native app                                     Dev tool (Node: Next.js server, CLI...)
createEmitter() ── WebSocket ws://<host>:8099/app ──▶ createReceiver() / getReceiver()
  captureNetwork()   batched JSON events              onEvent(), getSessions(), getEvents()
  reduxEnhancer()  ◀──────── commands ──────────────  send(sessionId, command)
  emit(type, payload)
```

Two entry points:

| Import | Runs in | Use |
|---|---|---|
| `rn-devtool-bridge/emitter` | React Native app | `createEmitter`, `captureNetwork`, `reduxEnhancer` |
| `rn-devtool-bridge/receiver` | Node.js (never the browser) | `createReceiver`, `getReceiver` |
| `rn-devtool-bridge/protocol` | both | event and command types |

## Emitter (React Native app)

```ts
// devtool.ts
import { createEmitter, captureNetwork } from 'rn-devtool-bridge/emitter';

export const devtool = createEmitter({ appName: 'MyApp', appVersion: '1.4.0' });
captureNetwork(devtool); // axios, fetch, RTK Query, Apollo... all go through XHR in RN

// anywhere: your own events
devtool.emit('PAYMENT_STEP', { step: 'card-entered' });

// listen for your own commands from the dev tool
devtool.onCommand((cmd) => {
  if (cmd.type === 'CLEAR_CACHE') clearCache();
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

### Example: Next.js route that streams events to the browser (SSE)

```ts
// src/app/api/rn-events/route.ts
import { getReceiver } from 'rn-devtool-bridge/receiver';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const receiver = getReceiver();
  await receiver.ready;
  const enc = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream({
    start(ctrl) {
      const send = (event: string, data: unknown) =>
        ctrl.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      send('sessions', receiver.getSessions());
      send('history', receiver.getEvents());
      const offEvent = receiver.onEvent((e) => send('event', e));
      const offSessions = receiver.onSessionsChange((s) => send('sessions', s));
      cleanup = () => { offEvent(); offSessions(); };
      req.signal.addEventListener('abort', () => { cleanup(); try { ctrl.close(); } catch {} });
    },
    cancel() { cleanup(); },
  });
  return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' } });
}
```

Commands from the browser go through a POST route that calls `receiver.send(...)`.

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

```sh
npm install
npm test      # builds, then runs a real emitter against a real receiver over WebSocket
npm run build # dist/ (ESM + .d.ts)
```

Metro needs package `exports` support to resolve `rn-devtool-bridge/emitter`; it's on by default from React Native 0.79.
