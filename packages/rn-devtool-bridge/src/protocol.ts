// Wire protocol shared by the emitter (React Native app) and the receiver (dev tool).

export const PROTOCOL_VERSION = 1;
export const DEFAULT_PORT = 8099;

/** Payload type for each event name. Extend it with your own events (see `Events`). */
export type EventMap = object;

/** Payload type for each command name (fields besides `type`). */
export type CommandMap = object;

/** Every event on the wire has this envelope. */
export interface DevToolEvent<P = unknown, T extends string = string> {
  id: string;
  sessionId: string;
  type: T;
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

export interface LogPayload {
  level: 'log' | 'info' | 'warn' | 'error' | 'debug';
  args: unknown[];
}

// ---------- built-in maps ----------

export interface BuiltInEvents {
  HELLO: HelloPayload;
  API_REQUEST: ApiRequestPayload;
  API_RESPONSE: ApiResponsePayload;
  API_ERROR: ApiErrorPayload;
  REDUX_INIT: ReduxStatePayload;
  REDUX_ACTION: ReduxActionPayload;
  REDUX_STATE: ReduxStatePayload;
  LOG: LogPayload;
}

export interface BuiltInCommands {
  GET_STATE: {};
  DISPATCH: { action: { type: string; [k: string]: unknown } };
  SET_STATE: { state: unknown };
}

export type BuiltInEventType = keyof BuiltInEvents;
export type BuiltInCommandType = keyof BuiltInCommands;

// ---------- combining built-ins with your own ----------

/** Built-in events plus your own. `E` maps event name -> payload. */
export type Events<E extends EventMap = {}> = BuiltInEvents & E;

/** Built-in commands plus your own. `C` maps command name -> extra fields. */
export type Commands<C extends CommandMap = {}> = BuiltInCommands & C;

/** Event names available with your map. */
export type EventType<E extends EventMap = {}> = Extract<keyof Events<E>, string>;

/** One concrete event, e.g. `EventOf<'API_REQUEST'>` has `payload: ApiRequestPayload`. */
export type EventOf<K extends EventType<E>, E extends EventMap = {}> = DevToolEvent<Events<E>[K], K>;

/**
 * Union of every event. Narrow it with `event.type`:
 *   if (event.type === 'API_RESPONSE') event.payload.status // number
 */
export type AnyEvent<E extends EventMap = {}> = { [K in EventType<E>]: EventOf<K, E> }[EventType<E>];

/** Command names available with your map. */
export type CommandType<C extends CommandMap = {}> = Extract<keyof Commands<C>, string>;

/** One concrete command, e.g. `CommandOf<'DISPATCH'>` is `{ type: 'DISPATCH'; action: ... }`. */
export type CommandOf<K extends CommandType<C>, C extends CommandMap = {}> = { type: K } & Commands<C>[K];

/** Union of every command. Narrow it with `command.type`. */
export type AnyCommand<C extends CommandMap = {}> = { [K in CommandType<C>]: CommandOf<K, C> }[CommandType<C>];

/** What travels over the socket from receiver to app. */
export interface CommandEnvelope<C extends CommandMap = {}> {
  sessionId: string;
  command: AnyCommand<C>;
}
