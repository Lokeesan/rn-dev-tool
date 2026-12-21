// End-to-end test in Node: real receiver + real emitter over a real WebSocket.
// XMLHttpRequest is faked (Node has none); Redux uses @reduxjs/toolkit.
// Run: npm test

import assert from 'node:assert/strict';
import { createReceiver } from '../dist/receiver/index.js';
import { createEmitter, captureNetwork, reduxEnhancer } from '../dist/emitter/index.js';
import { configureStore, createSlice } from '@reduxjs/toolkit';

const PORT = 18099;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (fn()) return; await wait(20); }
  throw new Error('timed out waiting');
}

// ---- minimal fake XHR with the surface the patch uses ----
class FakeXHR {
  constructor() { this.listeners = {}; this.responseType = ''; this.status = 0; this.responseText = ''; }
  open(method, url) { this.method = method; this.url = url; }
  setRequestHeader() {}
  addEventListener(name, fn) { (this.listeners[name] ??= []).push(fn); }
  getAllResponseHeaders() { return 'content-type: application/json\r\nset-cookie: secret=1'; }
  getResponseHeader(n) { return n.toLowerCase() === 'content-type' ? 'application/json' : null; }
  send() {
    setTimeout(() => {
      if (this.url.includes('fail')) return (this.listeners.error ?? []).forEach((f) => f());
      this.status = 200;
      this.responseText = JSON.stringify({ ok: true, token: 'abc' });
      (this.listeners.load ?? []).forEach((f) => f());
    }, 5);
  }
}
globalThis.XMLHttpRequest = FakeXHR;

const receiver = createReceiver({ port: PORT, host: '127.0.0.1' });
await receiver.ready;

const seen = [];
receiver.onEvent((e) => seen.push(e));
const onlyCustom = [];
receiver.on('CUSTOM', (e) => onlyCustom.push(e));
let sessionsUpdates = 0;
receiver.onSessionsChange(() => sessionsUpdates++);

// Emitter starts before... nothing special; it queues until connected.
const devtool = createEmitter({ appName: 'TestApp', host: '127.0.0.1', port: PORT, enabled: true, flushInterval: 10 });
devtool.emit('CUSTOM', { hello: 'world' });

// HELLO + custom event
await until(() => seen.some((e) => e.type === 'CUSTOM'));
const [session] = receiver.getSessions();
assert.equal(session.id, devtool.sessionId);
assert.equal(session.hello.appName, 'TestApp');
assert.equal(session.connected, true);
assert.equal(onlyCustom.length, 1);
assert.deepEqual(onlyCustom[0].payload, { hello: 'world' });
assert.equal(receiver.getEvents(undefined, 'CUSTOM').length, 1);
console.log('✓ HELLO and custom event delivered, session registered, on(type) filters');

// ---- network ----
const uninstall = captureNetwork(devtool);
const x = new XMLHttpRequest();
x.open('POST', 'https://api.example.com/login');
x.setRequestHeader('Authorization', 'Bearer xyz');
x.send(JSON.stringify({ user: 'a', password: 'p' }));
const f = new XMLHttpRequest();
f.open('GET', 'https://api.example.com/fail');
f.send();
await until(() => seen.some((e) => e.type === 'API_RESPONSE') && seen.some((e) => e.type === 'API_ERROR'));
const req = seen.find((e) => e.type === 'API_REQUEST').payload;
const res = seen.find((e) => e.type === 'API_RESPONSE').payload;
const err = seen.find((e) => e.type === 'API_ERROR').payload;
assert.equal(req.method, 'POST');
assert.equal(req.headers.Authorization, '[REDACTED]');
assert.equal(req.body.password, '[REDACTED]');
assert.equal(res.requestId, req.requestId);
assert.equal(res.status, 200);
assert.equal(res.body.token, '[REDACTED]');
assert.equal(res.headers['set-cookie'], '[REDACTED]');
assert.equal(err.kind, 'network');
assert.equal(
  req.curl,
  "curl --location --request POST 'https://api.example.com/login' \\\n  --header 'Authorization: Bearer xyz' \\\n  --data-raw '{\"user\":\"a\",\"password\":\"p\"}'",
);
assert.equal(res.curl, req.curl);
assert.equal(err.curl, "curl --location --request GET 'https://api.example.com/fail'");
uninstall();

// redacted curl + shell quoting
captureNetwork(devtool, { curl: 'redacted' });
const y = new XMLHttpRequest();
y.open('POST', "https://api.example.com/it's");
y.setRequestHeader('Authorization', 'Bearer xyz');
y.send(JSON.stringify({ password: 'p', name: "O'Brien" }));
await until(() => seen.filter((e) => e.type === 'API_RESPONSE').length === 2);
const red = seen.filter((e) => e.type === 'API_REQUEST')[2].payload.curl;
assert.ok(red.includes("'https://api.example.com/it'\\''s'"), red);
assert.ok(red.includes("'Authorization: [REDACTED]'"), red);
assert.ok(red.includes('[REDACTED]') && red.includes("O'\\''Brien"), red);
uninstall();
console.log('✓ network request/response/error captured with curl, sensitive fields redacted');

// ---- redux ----
const slice = createSlice({
  name: 'cart',
  initialState: { items: [], total: 0 },
  reducers: { add: (s, a) => { s.items.push(a.payload); s.total += a.payload.price; } },
});
const store = configureStore({
  reducer: { cart: slice.reducer },
  enhancers: (getDefault) => getDefault().concat(reduxEnhancer(devtool)),
});
store.dispatch(slice.actions.add({ id: 1, price: 10 }));
store.dispatch((dispatch) => dispatch(slice.actions.add({ id: 2, price: 5 }))); // thunk
await until(() => seen.filter((e) => e.type === 'REDUX_ACTION').length === 2);
assert.ok(seen.some((e) => e.type === 'REDUX_INIT'));
const actions = seen.filter((e) => e.type === 'REDUX_ACTION').map((e) => e.payload);
assert.deepEqual(actions.map((a) => a.seq), [1, 2]);
assert.equal(actions[0].action.type, 'cart/add');
assert.deepEqual(actions[0].diff.find((c) => c.path.join('.') === 'cart.total'), { type: 'CHANGE', path: ['cart', 'total'], value: 10, oldValue: 0 });
console.log('✓ redux init + actions with diffs (thunk resolved before capture)');

// ---- commands: receiver -> app ----
assert.equal(receiver.send(devtool.sessionId, { type: 'GET_STATE' }), true);
await until(() => seen.some((e) => e.type === 'REDUX_STATE'));
assert.equal(seen.find((e) => e.type === 'REDUX_STATE').payload.state.cart.total, 15);

receiver.send(devtool.sessionId, { type: 'DISPATCH', action: { type: 'cart/add', payload: { id: 3, price: 1 } } });
await until(() => store.getState().cart.total === 16);

receiver.send(devtool.sessionId, { type: 'SET_STATE', state: { cart: { items: [], total: 0 } } });
await until(() => store.getState().cart.total === 0);

const custom = [];
devtool.onCommand((c) => c.type === 'PING' && custom.push(c));
receiver.send(devtool.sessionId, { type: 'PING', n: 1 });
await until(() => custom.length === 1);
assert.equal(receiver.send('no-such-session', { type: 'GET_STATE' }), false);
console.log('✓ commands: GET_STATE, DISPATCH, SET_STATE, custom command');

// ---- history + disconnect ----
assert.ok(receiver.getEvents(devtool.sessionId).length >= 8);
assert.equal(receiver.getEvents().length, receiver.getEvents(devtool.sessionId).length);
devtool.close();
await until(() => receiver.getSessions()[0].connected === false);
assert.ok(sessionsUpdates >= 2);
console.log('✓ history kept, disconnect reported');

// ---- disabled emitter is a no-op ----
const off = createEmitter({ appName: 'X', enabled: false });
off.emit('CUSTOM', {});
assert.equal(off.enabled, false);
console.log('✓ disabled emitter does nothing');

await receiver.close();
console.log('\nAll tests passed');
