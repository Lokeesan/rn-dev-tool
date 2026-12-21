// Compile-time tests: `npm run test:types`. Every @ts-expect-error must be an error.
import { configureStore, createSlice } from '@reduxjs/toolkit';
import { createEmitter, captureNetwork, reduxEnhancer } from '../src/emitter/index.ts';
import { createReceiver, getReceiver, type AnyEvent } from '../src/receiver/index.ts';

type MyEvents = { PAYMENT_STEP: { step: 'card' | 'otp'; amount: number } };
type MyCommands = { CLEAR_CACHE: {}; SET_FLAG: { name: string; on: boolean } };

// ---------- emitter ----------
const plain = createEmitter({ appName: 'A' });
plain.emit('LOG', { level: 'warn', args: [1] });
// @ts-expect-error unknown event without a map
plain.emit('PAYMENT_STEP', {});

const devtool = createEmitter<MyEvents, MyCommands>({ appName: 'A' });
devtool.emit('PAYMENT_STEP', { step: 'otp', amount: 10 });
// @ts-expect-error wrong payload shape
devtool.emit('PAYMENT_STEP', { step: 'pin', amount: 10 });
// @ts-expect-error typo in event name
devtool.emit('PAYMENT_STPE', { step: 'otp', amount: 10 });
// @ts-expect-error built-in payload checked too
devtool.emit('API_ERROR', { requestId: 'r1' });

devtool.onCommand((cmd) => {
  if (cmd.type === 'DISPATCH') { const t: string = cmd.action.type; void t; }
  if (cmd.type === 'SET_FLAG') { const on: boolean = cmd.on; void on; }
  // @ts-expect-error not a command
  if (cmd.type === 'NOPE') {}
});

// helpers accept emitters with custom maps
captureNetwork(devtool, { curl: 'redacted' });
const slice = createSlice({ name: 's', initialState: 0, reducers: { inc: (n) => n + 1 } });
const store = configureStore({
  reducer: { s: slice.reducer },
  enhancers: (getDefault) => getDefault().concat(reduxEnhancer(devtool)),
});
const n: number = store.getState().s; void n;

// ---------- receiver ----------
const receiver = createReceiver<MyEvents, MyCommands>();
receiver.onEvent((e) => {
  if (e.type === 'API_RESPONSE') { const s: number = e.payload.status; void s; }
  if (e.type === 'PAYMENT_STEP') { const a: number = e.payload.amount; void a; }
  if (e.type === 'REDUX_ACTION') { const seq: number = e.payload.seq; void seq; }
});
receiver.on('API_REQUEST', (e) => { const c: string | undefined = e.payload.curl; void c; });
receiver.on('PAYMENT_STEP', (e) => { const step: 'card' | 'otp' = e.payload.step; void step; });
// @ts-expect-error unknown event type
receiver.on('NOPE', () => {});

const all: AnyEvent<MyEvents>[] = receiver.getEvents();
const actions = receiver.getEvents(undefined, 'REDUX_ACTION');
const seq: number = actions[0].payload.seq; void seq; void all;

receiver.send('s1', { type: 'GET_STATE' });
receiver.send('s1', { type: 'DISPATCH', action: { type: 'cart/clear' } });
receiver.send('s1', { type: 'SET_FLAG', name: 'x', on: true });
// @ts-expect-error missing field
receiver.send('s1', { type: 'SET_FLAG', name: 'x' });
// @ts-expect-error unknown command
receiver.send('s1', { type: 'REBOOT' });

const shared = getReceiver<MyEvents, MyCommands>();
shared.on('PAYMENT_STEP', (e) => e.payload.amount.toFixed());
