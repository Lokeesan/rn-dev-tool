"use client";

import { ThemeToggle } from "@/components/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { appendMetroTargetId, subscribeMetroDevice } from "@/lib/metro-device";
import { cn } from "@/lib/utils";
import {
  Flame,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type ProfilerComponent = {
  id: string;
  name: string;
  componentName: string;
  displayName: string;
  screenName: string | null;
  renders: number;
  instances: number;
  totalMs: number;
  selfBaseMs: number;
  hot: boolean;
};

type ProfilerOk = {
  ok: true;
  title: string;
  fetchedAt: number;
  commits: number;
  startedAt?: number;
  rootCount: number;
  components: ProfilerComponent[];
  hottest?: string;
  hottestScreen?: string | null;
  hottestId?: string;
};

type ProfilerErr = {
  ok: false;
  title?: string;
  error: string;
};

type ProfilerPayload = ProfilerOk | ProfilerErr;

const HOT = "#ea580c";
const BAR = "#52525b";
const BAR_MUTED = "#a1a1aa";

export function RnProfiler() {
  const [payload, setPayload] = useState<ProfilerPayload | null>(null);
  const [status, setStatus] = useState("Idle");
  const [loading, setLoading] = useState(false);
  const [auto, setAuto] = useState(false);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"renders" | "ms" | "instances">("renders");
  const abortRef = useRef<AbortController | null>(null);

  const fetchProfile = useCallback(async (opts?: {
    silent?: boolean;
    reset?: boolean;
  }) => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    if (!opts?.silent) {
      setLoading(true);
      setStatus("Connecting…");
    }
    try {
      const qs = appendMetroTargetId({ top: "40" });
      if (opts?.reset) qs.set("reset", "1");
      const res = await fetch(`/api/rn-profiler?${qs}`, { signal: ac.signal });
      const data = (await res.json()) as ProfilerPayload;
      setPayload(data);
      if (data.ok) {
        setStatus(
          `Connected to ${data.title} · ${data.commits} commits · ${data.rootCount} roots`,
        );
      } else {
        setStatus(data.title ? `Connected to ${data.title}` : "Disconnected");
      }
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setPayload({
        ok: false,
        error: (err as Error).message || "Request failed",
      });
      setStatus("Disconnected");
    } finally {
      if (!opts?.silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchProfile();
    return () => abortRef.current?.abort();
  }, [fetchProfile]);

  useEffect(() => subscribeMetroDevice(() => void fetchProfile({ silent: true })), [
    fetchProfile,
  ]);

  useEffect(() => {
    if (!auto) return;
    const id = setInterval(() => void fetchProfile({ silent: true }), 2000);
    return () => clearInterval(id);
  }, [auto, fetchProfile]);

  const connected = status.startsWith("Connected");
  const deferredQuery = useDeferredValue(query);

  const rows = useMemo(() => {
    if (!payload?.ok) return [] as ProfilerComponent[];
    const q = deferredQuery.trim().toLowerCase();
    let list = payload.components;
    if (q) {
      list = list.filter((c) => {
        const hay = [
          c.displayName,
          c.componentName,
          c.screenName ?? "",
          c.name,
        ]
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      });
    }
    const sorted = [...list].sort((a, b) => {
      if (sort === "ms") return b.totalMs - a.totalMs;
      if (sort === "instances") return b.instances - a.instances;
      return b.renders - a.renders || b.totalMs - a.totalMs;
    });
    return sorted;
  }, [payload, deferredQuery, sort]);

  const chartData = useMemo(() => {
    const hotId = payload?.ok ? payload.hottestId : undefined;
    return rows.slice(0, 12).map((c) => {
      const label = c.displayName || c.componentName;
      return {
        name: label.length > 18 ? `${label.slice(0, 16)}…` : label,
        fullName: label,
        componentName: c.componentName,
        screenName: c.screenName,
        id: c.id,
        renders: c.renders,
        ms: c.totalMs,
        hot: c.hot || c.id === hotId,
      };
    });
  }, [rows, payload]);

  const hottest = payload?.ok ? payload.hottest : undefined;
  const hottestScreen = payload?.ok ? payload.hottestScreen : null;
  const hottestId = payload?.ok ? payload.hottestId : undefined;
  const maxRenders = rows[0]?.renders || 1;

  return (
    <div className="flex h-dvh min-h-0 flex-col">
      <header className="flex shrink-0 items-center justify-between gap-4 border-b border-border bg-card px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex items-center gap-2">
            <Flame className="h-5 w-5" />
            <span className="font-semibold tracking-tight">RN Profiler</span>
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
          <Button
            variant={auto ? "default" : "secondary"}
            size="sm"
            onClick={() => setAuto((v) => !v)}
          >
            Auto
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={loading}
            onClick={() => void fetchProfile({ reset: true })}
            title="Reset commit counters on device"
          >
            <RotateCcw className="mr-1 h-3.5 w-3.5" />
            Reset
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={loading}
            onClick={() => void fetchProfile()}
          >
            <RefreshCw
              className={cn("mr-1 h-3.5 w-3.5", loading && "animate-spin")}
            />
            Refresh
          </Button>
          <ThemeToggle />
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-4">
        {loading && !payload && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-background/60">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        )}

        {!payload ? (
          <p className="font-mono text-xs text-muted-foreground">
            <span className="text-foreground">$</span> reading fiber tree via
            Metro…
          </p>
        ) : !payload.ok ? (
          <div className="space-y-2 font-mono text-xs">
            <p className="text-destructive">{payload.error}</p>
            <p className="text-muted-foreground">
              Needs a Metro-connected __DEV__ app with React DevTools hook.
              Interact with the app after the first Refresh so commit counters
              accumulate, then Refresh again.
            </p>
            <p className="text-muted-foreground">
              Note: Metro allows one debugger at a time — Refresh briefly steals
              the slot from RN Logs if that page is open.
            </p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-[11px] font-medium text-muted-foreground">
                  Hottest re-render
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  {hottest ? (
                    <>
                      <Flame className="h-4 w-4 text-orange-600" />
                      <span className="font-mono text-lg font-semibold tracking-tight">
                        {hottest}
                      </span>
                      {hottestScreen ? (
                        <Badge variant="default">{hottestScreen}</Badge>
                      ) : null}
                      <Badge variant="warning">top</Badge>
                    </>
                  ) : (
                    <span className="text-sm text-muted-foreground">
                      Interact with the app to capture commits
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {payload.commits} commits tracked
                  {payload.startedAt
                    ? ` · since ${new Date(payload.startedAt).toLocaleTimeString()}`
                    : ""}
                  {" · "}
                  snapshot {new Date(payload.fetchedAt).toLocaleTimeString()}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Filter name / screen…"
                    aria-label="Filter by component, display, or screen name"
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
                <div className="flex rounded-md border border-border p-0.5">
                  {(
                    [
                      ["renders", "Renders"],
                      ["ms", "Time"],
                      ["instances", "Instances"],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setSort(key)}
                      className={cn(
                        "rounded px-2.5 py-1 text-xs",
                        sort === key
                          ? "bg-accent font-medium"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid min-h-0 gap-4 lg:grid-cols-2">
              <section className="rounded-lg border border-border bg-card p-3">
                <h2 className="mb-2 text-[11px] font-medium text-muted-foreground">
                  Re-renders by component
                </h2>
                <div className="h-64 w-full">
                  {chartData.length === 0 ? (
                    <p className="flex h-full items-center justify-center text-xs text-muted-foreground">
                      No render data yet — tap around in the app, then Refresh
                    </p>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={chartData}
                        layout="vertical"
                        margin={{ top: 4, right: 12, left: 8, bottom: 4 }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          horizontal={false}
                          className="stroke-border"
                        />
                        <XAxis
                          type="number"
                          tick={{ fontSize: 10 }}
                          className="fill-muted-foreground"
                        />
                        <YAxis
                          type="category"
                          dataKey="name"
                          width={110}
                          tick={{ fontSize: 10 }}
                          className="fill-muted-foreground"
                        />
                        <Tooltip
                          contentStyle={{
                            fontSize: 12,
                            borderRadius: 8,
                            border: "1px solid var(--border)",
                            background: "var(--card)",
                            color: "var(--card-foreground)",
                          }}
                          formatter={(value) => [
                            value ?? 0,
                            sort === "ms" ? "ms" : "renders",
                          ]}
                          labelFormatter={(_, items) => {
                            const p = items?.[0]?.payload as
                              | (typeof chartData)[number]
                              | undefined;
                            if (!p) return "";
                            return [
                              p.fullName,
                              p.componentName !== p.fullName
                                ? `component: ${p.componentName}`
                                : null,
                              p.screenName ? `screen: ${p.screenName}` : null,
                            ]
                              .filter(Boolean)
                              .join(" · ");
                          }}
                        />
                        <Bar
                          dataKey={sort === "ms" ? "ms" : "renders"}
                          radius={[0, 4, 4, 0]}
                          maxBarSize={18}
                        >
                          {chartData.map((entry) => (
                            <Cell
                              key={entry.id}
                              fill={entry.hot ? HOT : BAR}
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </section>

              <section className="rounded-lg border border-border bg-card p-3">
                <h2 className="mb-2 text-[11px] font-medium text-muted-foreground">
                  Render time (ms)
                </h2>
                <div className="h-64 w-full">
                  {chartData.every((c) => c.ms === 0) ? (
                    <p className="flex h-full items-center justify-center text-xs text-muted-foreground">
                      Durations appear after commits with profiler timers
                      (dev builds)
                    </p>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={chartData}
                        margin={{ top: 8, right: 8, left: 0, bottom: 48 }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          vertical={false}
                          className="stroke-border"
                        />
                        <XAxis
                          dataKey="name"
                          interval={0}
                          angle={-35}
                          textAnchor="end"
                          tick={{ fontSize: 9 }}
                          className="fill-muted-foreground"
                        />
                        <YAxis
                          tick={{ fontSize: 10 }}
                          className="fill-muted-foreground"
                        />
                        <Tooltip
                          contentStyle={{
                            fontSize: 12,
                            borderRadius: 8,
                            border: "1px solid var(--border)",
                            background: "var(--card)",
                            color: "var(--card-foreground)",
                          }}
                          formatter={(value) => [value ?? 0, "ms"]}
                          labelFormatter={(_, items) => {
                            const p = items?.[0]?.payload as
                              | (typeof chartData)[number]
                              | undefined;
                            if (!p) return "";
                            return [
                              p.fullName,
                              p.screenName ? `screen: ${p.screenName}` : null,
                            ]
                              .filter(Boolean)
                              .join(" · ");
                          }}
                        />
                        <Bar dataKey="ms" radius={[4, 4, 0, 0]} maxBarSize={28}>
                          {chartData.map((entry) => (
                            <Cell
                              key={entry.id}
                              fill={entry.hot ? HOT : BAR_MUTED}
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </section>
            </div>

            <section className="min-h-0 flex-1 rounded-lg border border-border bg-card">
              <div className="flex items-center justify-between border-b border-border px-3 py-2">
                <h2 className="text-[11px] font-medium text-muted-foreground">
                  Components ({rows.length})
                </h2>
                {loading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
                ) : null}
              </div>
              <div className="overflow-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-card text-[11px] text-muted-foreground">
                    <tr className="border-b border-border">
                      <th className="px-3 py-2 font-medium">Display name</th>
                      <th className="px-3 py-2 font-medium">Component</th>
                      <th className="px-3 py-2 font-medium">Screen</th>
                      <th className="px-3 py-2 font-medium tabular-nums">
                        Renders
                      </th>
                      <th className="px-3 py-2 font-medium tabular-nums">
                        Time (ms)
                      </th>
                      <th className="px-3 py-2 font-medium tabular-nums">
                        Instances
                      </th>
                      <th className="px-3 py-2 font-medium">Heat</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="px-3 py-6 text-center text-muted-foreground"
                        >
                          No matching components
                        </td>
                      </tr>
                    ) : (
                      rows.map((c) => {
                        const isHot = c.hot || c.id === hottestId;
                        const heat =
                          maxRenders > 0
                            ? Math.min(100, (c.renders / maxRenders) * 100)
                            : 0;
                        const sameName =
                          c.displayName === c.componentName;
                        return (
                          <tr
                            key={c.id}
                            className={cn(
                              "border-b border-border/70 hover:bg-accent/50",
                              isHot && "bg-orange-500/5",
                            )}
                          >
                            <td className="px-3 py-2">
                              <div className="flex items-center gap-2">
                                {isHot ? (
                                  <Flame className="h-3.5 w-3.5 shrink-0 text-orange-600" />
                                ) : (
                                  <span className="inline-block w-3.5" />
                                )}
                                <span
                                  className={cn(
                                    "font-mono",
                                    isHot &&
                                      "font-semibold text-orange-700 dark:text-orange-400",
                                  )}
                                >
                                  {c.displayName}
                                </span>
                              </div>
                            </td>
                            <td className="px-3 py-2 font-mono text-muted-foreground">
                              {sameName ? "—" : c.componentName}
                            </td>
                            <td className="px-3 py-2">
                              {c.screenName ? (
                                <Badge variant="default">{c.screenName}</Badge>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </td>
                            <td className="px-3 py-2 font-mono tabular-nums">
                              {c.renders}
                            </td>
                            <td className="px-3 py-2 font-mono tabular-nums">
                              {c.totalMs.toFixed(2)}
                            </td>
                            <td className="px-3 py-2 font-mono tabular-nums">
                              {c.instances}
                            </td>
                            <td className="px-3 py-2">
                              <div className="h-1.5 w-24 overflow-hidden rounded-full bg-muted">
                                <div
                                  className={cn(
                                    "h-full rounded-full",
                                    isHot ? "bg-orange-600" : "bg-zinc-500",
                                  )}
                                  style={{ width: `${heat}%` }}
                                />
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
