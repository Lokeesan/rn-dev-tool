// Wire protocol shared by the emitter (React Native app) and the receiver (dev tool).

export const PROTOCOL_VERSION = 1;
export const DEFAULT_PORT = 8099;

/** Built-in event types. Any other string is allowed for your own events. */
export type BuiltInEventType =
  | 'HELLO'
  | 'API_REQUEST'
  | 'API_RESPONSE'
  | 'API_ERROR'
  | 'REDUX_INIT'
  | 'REDUX_ACTION'
  | 'REDUX_STATE'
  | 'LOG';

export type EventType = BuiltInEventType | (string & {});

export interface DevToolEvent<P = unknown> {
  id: string;
  sessionId: string;
  type: EventType;
  timestamp: number;
  payload: P;
}

// ---------- payloads ----------

export interface HelloPayload {
  protocol: number;
  appName: string;
  appVersion?: string;
  platform?: string;
  osVersion?: string;
  [key: string]: unknown;
}

export interface ApiRequestPayload {
  requestId: string;
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: unknown;
  /** Copy-pasteable curl for this request (see captureNetwork's `curl` option). */
  curl?: string;
}

export interface ApiResponsePayload {
  requestId: string;
  status: number;
  headers: Record<string, string>;
  body?: unknown;
  bodyTruncated?: boolean;
  durationMs: number;
  curl?: string;
}

export interface ApiErrorPayload {
  requestId: string;
  kind: 'network' | 'timeout' | 'abort';
  message: string;
  durationMs: number;
  curl?: string;
}

export interface StateChange {
  type: 'CREATE' | 'REMOVE' | 'CHANGE';
  path: (string | number)[];
  value?: unknown;
  oldValue?: unknown;
}

export interface ReduxActionPayload {
  seq: number;
  action: unknown;
  diff: StateChange[];
  diffTruncated?: boolean;
  durationMs: number;
}

export interface ReduxStatePayload {
  seq: number;
  state: unknown;
}

// ---------- commands (dev tool -> app) ----------

export type BuiltInCommand =
  | { type: 'GET_STATE' }
  | { type: 'DISPATCH'; action: { type: string; [k: string]: unknown } }
  | { type: 'SET_STATE'; state: unknown };

export type DevToolCommand = BuiltInCommand | { type: string & {}; [k: string]: unknown };

/** What actually travels over the socket from receiver to app. */
export interface CommandEnvelope {
  sessionId: string;
  command: DevToolCommand;
}
