// Redux store enhancer. Replaces `global.__REDUX_STORE__`.
//
//   const devtool = createEmitter({ appName: 'MyApp' });
//   configureStore({
//     reducer,
//     enhancers: (getDefault) => getDefault().concat(reduxEnhancer(devtool)),
//   });
//
// Added after the defaults, it sits inside applyMiddleware, so it records the
// plain actions that reach the reducers (thunks are already resolved).
// No dependency on redux itself: works with Redux 4/5 and RTK 1/2.

import type { DevToolEmitter } from './emitter.ts';
import type { CommandMap, EventMap } from '../protocol.ts';
import { diffState } from './diff.ts';
import { toSerializable } from './serialize.ts';


export const SET_STATE_ACTION = '@@rn-dev-tool/SET_STATE';

export interface ReduxEnhancerOptions {
  /** Action types not reported. Strings match exactly. */
  ignoreActions?: (string | RegExp)[];
  /** Strip big or sensitive slices before state leaves the app. */
  sanitizeState?: (state: any) => any;
  sanitizeAction?: (action: any) => any;
  /** Max changes reported per action. Default 500. */
  maxDiff?: number;
}

type AnyAction = { type: string; [k: string]: unknown };
type Reducer = (state: any, action: any) => any;
// Kept loose on purpose so it fits every redux version's StoreEnhancer type.
type StoreEnhancer = (createStore: any) => any;

export function reduxEnhancer<E extends EventMap, C extends CommandMap>(
  anyEmitter: DevToolEmitter<E, C>,
  opts: ReduxEnhancerOptions = {},
): StoreEnhancer {
  const emitter = anyEmitter as unknown as DevToolEmitter; // only built-in events/commands are used here
  if (!emitter.enabled) return (createStore: any) => createStore;

  const sanitizeState = opts.sanitizeState ?? ((s: any) => s);
  const sanitizeAction = opts.sanitizeAction ?? ((a: any) => a);
  const isIgnored = (type: string) =>
    (opts.ignoreActions ?? []).some((p) => (typeof p === 'string' ? p === type : p.test(type)));

  return (createStore: any) =>
    (reducer: Reducer, ...rest: unknown[]) => {
      const wrap =
        (r: Reducer): Reducer =>
        (state, action) =>
          action?.type === SET_STATE_ACTION ? action.state : r(state, action);

      const store = createStore(wrap(reducer), ...rest);
      const baseDispatch = store.dispatch;
      let seq = 0;

      const sendState = (type: 'REDUX_INIT' | 'REDUX_STATE') => {
        try {
          emitter.emit(type, { seq, state: toSerializable(sanitizeState(store.getState())) }, { priority: true });
        } catch {}
      };
      sendState('REDUX_INIT');

      store.dispatch = (action: AnyAction) => {
        const prev = store.getState();
        const t0 = Date.now();
        const result = baseDispatch(action);
        const durationMs = Date.now() - t0;
        const type = String(action?.type);

        if (type !== SET_STATE_ACTION && !isIgnored(type)) {
          const n = ++seq;
          const next = store.getState();
          // State is immutable, so holding prev/next is safe. Diff later, off the
          // dispatch path, so the app never waits on the dev tool.
          setTimeout(() => {
            try {
              const { changes, truncated } = diffState(sanitizeState(prev), sanitizeState(next), opts.maxDiff);
              emitter.emit('REDUX_ACTION', {
                seq: n,
                action: toSerializable(sanitizeAction(action)),
                diff: changes.map((c) => ({ ...c, value: toSerializable(c.value), oldValue: toSerializable(c.oldValue) })),
                diffTruncated: truncated || undefined,
                durationMs,
              });
            } catch {}
          }, 0);
        }
        return result;
      };

      const baseReplace = store.replaceReducer;
      store.replaceReducer = (r: Reducer) => baseReplace(wrap(r));

      emitter.onCommand((cmd) => {
        if (cmd.type === 'GET_STATE') sendState('REDUX_STATE');
        else if (cmd.type === 'DISPATCH') {
          if (cmd.action && typeof cmd.action.type === 'string') store.dispatch(cmd.action);
        } else if (cmd.type === 'SET_STATE') {
          baseDispatch({ type: SET_STATE_ACTION, state: cmd.state });
          sendState('REDUX_STATE');
        }
      });

      return store;
    };
}
