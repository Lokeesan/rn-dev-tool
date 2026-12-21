// Dev tool side (Node.js). Starts a WebSocket server that React Native apps
// connect to, keeps a bounded history per app session, and sends commands back.
//
//   import { getReceiver } from 'rn-devtool-bridge/receiver';
//
//   const receiver = getReceiver();                  // one shared instance per process
//   const off = receiver.onEvent((event) => { ... });
//   receiver.send(sessionId, { type: 'GET_STATE' });
//
// Runs in Node only (a Next.js route handler, a custom server, a CLI...), never in the browser.

import * as http from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  DEFAULT_PORT,
  type AnyCommand,
  type AnyEvent,
  type CommandEnvelope,
  type CommandMap,
  type DevToolEvent,
  type EventMap,
  type EventOf,
  type EventType,
  type HelloPayload,
} from '../protocol.ts';

export * from '../protocol.ts';

export interface ReceiverOptions {
  /** Default 8099. Ignored when `server` is given. */
  port?: number;
  /** Default '0.0.0.0' so physical devices on your network can connect. Use '127.0.0.1' for simulators only. */
  host?: string;
  /** Attach to an existing HTTP server instead of creating one. */
  server?: http.Server;
  /** History kept per session. Default 5000 events, oldest dropped first. */
  maxEventsPerSession?: number;
  /** Max size of one WebSocket frame from an app. Default 5 MB. */
  maxFrameBytes?: number;
}

export interface Session {
  id: string;
  hello: HelloPayload | null;
  connected: boolean;
  connectedAt: number;
  lastEventAt: number;
  eventCount: number;
}

export type EventListener<E extends EventMap = {}> = (event: AnyEvent<E>) => void;
export type SessionsListener = (sessions: Session[]) => void;

/**
 * @typeParam E your own events: event name -> payload type (same map as the app's emitter)
 * @typeParam C your own commands: command name -> extra fields
 */
export interface DevToolReceiver<E extends EventMap = {}, C extends CommandMap = {}> {
  /** Resolves once the server is listening. Rejects if the port is taken. */
  readonly ready: Promise<void>;
  readonly port: number;
  /** Every event from every app, as it arrives. Narrow with `event.type`. Returns an unsubscribe function. */
  onEvent(listener: EventListener<E>): () => void;
  /** Events of one type only, with the payload already typed. Returns an unsubscribe function. */
  on<K extends EventType<E>>(type: K, listener: (event: EventOf<K, E>) => void): () => void;
  /** Called when an app connects, disconnects or says HELLO. Returns an unsubscribe function. */
  onSessionsChange(listener: SessionsListener): () => void;
  getSessions(): Session[];
  /** Stored history for one session, or all sessions merged in arrival order. */
  getEvents(sessionId?: string): AnyEvent<E>[];
  /** Stored history of one event type. */
  getEvents<K extends EventType<E>>(sessionId: string | undefined, type: K): EventOf<K, E>[];
  /** Send a command to one app. The command's fields are checked against its type. Returns false if that app is not connected. */
  send(sessionId: string, command: AnyCommand<C>): boolean;
  /** Forget history for one session, or all of them. */
  clear(sessionId?: string): void;
  close(): Promise<void>;
}

interface SessionRecord extends Session {
  socket: WebSocket | null;
  events: DevToolEvent[];
}

function isValidEvent(e: any): e is DevToolEvent {
  return (
    e != null &&
    typeof e === 'object' &&
    typeof e.id === 'string' &&
    typeof e.sessionId === 'string' &&
    e.sessionId.length > 0 &&
    e.sessionId.length < 200 &&
    typeof e.type === 'string' &&
    typeof e.timestamp === 'number'
  );
}

export function createReceiver<E extends EventMap = {}, C extends CommandMap = {}>(options: ReceiverOptions = {}): DevToolReceiver<E, C> {
  const port = options.port ?? DEFAULT_PORT;
  const maxEvents = options.maxEventsPerSession ?? 5000;

  const sessions = new Map<string, SessionRecord>();
  const eventListeners = new Set<(event: DevToolEvent) => void>();
  const sessionListeners = new Set<SessionsListener>();
  let order: DevToolEvent[] = []; // all events in arrival order, for getEvents()
  const maxOrder = maxEvents * 4;

  const ownServer = !options.server;
  const server = options.server ?? http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('rn-devtool-bridge receiver');
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: options.maxFrameBytes ?? 5 * 1024 * 1024 });

  const onUpgrade = (req: http.IncomingMessage, socket: any, head: Buffer) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    if (path !== '/app') return; // leave other upgrades (e.g. Next HMR) alone
    wss.handleUpgrade(req, socket, head, (ws) => handleApp(ws));
  };
  server.on('upgrade', onUpgrade);

  const publicSession = (s: SessionRecord): Session => ({
    id: s.id,
    hello: s.hello,
    connected: s.connected,
    connectedAt: s.connectedAt,
    lastEventAt: s.lastEventAt,
    eventCount: s.eventCount,
  });
  const getSessions = () => [...sessions.values()].map(publicSession);
  const notifySessions = () => {
    const list = getSessions();
    sessionListeners.forEach((l) => {
      try {
        l(list);
      } catch {}
    });
  };

  // Drop sockets that stop answering pings (app killed, device asleep, wifi lost).
  const alive = new WeakMap<WebSocket, boolean>();
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (alive.get(ws) === false) {
        ws.terminate();
        continue;
      }
      alive.set(ws, false);
      try {
        ws.ping();
      } catch {}
    }
  }, 15_000);
  heartbeat.unref?.();

  function handleApp(ws: WebSocket) {
    alive.set(ws, true);
    ws.on('pong', () => alive.set(ws, true));
    let sessionId: string | null = null;

    ws.on('message', (data) => {
      let batch: unknown;
      try {
        batch = JSON.parse(String(data));
      } catch {
        return;
      }
      const events = Array.isArray(batch) ? batch : [batch];
      let sessionsChanged = false;

      for (const e of events) {
        if (!isValidEvent(e)) continue;
        if (sessionId && e.sessionId !== sessionId) continue; // one session per socket
        if (!sessionId) sessionId = e.sessionId;

        let s = sessions.get(e.sessionId);
        if (!s) {
          s = { id: e.sessionId, hello: null, connected: true, connectedAt: Date.now(), lastEventAt: 0, eventCount: 0, socket: ws, events: [] };
          sessions.set(e.sessionId, s);
          sessionsChanged = true;
        }
        if (s.socket !== ws) {
          s.socket = ws;
          s.connected = true;
          s.connectedAt = Date.now();
          sessionsChanged = true;
        }
        s.lastEventAt = Date.now();

        if (e.type === 'HELLO') {
          s.hello = e.payload as HelloPayload;
          sessionsChanged = true;
          if (s.events.some((x) => x.type === 'HELLO')) continue; // reconnect: don't store duplicates
        }

        s.eventCount++;
        s.events.push(e);
        if (s.events.length > maxEvents) s.events.splice(0, s.events.length - maxEvents);
        order.push(e);
        if (order.length > maxOrder) order = order.slice(-maxEvents * 2);

        eventListeners.forEach((l) => {
          try {
            l(e);
          } catch {}
        });
      }
      if (sessionsChanged) notifySessions();
    });

    ws.on('close', () => {
      const s = sessionId ? sessions.get(sessionId) : undefined;
      if (s && s.socket === ws) {
        s.socket = null;
        s.connected = false;
        notifySessions();
      }
    });
    ws.on('error', () => {});
  }

  const ready = ownServer
    ? new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, options.host ?? '0.0.0.0', () => {
          server.off('error', reject);
          resolve();
        });
      })
    : Promise.resolve();
  ready.catch(() => {}); // callers can await it; avoid unhandled rejections otherwise

  const getEvents = (sessionId?: string, type?: string): DevToolEvent[] => {
    let list: DevToolEvent[];
    if (sessionId) list = [...(sessions.get(sessionId)?.events ?? [])];
    else {
      const present = new Set<DevToolEvent>();
      for (const s of sessions.values()) s.events.forEach((e) => present.add(e));
      list = order.filter((e) => present.has(e));
    }
    return type ? list.filter((e) => e.type === type) : list;
  };

  const receiver: DevToolReceiver<any, any> = {
    ready,
    port,
    onEvent(listener) {
      const l = listener as (event: DevToolEvent) => void;
      eventListeners.add(l);
      return () => eventListeners.delete(l);
    },
    on(type, listener) {
      const l = (e: DevToolEvent) => {
        if (e.type === type) (listener as (event: DevToolEvent) => void)(e);
      };
      eventListeners.add(l);
      return () => eventListeners.delete(l);
    },
    onSessionsChange(listener) {
      sessionListeners.add(listener);
      return () => sessionListeners.delete(listener);
    },
    getSessions,
    getEvents: getEvents as DevToolReceiver<any, any>['getEvents'],
    send(sessionId, command) {
      const socket = sessions.get(sessionId)?.socket;
      if (!socket || socket.readyState !== socket.OPEN) return false;
      const envelope: CommandEnvelope<any> = { sessionId, command };
      socket.send(JSON.stringify(envelope));
      return true;
    },
    clear(sessionId) {
      if (sessionId) {
        const s = sessions.get(sessionId);
        if (s) {
          s.events = [];
          s.eventCount = 0;
        }
        order = order.filter((e) => e.sessionId !== sessionId);
      } else {
        for (const s of sessions.values()) {
          s.events = [];
          s.eventCount = 0;
        }
        order = [];
      }
      notifySessions();
    },
    close() {
      clearInterval(heartbeat);
      server.off('upgrade', onUpgrade);
      for (const ws of wss.clients) ws.terminate();
      eventListeners.clear();
      sessionListeners.clear();
      return new Promise<void>((resolve) => {
        wss.close(() => {
          if (ownServer) server.close(() => resolve());
          else resolve();
        });
      });
    },
  };
  return receiver;
}

const GLOBAL_KEY = Symbol.for('rn-devtool-bridge.receiver');

/**
 * One receiver per process. Use this in Next.js: route modules are re-evaluated
 * on hot reload, and calling createReceiver() each time would hit "port in use".
 */
export function getReceiver<E extends EventMap = {}, C extends CommandMap = {}>(options?: ReceiverOptions): DevToolReceiver<E, C> {
  const g = globalThis as Record<symbol, DevToolReceiver<any, any> | undefined>;
  return (g[GLOBAL_KEY] ??= createReceiver(options));
}
