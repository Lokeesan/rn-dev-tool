# rn-devtool-bridge

A dev tool for React Native: captures API calls (with curl), Redux and your own events in the app, and shows them in a local dashboard that starts with Metro.

## Quick start

```sh
yarn add -D rn-devtool-bridge 
------------ or ------------
npm install -D rn-devtool-bridge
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
// index.ts
import './src/devtool';
```

```ts
// store.ts
enhancers: (getDefault) => getDefault().concat(reduxEnhancer(devtool)),
```

Run `npx react-native start` (or `expo start`) and the dashboard opens. Full setup, dashboard guide and troubleshooting are in the [repo README](../../README.md).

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

