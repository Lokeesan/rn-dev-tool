"use client";

import { JsonViewer } from "@/components/json-viewer";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { inApiGroup, isApiText } from "@/lib/rn-api-logs";
import {
  type Log,
  clearRnLogStream,
  getRnLogStreamSnapshot,
  reconnectRnLogStream,
  subscribeRnLogStream,
} from "@/lib/rn-log-stream";
import { cn } from "@/lib/utils";
import { ScrollText, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

type LogNode =
  | { kind: "entry"; log: Log }
  | { kind: "group"; log: Log; children: LogNode[]; open: boolean };

const COLOR: Record<string, string> = {
  error: "text-destructive",
  warning: "text-warning",
  warn: "text-warning",
  info: "text-sky-600 dark:text-sky-400",
  debug: "text-muted-foreground",
  startGroup: "font-semibold text-foreground",
  startGroupCollapsed: "font-semibold text-foreground",
};

const isGroupStart = (level: string) =>
  level === "startGroup" || level === "startGroupCollapsed";

const FILTERS: {
  key: string;
  label: string;
  default?: boolean;
  match: (l: Log) => boolean;
}[] = [
  { key: "error", label: "Errors", match: (l) => l.level === "error" },
  {
    key: "warning",
    label: "Warnings",
    match: (l) => l.level === "warning" || l.level === "warn",
  },
  {
    key: "log",
    label: "Logs",
    default: true,
    match: (l) => l.level === "log" || isGroupStart(l.level),
  },
  { key: "info", label: "Info", match: (l) => l.level === "info" },
];

function toTree(logs: Log[]): LogNode[] {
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
        open: log.level === "startGroup",
      };
      parent.push(group);
      stack.push({ children: group.children, depth: log.depth });
    } else {
      parent.push({ kind: "entry", log });
    }
  }
  return root;
}

function isJsonArg(v: unknown): v is object {
  return v !== null && typeof v === "object";
}

function formatLogTime(ts: number) {
  return new Date(ts).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

const LOG_ROW =
  "grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 bg-gray-100 border-1 border-gray-200 rounded-lg mb-2 py-2";

function LogTime({ ts }: { ts: number }) {
  return (
    <time
      dateTime={new Date(ts).toISOString()}
      className="shrink-0 tabular-nums text-muted-foreground px-2 text-center border-r border-gray-200"
    >
      {formatLogTime(ts)}
    </time>
  );
}

function LogLine({ log }: { log: Log }) {
  const args = log.args;
  if (!args?.length) return log.text;
  if (!args.some(isJsonArg)) return log.text;

  return (
    <span className="inline-flex max-w-full flex-col gap-0.5 align-top">
      {args.map((arg, i) =>
        isJsonArg(arg) ? (
          <JsonViewer
            key={i}
            src={arg}
            expandAll={false}
            className="max-w-full p-0"
          />
        ) : (
          <span key={i} className="whitespace-pre-wrap break-all">
            {typeof arg === "string" ? arg : String(arg)}
          </span>
        ),
      )}
    </span>
  );
}

function LogNodes({ nodes }: { nodes: LogNode[] }) {
  return nodes.map((n, i) =>
    n.kind === "group" ? (
      <details
        key={i}
        open={n.open}
        className={cn("group", COLOR[n.log.level] ?? "text-foreground")}
      >
        <summary
          style={{ paddingLeft: n.log.depth * 16 }}
          className={cn(
            LOG_ROW,
            "cursor-pointer list-none whitespace-pre-wrap break-all [&::-webkit-details-marker]:hidden",
            COLOR[n.log.level] ?? "text-foreground",
          )}
        >
          <LogTime ts={n.log.ts} />
          <LogLine log={n.log} />
        </summary>
        <LogNodes nodes={n.children} />
      </details>
    ) : (
      <div
        key={i}
        style={{ paddingLeft: n.log.depth * 16 }}
        className={cn(
          LOG_ROW,
          "whitespace-pre-wrap break-all",
          COLOR[n.log.level] ?? "text-foreground",
        )}
      >
        <LogTime ts={n.log.ts} />
        <LogLine log={n.log} />
      </div>
    ),
  );
}

const defaultFilters = new Set(FILTERS.filter((f) => f.default).map((f) => f.key));
const FILTERS_KEY = "rn-logs-filters";
const FILTER_KEYS = new Set(FILTERS.map((f) => f.key));

function loadFilters(): Set<string> {
  try {
    const raw = localStorage.getItem(FILTERS_KEY);
    if (!raw) return new Set(defaultFilters);
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set(defaultFilters);
    return new Set(
      parsed.filter((k): k is string => typeof k === "string" && FILTER_KEYS.has(k)),
    );
  } catch {
    return new Set(defaultFilters);
  }
}

function saveFilters(active: Set<string>) {
  try {
    localStorage.setItem(FILTERS_KEY, JSON.stringify([...active]));
  } catch {
    // shortcut: ignore quota / private mode
  }
}

export function RnLogs() {
  const snap = getRnLogStreamSnapshot();
  const [logs, setLogs] = useState<Log[]>(() => snap.logs);
  const [status, setStatus] = useState(() => snap.status);
  const [active, setActive] = useState<Set<string>>(loadFilters);
  const [query, setQuery] = useState("");
  const bottom = useRef<HTMLDivElement>(null);

  const toggleFilter = (key: string) =>
    setActive((prev) => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      saveFilters(next);
      return next;
    });

  const apiFlags = inApiGroup(logs);
  const q = query.trim().toLowerCase();
  const visible = logs.filter((l, i) => {
    if (apiFlags[i] || isApiText(l.text)) return false;
    const levelOk =
      active.size === FILTERS.length ||
      FILTERS.some((f) => active.has(f.key) && f.match(l));
    if (!levelOk) return false;
    return !q || l.text.toLowerCase().includes(q);
  });

  useEffect(() => subscribeRnLogStream((nextLogs, nextStatus) => {
    setLogs(nextLogs);
    setStatus(nextStatus);
  }), []);

  useEffect(() => {
    bottom.current?.scrollIntoView();
  }, [logs]);

  const connected = status.startsWith("Connected");

  return (
    <div className="flex h-dvh min-h-0 flex-col">
      <header className="flex shrink-0 items-center justify-between gap-4 border-b border-border bg-card px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex items-center gap-2">
            <ScrollText className="h-5 w-5" />
            <span className="font-semibold tracking-tight">RN Logs</span>
          </div>
          <span
            className={cn(
              "flex min-w-0 items-center gap-1.5 truncate text-xs",
              connected ? "text-success" : "text-warning",
            )}
          >
            <span
              className={cn(
                "size-1.5 shrink-0 rounded-full",
                connected ? "bg-success" : "animate-pulse bg-warning",
              )}
            />
            <span className="truncate">{status}</span>
          </span>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="secondary" size="sm" onClick={clearRnLogStream}>
            Clear
          </Button>
          <Button variant="secondary" size="sm" onClick={reconnectRnLogStream}>
            Reconnect
          </Button>
          <ThemeToggle />
        </div>
      </header>

      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border bg-card px-4 py-2">
        <div className="relative min-w-[10rem] flex-1 basis-40">
          <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search logs…"
            aria-label="Search logs"
            className="h-7 w-full rounded-md border border-border bg-background py-1 pr-7 pl-7 text-xs outline-none placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-foreground/20"
          />
          {query ? (
            <button
              type="button"
              aria-label="Clear search"
              className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
              onClick={() => setQuery("")}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
        {FILTERS.map(({ key, label }) => (
          <Button
            key={key}
            variant={active.has(key) ? "default" : "ghost"}
            className="h-6 rounded-full px-2.5 text-xs"
            onClick={() => toggleFilter(key)}
          >
            {label}
          </Button>
        ))}
        <Button
          variant="secondary"
          className="h-6 rounded-full px-2.5 text-xs"
          onClick={() => {
            const next = new Set<string>();
            setActive(next);
            saveFilters(next);
            setQuery("");
          }}
        >
          Reset
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto bg-background p-4 font-mono text-xs leading-5">
        {visible.length === 0 ? (
          <p className="text-muted-foreground">
            <span className="text-foreground">$</span>{" "}
            {q ? "no matching logs" : "waiting for metro output…"}
          </p>
        ) : (
          <LogNodes nodes={toTree(visible)} />
        )}
        <div ref={bottom} />
      </div>
    </div>
  );
}