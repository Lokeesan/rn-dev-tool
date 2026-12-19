"use client";

import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { copyToClipboard } from "@/lib/copy-to-clipboard";
import {
  buildDeepLinkUrl,
  DEFAULT_DEEP_LINK_BASE,
  DEFAULT_DEEP_LINK_PARAMS_JSON,
  extractQueryParamsFromUrl,
  formatDeepLinkCommand,
  formatDeepLinkParamsJson,
  parseDeepLinkParamsJson,
  type DeepLinkPlatform,
} from "@/lib/deepLink";
import { cn } from "@/lib/utils";
import { json } from "@codemirror/lang-json";
import { EditorView } from "@codemirror/view";
import CodeMirror from "@uiw/react-codemirror";
import { Copy, ExternalLink, Link2, Loader2 } from "lucide-react";
import { useTheme } from "next-themes";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { toast } from "react-toastify";

const PREFS_KEY = "rn-deep-link-prefs";

type Prefs = {
  platform: DeepLinkPlatform;
  baseUrl: string;
  paramsJson: string;
};

function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) {
      return {
        platform: "ios",
        baseUrl: DEFAULT_DEEP_LINK_BASE,
        paramsJson: DEFAULT_DEEP_LINK_PARAMS_JSON,
      };
    }
    const parsed = JSON.parse(raw) as Partial<Prefs>;
    return {
      platform: parsed.platform === "android" ? "android" : "ios",
      baseUrl:
        typeof parsed.baseUrl === "string" && parsed.baseUrl.trim()
          ? parsed.baseUrl
          : DEFAULT_DEEP_LINK_BASE,
      paramsJson:
        typeof parsed.paramsJson === "string" && parsed.paramsJson.trim()
          ? parsed.paramsJson
          : DEFAULT_DEEP_LINK_PARAMS_JSON,
    };
  } catch {
    return {
      platform: "ios",
      baseUrl: DEFAULT_DEEP_LINK_BASE,
      paramsJson: DEFAULT_DEEP_LINK_PARAMS_JSON,
    };
  }
}

function savePrefs(prefs: Prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // shortcut: ignore quota / private mode
  }
}

const subscribe = () => () => {};

export function RnDeepLink() {
  const [platform, setPlatform] = useState<DeepLinkPlatform>("ios");
  const [baseUrl, setBaseUrl] = useState(DEFAULT_DEEP_LINK_BASE);
  const [paramsJson, setParamsJson] = useState(DEFAULT_DEEP_LINK_PARAMS_JSON);
  const [status, setStatus] = useState("Ready");
  const [loading, setLoading] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const { resolvedTheme } = useTheme();
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  const editorTheme = mounted && resolvedTheme === "dark" ? "dark" : "light";

  useEffect(() => {
    const prefs = loadPrefs();
    setPlatform(prefs.platform);
    setBaseUrl(prefs.baseUrl);
    setParamsJson(prefs.paramsJson);
  }, []);

  useEffect(() => {
    savePrefs({ platform, baseUrl, paramsJson });
  }, [platform, baseUrl, paramsJson]);

  const paramsResult = useMemo(
    () => parseDeepLinkParamsJson(paramsJson),
    [paramsJson],
  );

  const urlResult = useMemo(() => {
    if (!paramsResult.ok) return paramsResult;
    return buildDeepLinkUrl(baseUrl, paramsResult.params);
  }, [baseUrl, paramsResult]);

  const command = useMemo(() => {
    if (!urlResult.ok) return "";
    return formatDeepLinkCommand(platform, urlResult.url);
  }, [platform, urlResult]);

  const canTrigger = urlResult.ok && !loading;

  const paramsEditorExtensions = useMemo(
    () => [
      json(),
      EditorView.domEventHandlers({
        paste(event) {
          const text = event.clipboardData?.getData("text/plain")?.trim();
          if (!text) return false;
          const extracted = extractQueryParamsFromUrl(text);
          if (!extracted.ok) return false;
          event.preventDefault();
          setParamsJson(formatDeepLinkParamsJson(extracted.params));
          if (extracted.baseUrl) setBaseUrl(extracted.baseUrl);
          toast.success("Query params extracted from URL");
          return true;
        },
      }),
    ],
    [],
  );

  const trigger = useCallback(async () => {
    if (!paramsResult.ok) {
      toast.error(paramsResult.error);
      return;
    }
    if (!urlResult.ok) {
      toast.error(urlResult.error);
      return;
    }

    setLoading(true);
    setLastError(null);
    setStatus("Opening on emulator…");
    try {
      const res = await fetch("/api/deep-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform, baseUrl, paramsJson }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        url?: string;
        error?: string;
        hint?: string;
      };
      if (!data.ok) {
        const msg = [data.error, data.hint].filter(Boolean).join(" — ");
        setLastError(msg);
        setStatus("Failed");
        toast.error(data.error ?? "Could not open deep link");
        return;
      }
      setStatus(
        platform === "ios"
          ? "Opened in booted iOS Simulator"
          : "Sent to Android emulator via adb",
      );
      toast.success("Deep link triggered");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Request failed";
      setLastError(msg);
      setStatus("Failed");
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, paramsJson, paramsResult, platform, urlResult]);

  return (
    <div className="flex h-dvh min-h-0 flex-col">
      <header className="flex shrink-0 items-center justify-between gap-4 border-b border-border bg-card px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex items-center gap-2">
            <Link2 className="h-5 w-5" />
            <span className="font-semibold tracking-tight">Deep Link</span>
          </div>
          <span
            className={cn(
              "truncate text-xs",
              lastError ? "text-destructive" : "text-muted-foreground",
            )}
          >
            {lastError ?? status}
          </span>
        </div>
        <ThemeToggle />
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="mx-auto flex max-w-3xl flex-col gap-6">
          <section className="space-y-2">
            <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              Emulator
            </span>
            <div
              className="flex flex-wrap gap-2"
              role="radiogroup"
              aria-label="Target emulator"
            >
              {(
                [
                  { id: "ios" as const, label: "iOS Simulator" },
                  { id: "android" as const, label: "Android emulator" },
                ] as const
              ).map(({ id, label }) => (
                <label
                  key={id}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm",
                    platform === id
                      ? "border-foreground/30 bg-accent font-medium"
                      : "border-border hover:bg-accent/50",
                  )}
                >
                  <input
                    type="radio"
                    name="deep-link-platform"
                    value={id}
                    checked={platform === id}
                    onChange={() => setPlatform(id)}
                    className="size-3.5 accent-foreground"
                  />
                  {label}
                </label>
              ))}
            </div>
          </section>

          <section className="space-y-2">
            <label
              htmlFor="deep-link-base"
              className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground"
            >
              Base URL
            </label>
            <input
              id="deep-link-base"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              spellCheck={false}
              className="h-9 w-full rounded-md border border-border bg-background px-3 font-mono text-sm outline-none focus-visible:ring-1 focus-visible:ring-foreground/20"
            />
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                Query params (JSON)
              </span>
              {!paramsResult.ok ? (
                <span className="text-xs text-destructive">{paramsResult.error}</span>
              ) : null}
            </div>
            <div className="overflow-hidden rounded-md border border-border">
              <CodeMirror
                value={paramsJson}
                height="200px"
                theme={editorTheme}
                extensions={paramsEditorExtensions}
                basicSetup={{
                  lineNumbers: true,
                  foldGutter: true,
                  highlightActiveLine: true,
                }}
                onChange={setParamsJson}
                className="text-sm [&_.cm-editor]:min-h-[200px] [&_.cm-scroller]:font-mono"
              />
            </div>
          </section>

          <section className="space-y-2 rounded-md border border-border bg-card p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                Preview URL
              </span>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={!urlResult.ok}
                  onClick={() =>
                    urlResult.ok &&
                    void copyToClipboard(urlResult.url, "URL copied")
                  }
                >
                  <Copy className="h-3.5 w-3.5" />
                </Button>
                {urlResult.ok ? (
                  <a
                    href={urlResult.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-8 items-center justify-center rounded-md px-3 text-xs hover:bg-accent"
                    title="Open URL in browser"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ) : null}
              </div>
            </div>
            <p
              className={cn(
                "break-all font-mono text-xs",
                urlResult.ok ? "text-foreground" : "text-destructive",
              )}
            >
              {urlResult.ok ? urlResult.url : urlResult.error}
            </p>
            {command ? (
              <>
                <span className="mt-3 block text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Shell command
                </span>
                <pre className="mt-1 overflow-x-auto rounded-md bg-muted/50 p-2 font-mono text-xs whitespace-pre-wrap">
                  {command}
                </pre>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="mt-2"
                  onClick={() => void copyToClipboard(command, "Command copied")}
                >
                  <Copy className="mr-1 h-3.5 w-3.5" />
                  Copy command
                </Button>
              </>
            ) : null}
          </section>

          <Button
            className="w-full sm:w-auto sm:self-start"
            disabled={!canTrigger}
            onClick={() => void trigger()}
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ExternalLink className="h-4 w-4" />
            )}
            Open on {platform === "ios" ? "iOS" : "Android"} emulator
          </Button>
        </div>
      </div>
    </div>
  );
}