import type { Log } from "@/lib/rn-log-stream";

export const isApiText = (text: string) =>
  /METHOD:\s*(GET|POST|PUT|PATCH|DELETE)\b/i.test(text);

export function inApiGroup(logs: Log[]): boolean[] {
  const isGroupStart = (level: string) =>
    level === "startGroup" || level === "startGroupCollapsed";
  const out: boolean[] = [];
  const stack: { depth: number; api: boolean }[] = [];
  for (const l of logs) {
    while (stack.length && stack.at(-1)!.depth >= l.depth) stack.pop();
    const api = isApiText(l.text) || (stack.at(-1)?.api ?? false);
    out.push(api);
    if (isGroupStart(l.level)) stack.push({ depth: l.depth, api });
  }
  return out;
}

export type LogNode =
  | { kind: "entry"; log: Log }
  | { kind: "group"; log: Log; children: LogNode[] };

function isGroupStart(level: string) {
  return level === "startGroup" || level === "startGroupCollapsed";
}

export function logsToTree(logs: Log[]): LogNode[] {
  const root: LogNode[] = [];
  const stack: { children: LogNode[]; depth: number }[] = [
    { children: root, depth: -1 },
  ];
  for (const log of logs) {
    while (stack.length > 1 && stack.at(-1)!.depth >= log.depth) stack.pop();
    const parent = stack.at(-1)!.children;
    if (isGroupStart(log.level)) {
      const group: LogNode = {
        kind: "group",
        log,
        children: [],
      };
      parent.push(group);
      stack.push({ children: group.children, depth: log.depth });
    } else {
      parent.push({ kind: "entry", log });
    }
  }
  return root;
}

function collectTexts(nodes: LogNode[]): string[] {
  const out: string[] = [];
  for (const n of nodes) {
    out.push(n.log.text);
    if (n.kind === "group") out.push(...collectTexts(n.children));
  }
  return out;
}

function collectEntryLogs(nodes: LogNode[]): Log[] {
  const out: Log[] = [];
  for (const n of nodes) {
    if (n.kind === "entry") out.push(n.log);
    else out.push(...collectEntryLogs(n.children));
  }
  return out;
}

function labeledArgFromApiGroup(node: LogNode, label: string): unknown | null {
  if (node.kind !== "group") return null;
  for (const log of collectEntryLogs(node.children)) {
    const args = log.args;
    if (args && args.length >= 2 && args[0] === label) return args[1];
    if (args && args.length >= 2 && log.text.startsWith(label)) return args[1];
  }
  return null;
}

/** `console.log("payload", params)` inside an API log group. */
export function payloadFromApiGroup(node: LogNode): unknown | null {
  return labeledArgFromApiGroup(node, "payload");
}

/** `console.log("response", data)` inside an API log group. */
export function responseDataFromApiGroup(node: LogNode): unknown | null {
  return labeledArgFromApiGroup(node, "response");
}

function extractCurl(text: string): string | null {
  const m = text.match(/curl\b[\s\S]*/i);
  return m ? m[0].trim() : null;
}

export function curlFromApiGroup(node: LogNode): string | null {
  if (node.kind !== "group" || !isApiText(node.log.text)) return null;
  return extractCurl(collectTexts(node.children).join("\n"));
}

export type ApiRequestStatus = "success" | "error";

export type ApiRequestRow = {
  id: string;
  ts: number;
  method: string;
  path: string;
  summary: string;
  status: ApiRequestStatus | null;
  curl: string | null;
  endpointKey: string;
  groupText: string;
  payloadData: unknown | null;
  responseData: unknown | null;
};

export function parseApiSummary(text: string): {
  method: string;
  path: string;
  status: ApiRequestStatus | null;
} {
  const withStatus = text.match(
    /METHOD:\s*(GET|POST|PUT|PATCH|DELETE)\s+STATUS:\s*(Error|Success)\s+(.*)/i,
  );
  if (withStatus) {
    return {
      method: withStatus[1]!.toUpperCase(),
      status:
        withStatus[2]!.toLowerCase() === "error" ? "error" : "success",
      path: (withStatus[3] ?? "").trim() || text,
    };
  }

  const m = text.match(/METHOD:\s*(GET|POST|PUT|PATCH|DELETE)\s*(.*)/i);
  if (m) {
    return {
      method: m[1]!.toUpperCase(),
      status: null,
      path: (m[2] ?? "").trim() || text,
    };
  }
  return { method: "—", path: text, status: null };
}

function collectApiGroups(nodes: LogNode[]): Extract<LogNode, { kind: "group" }>[] {
  const out: Extract<LogNode, { kind: "group" }>[] = [];
  for (const n of nodes) {
    if (n.kind === "group") {
      if (isApiText(n.log.text)) out.push(n);
      else out.push(...collectApiGroups(n.children));
    }
  }
  return out;
}

export function apiRequestsFromLogs(logs: Log[]): ApiRequestRow[] {
  const rows = collectApiGroups(logsToTree(logs)).map((g) => {
    const { method, path, status } = parseApiSummary(g.log.text);
    const endpointKey = path.split("{")[0] ?? path;
    return {
      id: `${g.log.ts}-${g.log.text.slice(0, 48)}`,
      ts: g.log.ts,
      method,
      path,
      status,
      summary: g.log.text,
      curl: curlFromApiGroup(g),
      endpointKey,
      groupText: collectTexts(g.children).join("\n"),
      payloadData: payloadFromApiGroup(g),
      responseData: responseDataFromApiGroup(g),
    };
  });
  return rows.sort((a, b) => b.ts - a.ts);
}

export function endpointCallCount(
  rows: ApiRequestRow[],
  endpointKey: string,
): number {
  return rows.filter((r) => r.endpointKey === endpointKey).length;
}
// ---------- rows from rn-devtool-bridge events ----------

type BridgeApiEvent = {
  type: string;
  sessionId: string;
  timestamp: number;
  payload: {
    requestId: string;
    method?: string;
    url?: string;
    status?: number;
    body?: unknown;
    curl?: string;
    durationMs?: number;
    message?: string;
    kind?: string;
  };
};

function pathOf(url: string): string {
  try {
    const u = new URL(url);
    return u.pathname + u.search;
  } catch {
    return url;
  }
}

/** Network rows from API_REQUEST / API_RESPONSE / API_ERROR events, newest first. */
export function apiRequestsFromEvents(events: readonly { type: string }[]): ApiRequestRow[] {
  const byId = new Map<string, ApiRequestRow & { durationMs?: number; httpStatus?: number }>();
  for (const raw of events) {
    if (raw.type !== "API_REQUEST" && raw.type !== "API_RESPONSE" && raw.type !== "API_ERROR") continue;
    const e = raw as BridgeApiEvent;
    const key = `${e.sessionId}:${e.payload.requestId}`;
    if (e.type === "API_REQUEST") {
      const url = e.payload.url ?? "";
      const path = pathOf(url);
      const method = (e.payload.method ?? "GET").toUpperCase();
      byId.set(key, {
        id: key,
        ts: e.timestamp,
        method,
        path,
        summary: `${method} ${url}`,
        status: null,
        curl: e.payload.curl ?? null,
        endpointKey: path.split("?")[0] ?? path,
        groupText: e.payload.curl ?? "",
        payloadData: e.payload.body ?? null,
        responseData: null,
      });
      continue;
    }
    const row = byId.get(key);
    if (!row) continue;
    row.durationMs = e.payload.durationMs;
    if (e.type === "API_RESPONSE") {
      const code = e.payload.status ?? 0;
      row.httpStatus = code;
      row.status = code >= 200 && code < 400 ? "success" : "error";
      row.responseData = e.payload.body ?? null;
      row.summary = `${row.method} ${code} ${row.path} (${e.payload.durationMs ?? "?"} ms)`;
    } else {
      row.status = "error";
      row.responseData = { error: e.payload.kind, message: e.payload.message };
      row.summary = `${row.method} ${e.payload.kind ?? "error"} ${row.path}`;
    }
    row.curl = e.payload.curl ?? row.curl;
  }
  return [...byId.values()].sort((a, b) => b.ts - a.ts);
}
