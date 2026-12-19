import { metroDeviceQueryString, subscribeMetroDevice } from "@/lib/metro-device";

export type Log = {
  level: string;
  ts: number;
  text: string;
  args?: unknown[];
  depth: number;
};

type StreamListener = (logs: Log[], status: string) => void;

const streamListeners = new Set<StreamListener>();
let streamLogs: Log[] = [];
let streamStatus = "Connecting…";
let streamDepth = 0;
let streamEs: EventSource | null = null;
let clearedAt = 0;
let deviceListenerRegistered = false;

function registerDeviceListener() {
  if (deviceListenerRegistered) return;
  deviceListenerRegistered = true;
  subscribeMetroDevice(() => {
    reconnectRnLogStream();
  });
}

const isGroupStart = (level: string) =>
  level === "startGroup" || level === "startGroupCollapsed";

function emitStream() {
  for (const l of streamListeners) l(streamLogs, streamStatus);
}

function sameLog(a: Log, b: Omit<Log, "depth">) {
  return a.ts === b.ts && a.level === b.level && a.text === b.text;
}

export function getRnLogStreamSnapshot() {
  return { logs: streamLogs, status: streamStatus };
}

export function subscribeRnLogStream(listener: StreamListener) {
  streamListeners.add(listener);
  ensureRnLogStream();
  listener(streamLogs, streamStatus);
  return () => {
    streamListeners.delete(listener);
  };
}

export function clearRnLogStream() {
  clearedAt = Date.now();
  streamLogs = [];
  streamDepth = 0;
  emitStream();
}

function connectStream() {
  streamEs?.close();
  streamEs = new EventSource(`/api/rn-logs${metroDeviceQueryString()}`);
  streamStatus = "Connecting…";
  streamDepth = 0;
  emitStream();
  streamEs.addEventListener("status", (e) => {
    streamStatus = JSON.parse(e.data);
    emitStream();
  });
  streamEs.addEventListener("log", (e) => {
    const raw = JSON.parse(e.data) as Omit<Log, "depth">;
    if (raw.ts <= clearedAt) return;
    if (raw.level === "endGroup") {
      streamDepth = Math.max(0, streamDepth - 1);
      return;
    }
    if (streamLogs.some((x) => sameLog(x, raw))) return;
    const depth = streamDepth;
    if (isGroupStart(raw.level)) streamDepth++;
    streamLogs = [...streamLogs, { ...raw, depth }].slice(-2000);
    emitStream();
  });
  streamEs.onerror = () => streamEs?.close();
}

export function ensureRnLogStream() {
  registerDeviceListener();
  if (!streamEs || streamEs.readyState === EventSource.CLOSED) connectStream();
}

export function reconnectRnLogStream() {
  clearedAt = 0;
  streamLogs = [];
  streamDepth = 0;
  connectStream();
}