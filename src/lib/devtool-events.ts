// Client-side store for rn-devtool-bridge events, fed by /api/rn-events (SSE).
// One shared EventSource for the whole dashboard, like rn-log-stream.
import type { AnyEvent, AnyCommand } from "rn-devtool-bridge/protocol";

export type DevtoolSession = {
  id: string;
  hello: { appName?: string; appVersion?: string; platform?: string; [k: string]: unknown } | null;
  connected: boolean;
  connectedAt: number;
  lastEventAt: number;
  eventCount: number;
};

type Listener = (events: AnyEvent[], sessions: DevtoolSession[], status: string) => void;

const MAX_EVENTS = 5000;
const listeners = new Set<Listener>();
let events: AnyEvent[] = [];
let sessions: DevtoolSession[] = [];
let status = "Connecting…";
let es: EventSource | null = null;

function notify() {
  for (const l of listeners) l(events, sessions, status);
}

function statusText() {
  const live = sessions.filter((s) => s.connected);
  if (!live.length) return "Waiting for app (rn-devtool-bridge)…";
  const names = live.map((s) => s.hello?.appName ?? "app").join(", ");
  return `Connected: ${names}`;
}

function push(list: AnyEvent[]) {
  if (!list.length) return;
  events = [...events, ...list].slice(-MAX_EVENTS);
  notify();
}

function connect() {
  es?.close();
  status = "Connecting…";
  notify();
  es = new EventSource("/api/rn-events");
  es.addEventListener("sessions", (e) => {
    sessions = JSON.parse((e as MessageEvent).data);
    status = statusText();
    notify();
  });
  es.addEventListener("history", (e) => {
    events = (JSON.parse((e as MessageEvent).data) as AnyEvent[]).slice(-MAX_EVENTS);
    notify();
  });
  es.addEventListener("events", (e) => push(JSON.parse((e as MessageEvent).data)));
  es.onerror = () => {
    status = "Dashboard server unreachable, retrying…";
    notify(); // EventSource reconnects by itself
  };
}

export function getDevtoolSnapshot() {
  return { events, sessions, status };
}

export function subscribeDevtoolEvents(listener: Listener) {
  listeners.add(listener);
  if (!es || es.readyState === EventSource.CLOSED) connect();
  listener(events, sessions, status);
  return () => {
    listeners.delete(listener);
  };
}

export async function clearDevtoolEvents(sessionId?: string) {
  events = sessionId ? events.filter((e) => e.sessionId !== sessionId) : [];
  notify();
  await fetch("/api/rn-command", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ clear: true, sessionId }),
  }).catch(() => {});
}

export function reconnectDevtoolEvents() {
  connect();
}

export async function sendDevtoolCommand(sessionId: string, command: AnyCommand | { type: string; [k: string]: unknown }) {
  const res = await fetch("/api/rn-command", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId, command }),
  });
  return (await res.json()) as { ok: boolean; error?: string };
}
