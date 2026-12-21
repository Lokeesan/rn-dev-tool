// createEmitter(): the React Native side.
// Queues events in memory, sends them in batches over a WebSocket, reconnects
// with backoff, and delivers commands from the dev tool to registered handlers.
//
// Uses WebSocket (not fetch/XHR) on purpose: the network capture patches XHR,
// so the emitter's own traffic can never be captured or loop.

import {
  DEFAULT_PORT,
  PROTOCOL_VERSION,
  type AnyCommand,
  type CommandEnvelope,
  type CommandMap,
  type DevToolEvent,
  type EventMap,
  type EventType,
  type Events,
  type HelloPayload,
} from '../protocol.ts';

declare const __DEV__: boolean | undefined;
declare const require: ((id: string) => any) | undefined;

export interface EmitterOptions {
  appName: string;
  appVersion?: string;
  /** Host of the dev tool machine. Default: the host Metro serves the bundle from. */
  host?: string;
  /** Default 8099. */
  port?: number;
  /** Default: __DEV__. When false, createEmitter returns a no-op emitter. */
  enabled?: boolean;
  /** Max queued events while disconnected. Oldest are dropped first. Default 2000. */
  maxQueue?: number;
  /** Batch flush interval in ms. Default 100. */
  flushInterval?: number;
  /** Max events per WebSocket frame. Default 50. */
  batchSize?: number;
  /** Extra fields sent in the HELLO event (device name, build number, ...). */
  meta?: Record<string, unknown>;
}

export type CommandHandler<C extends CommandMap = {}> = (command: AnyCommand<C>) => void;

/**
 * @typeParam E your own events: event name -> payload type
 * @typeParam C your own commands: command name -> extra fields
 */
export interface DevToolEmitter<E extends EventMap = {}, C extends CommandMap = {}> {
  readonly sessionId: string;
  readonly enabled: boolean;
  /** Queue an event. The payload type is checked against the event name. Never throws, never blocks. */
  emit<K extends EventType<E>>(type: K, payload: Events<E>[K], options?: { priority?: boolean }): void;
  /** Listen for commands from the dev tool. Narrow with `command.type`. Returns an unsubscribe function. */
  onCommand(handler: CommandHandler<C>): () => void;
  isConnected(): boolean;
  /** Close the socket and stop reconnecting. */
  close(): void;
}

function makeSessionId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function loadReactNative(): any {
  try {
    return typeof require === 'function' ? require('react-native') : undefined;
  } catch {
    return undefined;
  }
}

/** The host Metro serves the bundle from, so simulators and physical devices both work. */
function detectHost(RN: any): string {
  const sc = RN?.NativeModules?.SourceCode;
  const scriptURL: string | undefined = sc?.getConstants?.().scriptURL ?? sc?.scriptURL;
  const match = scriptURL?.match(/^[a-z]+:\/\/([^:/]+)/i);
  if (match) return match[1];
  return RN?.Platform?.OS === 'android' ? '10.0.2.2' : 'localhost';
}

const noopEmitter = (sessionId: string): DevToolEmitter<any, any> => ({
  sessionId,
  enabled: false,
  emit() {},
  onCommand: () => () => {},
  isConnected: () => false,
  close() {},
});

/**
 * Create the app-side emitter.
 *
 *   type MyEvents = { PAYMENT_STEP: { step: string } };
 *   type MyCommands = { CLEAR_CACHE: {} };
 *   const devtool = createEmitter<MyEvents, MyCommands>({ appName: 'MyApp' });
 *   devtool.emit('PAYMENT_STEP', { step: 'card' }); // checked
 */
export function createEmitter<E extends EventMap = {}, C extends CommandMap = {}>(options: EmitterOptions): DevToolEmitter<E, C> {
  const sessionId = makeSessionId();
  const enabled = options.enabled ?? (typeof __DEV__ !== 'undefined' ? !!__DEV__ : true);
  if (!enabled) return noopEmitter(sessionId);

  const RN = loadReactNative();
  const url = `ws://${options.host ?? detectHost(RN)}:${options.port ?? DEFAULT_PORT}/app`;
  const maxQueue = options.maxQueue ?? 2000;
  const flushInterval = options.flushInterval ?? 100;
  const batchSize = options.batchSize ?? 50;

  const handlers = new Set<CommandHandler<C>>();
  let queue: string[] = [];
  let ws: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let retry = 0;
  let closed = false;
  let counter = 0;

  const hello: HelloPayload = {
    protocol: PROTOCOL_VERSION,
    appName: options.appName,
    appVersion: options.appVersion,
    platform: RN?.Platform?.OS,
    osVersion: RN?.Platform?.Version != null ? String(RN.Platform.Version) : undefined,
    ...options.meta,
  };
  const helloFrame = () =>
    JSON.stringify({ id: `${sessionId}:0`, sessionId, type: 'HELLO', timestamp: Date.now(), payload: hello });

  function emit(type: string, payload: unknown, opts?: { priority?: boolean }) {
    if (closed) return;
    let frame: string;
    try {
      const event: DevToolEvent = { id: `${sessionId}:${++counter}`, sessionId, type, timestamp: Date.now(), payload };
      frame = JSON.stringify(event);
    } catch {
      return; // unserializable payload: drop it, never crash the app
    }
    if (opts?.priority) queue.unshift(frame);
    else queue.push(frame);
    if (queue.length > maxQueue) queue.splice(0, queue.length - maxQueue);
    schedule();
  }

  function schedule() {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      flush();
    }, flushInterval);
  }

  function flush() {
    if (!ws || ws.readyState !== WebSocket.OPEN) return; // stays queued until connected
    try {
      while (queue.length) {
        const batch = queue.slice(0, batchSize);
        ws.send(`[${batch.join(',')}]`);
        queue = queue.slice(batch.length);
      }
    } catch {
      /* socket died mid-flush: unsent events stay queued */
    }
  }

  function connect() {
    if (closed) return;
    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch {
      scheduleReconnect();
      return;
    }
    ws = socket;
    socket.onopen = () => {
      retry = 0;
      // HELLO first on every (re)connect, so the receiver always knows who this is.
      socket.send(`[${helloFrame()}]`);
      flush();
    };
    socket.onmessage = (e: MessageEvent) => {
      let envelope: CommandEnvelope<C>;
      try {
        envelope = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (!envelope?.command || (envelope.sessionId && envelope.sessionId !== sessionId)) return;
      handlers.forEach((h) => {
        try {
          h(envelope.command);
        } catch {
          /* a failing handler must not break the others */
        }
      });
    };
    socket.onerror = () => {};
    socket.onclose = () => {
      if (ws === socket) ws = null;
      scheduleReconnect();
    };
  }

  function scheduleReconnect() {
    if (closed || reconnectTimer) return;
    const delay = Math.min(30_000, 500 * 2 ** retry++); // 0.5s, 1s, 2s ... 30s
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delay);
  }

  connect();

  return {
    sessionId,
    enabled: true,
    emit: emit as DevToolEmitter<E, C>['emit'],
    onCommand(handler) {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
    isConnected: () => !!ws && ws.readyState === WebSocket.OPEN,
    close() {
      closed = true;
      if (timer) clearTimeout(timer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
      ws = null;
      queue = [];
      handlers.clear();
    },
  };
}
