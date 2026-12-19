"use client";

import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { JsonViewer } from "@/components/json-viewer";
import { appendMetroTargetId, subscribeMetroDevice } from "@/lib/metro-device";
import { cn } from "@/lib/utils";
import { Database, Loader2, Pin, RefreshCw, Search, X } from "lucide-react";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

type StoreOk = {
  ok: true;
  title: string;
  source?: string;
  path?: string;
  fetchedAt: number;
  state: unknown;
};

type StoreErr = {
  ok: false;
  title?: string;
  source?: string;
  error: string;
};

type StorePayload = StoreOk | StoreErr;

type StorePrefs = {
  lastPath: string;
  pinned: string[];
};

const PREFS_KEY = "rn-store-prefs";
const PIN_LIMIT = 12;

function loadPrefs(): StorePrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { lastPath: "", pinned: [] };
    const parsed = JSON.parse(raw) as Partial<StorePrefs>;
    return {
      lastPath: typeof parsed.lastPath === "string" ? parsed.lastPath : "",
      pinned: Array.isArray(parsed.pinned)
        ? parsed.pinned.filter((p): p is string => typeof p === "string")
        : [],
    };
  } catch {
    return { lastPath: "", pinned: [] };
  }
}

function savePrefs(prefs: StorePrefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // shortcut: ignore quota / private mode
  }
}

export function RnStore() {
  const [payload, setPayload] = useState<StorePayload | null>(null);
  const [status, setStatus] = useState("Idle");
  const [loading, setLoading] = useState(false);
  const [pathDraft, setPathDraft] = useState("");
  const [path, setPath] = useState("");
  const [pinned, setPinned] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [auto, setAuto] = useState(false);
  const [expandAll, setExpandAll] = useState(true);
  const [expandTick, setExpandTick] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const pathRef = useRef(path);
  const pinnedRef = useRef(pinned);
  pathRef.current = path;
  pinnedRef.current = pinned;

  const persist = useCallback((lastPath: string, nextPinned = pinnedRef.current) => {
    savePrefs({ lastPath, pinned: nextPinned });
  }, []);

  const fetchState = useCallback(async (slicePath?: string, silent = false) => {
    const nextPath = (slicePath ?? pathRef.current).trim();
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    if (!silent) {
      setLoading(true);
      setStatus("Connecting…");
    }
    try {
      const sp = appendMetroTargetId();
      if (nextPath) sp.set("path", nextPath);
      const qs = sp.toString();
      const res = await fetch(`/api/rn-store${qs ? `?${qs}` : ""}`, {
        signal: ac.signal,
      });
      const data = (await res.json()) as StorePayload;
      setPayload(data);
      if (data.ok) {
        setStatus(
          `Connected to ${data.title}${data.source ? ` · ${data.source}` : ""}`,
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
      if (!silent) setLoading(false);
    }
  }, []);

  const applyPath = useCallback(
    (next: string) => {
      const trimmed = next.trim();
      setPathDraft(trimmed);
      setPath(trimmed);
      persist(trimmed);
      void fetchState(trimmed);
    },
    [fetchState, persist],
  );

  const togglePin = useCallback(() => {
    const current = pathRef.current.trim();
    if (!current) return;
    setPinned((prev) => {
      const has = prev.includes(current);
      const next = has
        ? prev.filter((p) => p !== current)
        : [current, ...prev.filter((p) => p !== current)].slice(0, PIN_LIMIT);
      persist(pathRef.current, next);
      return next;
    });
  }, [persist]);

  const unpinPath = useCallback(
    (target: string) => {
      setPinned((prev) => {
        const next = prev.filter((p) => p !== target);
        persist(pathRef.current, next);
        return next;
      });
    },
    [persist],
  );

  useEffect(() => {
    const prefs = loadPrefs();
    setPathDraft(prefs.lastPath);
    setPath(prefs.lastPath);
    setPinned(prefs.pinned);
    void fetchState(prefs.lastPath);
    return () => abortRef.current?.abort();
  }, [fetchState]);

  useEffect(() => {
    if (!auto) return;
    const id = setInterval(() => void fetchState(undefined, true), 2000);
    return () => clearInterval(id);
  }, [auto, fetchState]);

  useEffect(() => subscribeMetroDevice(() => void fetchState(undefined, true)), [
    fetchState,
  ]);

  const isPinned = path.trim() !== "" && pinned.includes(path.trim());

  const connected = status.startsWith("Connected");
  const deferredQuery = useDeferredValue(query);
  const filtering = deferredQuery !== query;

  const displaySrc = useMemo(() => {
    if (!payload?.ok) return undefined;
    let data = payload.state;
    const q = deferredQuery.trim().toLowerCase();
    if (
      q &&
      data &&
      typeof data === "object" &&
      !Array.isArray(data)
    ) {
      const entries = Object.entries(data as Record<string, unknown>).filter(
        ([k]) => k.toLowerCase().includes(q),
      );
      data = Object.fromEntries(entries);
    }
    return data;
  }, [payload, deferredQuery]);

  const topKeys = useMemo(() => {
    if (!payload?.ok) return [] as string[];
    const s = payload.state;
    if (!s || typeof s !== "object" || Array.isArray(s)) return [];
    return Object.keys(s as object);
  }, [payload]);

  const setExpanded = (all: boolean) => {
    setExpandAll(all);
    setExpandTick((n) => n + 1);
  };

  const filteredKeys = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return topKeys;
    return topKeys.filter((k) => k.toLowerCase().includes(q));
  }, [topKeys, deferredQuery]);

  const busy = loading || filtering;

  return (
    <div className="flex h-dvh min-h-0 flex-col">
      <header className="flex shrink-0 items-center justify-between gap-4 border-b border-border bg-card px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex items-center gap-2">
            <Database className="h-5 w-5" />
            <span className="font-semibold tracking-tight">RN Store</span>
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
            onClick={() => applyPath(pathDraft)}
          >
            <RefreshCw
              className={cn("mr-1 h-3.5 w-3.5", loading && "animate-spin")}
            />
            Refresh
          </Button>
          <ThemeToggle />
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="flex w-56 shrink-0 flex-col border-r border-border bg-card">
          <div className="space-y-2 border-b border-border p-3">
            <label className="block text-[11px] font-medium text-muted-foreground">
              Slice path
            </label>
            <input
              value={pathDraft}
              onChange={(e) => setPathDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") applyPath(pathDraft);
              }}
              placeholder="user.profile"
              aria-label="Redux state path"
              className="h-7 w-full rounded-md border border-border bg-background px-2 font-mono text-xs outline-none placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-foreground/20"
            />
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter keys…"
                aria-label="Filter store keys"
                className="h-7 w-full rounded-md border border-border bg-background py-1 pr-7 pl-7 text-xs outline-none placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-foreground/20"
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
            <div className="flex flex-wrap gap-1">
              <Button
                variant={isPinned ? "default" : "secondary"}
                className="h-6 rounded-full px-2.5 text-xs"
                disabled={!path.trim()}
                onClick={togglePin}
                title={isPinned ? "Unpin slice" : "Pin slice"}
              >
                <Pin className="mr-1 h-3 w-3" />
                {isPinned ? "Pinned" : "Pin"}
              </Button>
              <Button
                variant="secondary"
                className="h-6 rounded-full px-2.5 text-xs"
                onClick={() => setExpanded(true)}
              >
                Expand
              </Button>
              <Button
                variant="secondary"
                className="h-6 rounded-full px-2.5 text-xs"
                onClick={() => setExpanded(false)}
              >
                Collapse
              </Button>
              {path ? (
                <Button
                  variant="ghost"
                  className="h-6 rounded-full px-2.5 text-xs"
                  onClick={() => applyPath("")}
                >
                  Root
                </Button>
              ) : null}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-auto p-2">
            {pinned.length > 0 ? (
              <div className="mb-3">
                <p className="mb-1.5 px-1 text-[11px] font-medium text-muted-foreground">
                  Pinned
                </p>
                <ul className="space-y-0.5">
                  {pinned.map((item) => {
                    const active = path.trim() === item;
                    return (
                      <li key={item} className="group flex items-center gap-0.5">
                        <button
                          type="button"
                          title={item}
                          onClick={() => applyPath(item)}
                          className={cn(
                            "min-w-0 flex-1 truncate rounded-md px-2 py-1.5 text-left font-mono text-xs hover:bg-accent",
                            active && "bg-accent font-medium",
                          )}
                        >
                          {item}
                        </button>
                        <button
                          type="button"
                          aria-label={`Unpin ${item}`}
                          className="shrink-0 rounded p-1 text-muted-foreground opacity-0 hover:text-foreground group-hover:opacity-100"
                          onClick={() => unpinPath(item)}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}

            <p className="mb-1.5 px-1 text-[11px] font-medium text-muted-foreground">
              Keys
            </p>
            {filteredKeys.length === 0 ? (
              <p className="px-1 font-mono text-xs text-muted-foreground">
                {payload?.ok ? "no keys" : "—"}
              </p>
            ) : (
              <ul className="space-y-0.5">
                {filteredKeys.map((key) => (
                  <li key={key}>
                    <button
                      type="button"
                      title={key}
                      onClick={() =>
                        applyPath(path ? `${path}.${key}` : key)
                      }
                      className="w-full truncate rounded-md px-2 py-1.5 text-left font-mono text-xs hover:bg-accent"
                    >
                      {key}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>

        <div className="relative min-h-0 min-w-0 flex-1 overflow-auto bg-background">
          {busy && (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-background/60">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
          )}

          {!payload ? (
            <p className="p-4 font-mono text-xs text-muted-foreground">
              <span className="text-foreground">$</span> reading redux state…
            </p>
          ) : !payload.ok ? (
            <div className="space-y-2 p-4 font-mono text-xs">
              <p className="text-destructive">{payload.error}</p>
              <p className="text-muted-foreground">
                Expose the store in your RN app:
                <br />
                <code className="text-foreground">
                  {"if (__DEV__) global.__REDUX_STORE__ = store;"}
                </code>
              </p>
              <p className="text-muted-foreground">
                Note: Metro allows one debugger at a time — Refresh briefly
                steals the slot from RN Logs if that page is open.
              </p>
            </div>
          ) : (
            <div>
              <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-1.5 text-[11px] text-muted-foreground">
                <span>
                  {payload.source ?? "store"}
                  {payload.path ? `.${payload.path}` : ""}
                </span>
                <span>
                  {new Date(payload.fetchedAt).toLocaleTimeString()}
                </span>
              </div>
              <JsonViewer
                key={`${expandTick}-${payload.fetchedAt}-${deferredQuery}-${path}`}
                src={displaySrc}
                expandAll={expandAll}
                className="min-h-full"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
