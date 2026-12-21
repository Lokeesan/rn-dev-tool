"use client";

import { RequestDetailDrawer } from "@/components/request-detail-drawer";
import { ThemeToggle } from "@/components/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAppStore } from "@/lib/store";
import {
  type ApiRequestRow,
  apiRequestsFromEvents,
  apiRequestsFromLogs,
  endpointCallCount,
} from "@/lib/rn-api-logs";
import {
  clearDevtoolEvents,
  getDevtoolSnapshot,
  reconnectDevtoolEvents,
  subscribeDevtoolEvents,
} from "@/lib/devtool-events";
import {
  type Log,
  clearRnLogStream,
  getRnLogStreamSnapshot,
  reconnectRnLogStream,
  subscribeRnLogStream,
} from "@/lib/rn-log-stream";
import { cn } from "@/lib/utils";
import { Code, ExternalLink, Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useDeferredValue, useEffect, useMemo, useState } from "react";

type MethodBadgeVariant =
  | "default"
  | "warning"
  | "destructive"
  | "success";

const METHOD_BADGE: Record<
  string,
  { variant: MethodBadgeVariant; className?: string }
> = {
  GET: { variant: "success" },
  POST: { variant: "warning" },
  DELETE: { variant: "destructive" },
  PUT: {
    variant: "default",
    className: "bg-sky-500/15 text-sky-700 dark:text-sky-400",
  },
  PATCH: {
    variant: "default",
    className: "bg-sky-500/15 text-sky-700 dark:text-sky-400",
  },
};

function callHeatClass(count: number): string {
  if (count < 5) return "";
  if (count < 10) return "bg-warning/15";
  if (count < 20) return "bg-destructive/15";
  return "bg-destructive/30";
}

function heatBarClass(count: number): string {
  if (count < 5) return "bg-success";
  if (count < 10) return "bg-warning";
  if (count < 20) return "bg-orange-600";
  return "bg-destructive";
}

function statusCellClass(status: ApiRequestRow["status"]): string {
  if (status === "error") return "bg-destructive/20 text-destructive";
  if (status === "success") return "bg-success/20 text-success";
  return "text-muted-foreground";
}

export function RnRequests() {
  const router = useRouter();
  const setCurlInput = useAppStore((s) => s.setCurlInput);
  const setResponse = useAppStore((s) => s.setResponse);
  const snap = getRnLogStreamSnapshot();
  const [logs, setLogs] = useState<Log[]>(() => snap.logs);
  const [status, setStatus] = useState(() => snap.status);
  const bridgeSnap = getDevtoolSnapshot();
  const [bridgeEvents, setBridgeEvents] = useState(() => bridgeSnap.events);
  const [bridgeStatus, setBridgeStatus] = useState(() => bridgeSnap.status);
  const [bridgeLive, setBridgeLive] = useState(() => bridgeSnap.sessions.some((s) => s.connected));
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const openInStudio = (curl: string) => {
    setCurlInput(curl);
    setResponse(null, null);
    router.push("/");
  };

  useEffect(() => subscribeRnLogStream((nextLogs, nextStatus) => {
    setLogs(nextLogs);
    setStatus(nextStatus);
  }), []);

  useEffect(() => subscribeDevtoolEvents((nextEvents, sessions, nextStatus) => {
    setBridgeEvents(nextEvents);
    setBridgeStatus(nextStatus);
    setBridgeLive(sessions.some((s) => s.connected));
  }), []);

  // rn-devtool-bridge events first; console-log groups still work for apps without the emitter.
  const allRows = useMemo(
    () =>
      [...apiRequestsFromEvents(bridgeEvents), ...apiRequestsFromLogs(logs)].sort(
        (a, b) => b.ts - a.ts,
      ),
    [bridgeEvents, logs],
  );

  const rows = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return allRows;
    return allRows.filter((r) => {
      const hay = [r.method, r.path, r.summary, r.status ?? ""]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [allRows, deferredQuery]);

  const connected = bridgeLive || status.startsWith("Connected");
  const headerStatus = bridgeLive ? bridgeStatus : status;

  const selectedRow = useMemo(
    () => rows.find((r) => r.id === selectedId) ?? null,
    [rows, selectedId],
  );

  const selectedEndpointCalls = useMemo(() => {
    if (!selectedRow) return 0;
    return endpointCallCount(allRows, selectedRow.endpointKey);
  }, [allRows, selectedRow]);

  return (
    <div className="flex h-dvh min-h-0 flex-col">
      <header className="flex shrink-0 items-center justify-between gap-4 border-b border-border bg-card px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex items-center gap-2">
            <Code className="h-5 w-5" />
            <span className="font-semibold tracking-tight">RN Requests</span>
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
            <span className="truncate">{headerStatus}</span>
          </span>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              clearRnLogStream();
              void clearDevtoolEvents();
            }}
          >
            Clear
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              reconnectRnLogStream();
              reconnectDevtoolEvents();
            }}
          >
            Reconnect
          </Button>
          <ThemeToggle />
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[11px] text-muted-foreground">
            API calls from rn-devtool-bridge, plus Metro console groups (🌐 METHOD: … STATUS: …)
          </p>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter method / path…"
              aria-label="Filter API requests"
              className="h-8 w-52 rounded-md border border-border bg-background py-1 pr-7 pl-7 text-xs outline-none placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-foreground/20"
            />
            {query ? (
              <button
                type="button"
                aria-label="Clear filter"
                className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
                onClick={() => setQuery("")}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        </div>

        <section className="min-h-0 flex-1 rounded-lg border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border px-3 py-2">
            <h2 className="text-[11px] font-medium text-muted-foreground">
              Requests ({rows.length})
            </h2>
          </div>
          <div className="overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-card text-[11px] text-muted-foreground">
                <tr className="border-b border-border">
                  <th className="px-3 py-2 font-medium tabular-nums">#</th>
                  <th className="px-3 py-2 font-medium">Method</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">Path</th>
                  <th className="px-3 py-2 font-medium tabular-nums">Time</th>
                  <th className="px-3 py-2 font-medium tabular-nums">
                    Endpoint calls
                  </th>
                  <th className="px-3 py-2 font-medium">Heat</th>
                  <th className="px-3 py-2 font-medium">Studio</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={9}
                      className="px-3 py-6 text-center text-muted-foreground"
                    >
                      {deferredQuery.trim()
                        ? "No matching requests"
                        : "waiting for API calls…"}
                    </td>
                  </tr>
                ) : (
                  rows.map((r: ApiRequestRow, index) => {
                    const calls = endpointCallCount(allRows, r.endpointKey);
                    const heat = Math.min(100, (calls / 20) * 100);
                    return (
                      <tr
                        key={r.id}
                        role="button"
                        tabIndex={0}
                        className={cn(
                          "cursor-pointer border-b border-border/70 hover:bg-accent/50",
                          callHeatClass(calls),
                          calls >= 20 && "bg-destructive/10",
                          selectedId === r.id && "bg-accent/70",
                        )}
                        onClick={() => setSelectedId(r.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelectedId(r.id);
                          }
                        }}
                      >
                        <td className="px-3 font-mono tabular-nums text-muted-foreground">
                          {rows.length - index}
                        </td>
                        <td className="px-3">
                          <Badge
                            variant={
                              (METHOD_BADGE[r.method] ?? { variant: "default" })
                                .variant
                            }
                            className={cn(
                              "font-mono uppercase",
                              METHOD_BADGE[r.method]?.className,
                            )}
                          >
                            {r.method}
                          </Badge>
                        </td>
                        <td
                          className={cn(
                            "px-0 font-medium capitalize text-center",
                            statusCellClass(r.status),
                          )}
                        >
                          {r.status ?? "—"}
                        </td>
                        <td
                          className="max-w-md truncate px-3 font-mono"
                          title={r.endpointKey}
                        >
                          {r.endpointKey}
                        </td>
                        <td className="px-3 font-mono tabular-nums text-muted-foreground">
                          {new Date(r.ts).toLocaleTimeString()}
                        </td>
                        <td className="px-3 font-mono tabular-nums">
                          {calls}
                        </td>
                        <td className="px-3">
                          <div className="h-1.5 w-24 overflow-hidden rounded-full bg-muted">
                            <div
                              className={cn(
                                "h-full rounded-full",
                                heatBarClass(calls),
                              )}
                              style={{ width: `${heat}%` }}
                            />
                          </div>
                        </td>
                        <td className="px-3">
                          {r.curl ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2 text-xs"
                              onClick={(e) => {
                                e.stopPropagation();
                                openInStudio(r.curl!);
                              }}
                            >
                              <ExternalLink className="mr-1 h-3.5 w-3.5" />
                              Open
                            </Button>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <RequestDetailDrawer
        open={selectedId !== null}
        row={selectedRow}
        endpointCalls={selectedEndpointCalls}
        onClose={() => setSelectedId(null)}
        onOpenInStudio={(curl) => {
          openInStudio(curl);
          setSelectedId(null);
        }}
      />
    </div>
  );
}