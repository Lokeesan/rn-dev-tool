"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { applyDefaultHeadersToRequest } from "@/lib/defaultHeaders";
import { generateCurl } from "@/lib/generateCurl";
import { parseCurl } from "@/lib/parseCurl";
import {
  hasUrlRequestParams,
  parseRequestFromSearchParams,
} from "@/lib/urlRequestParams";
import { JsonViewer } from "@/components/json-viewer";
import { copyToClipboard } from "@/lib/copy-to-clipboard";
import { useAppStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import CodeMirror from "@uiw/react-codemirror";
import { AlertCircle, Copy, Loader2, Play, RefreshCw } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { useTheme } from "next-themes";

type PreviewTab = "overview" | "headers" | "payload";

const URL_HYDRATE_KEY = "curl-tester-url-hydrate";
const subscribe = () => () => {};

export function RequestPanel({
  onSend,
}: {
  onSend: (curlOverride?: string) => void;
}) {
  const curlInput = useAppStore((s) => s.curlInput);
  const setCurlInput = useAppStore((s) => s.setCurlInput);
  const setParsed = useAppStore((s) => s.setParsed);
  const parsed = useAppStore((s) => s.parsed);
  const parseError = useAppStore((s) => s.parseError);
  const parseWarnings = useAppStore((s) => s.parseWarnings);
  const loading = useAppStore((s) => s.loading);
  const [previewTab, setPreviewTab] = useState<PreviewTab>("payload");
  const { resolvedTheme } = useTheme();
  // next-themes resolves the system theme before hydration finishes, so the
  // first client render can differ from the server's. Pin to "light" (the
  // server's guess) until mounted, like ThemeToggle does.
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  const editorTheme = mounted && resolvedTheme === "dark" ? "dark" : "light";

  const runParse = useCallback(
    (text: string) => {
      const result = parseCurl(text);
      if (result.ok) {
        setParsed(result.request, null, result.warnings);
      } else {
        setParsed(null, result.error, result.warnings);
      }
    },
    [setParsed],
  );

  useEffect(() => {
    runParse(curlInput);
  }, [curlInput, runParse]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const search = window.location.search;
    if (!search) return;

    const params = new URLSearchParams(search);
    if (!hasUrlRequestParams(params)) return;
    if (sessionStorage.getItem(URL_HYDRATE_KEY) === search) return;

    const request = parseRequestFromSearchParams(params);
    if (!request) return;

    sessionStorage.setItem(URL_HYDRATE_KEY, search);
    const withDefaults = applyDefaultHeadersToRequest(request);
    const curl = generateCurl(withDefaults);
    setCurlInput(curl);
    onSend(curl);
  }, [onSend, setCurlInput]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        onSend();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSend]);

  const headerEntries = useMemo(() => {
    if (!parsed) return [];
    return Object.entries(
      applyDefaultHeadersToRequest(parsed).headers,
    );
  }, [parsed]);

  const prettyBody = useMemo(() => {
    const method = parsed?.method;
    const body = method === "GET" ? parsed?.query : parsed?.body;
    if (!body) return "";
    try {
      return JSON.stringify(JSON.parse(body), null, 2);
    } catch {
      return body;
    }
  }, [parsed]);

  const copyCurl = async () => {
    await copyToClipboard(curlInput, "cURL copied to clipboard");
  };

  const roundTrip = () => {
    if (!parsed) return;
    setCurlInput(generateCurl(parsed));
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between border-b border-border px-4 py-2">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Request
        </h2>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={roundTrip}
            disabled={!parsed}
            title="Regenerate cURL from parsed request"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="sm" onClick={copyCurl}>
            <Copy className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <div className="min-h-[180px] flex-1 border-b border-border">
        <CodeMirror
          value={curlInput}
          height="100%"
          minHeight="180px"
          theme={editorTheme}
          basicSetup={{
            lineNumbers: true,
            foldGutter: true,
            highlightActiveLine: true,
          }}
          onChange={(value) => setCurlInput(value)}
          className="h-full text-sm [&_.cm-editor]:h-full [&_.cm-scroller]:font-mono"
        />
      </div>
      <div className="border-t border-border p-4 flex justify-end">
          <Button
            className="w-full sm:w-auto"
            onClick={() => onSend()}
            disabled={loading || !parsed || !!parseError}
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Play className="h-4 w-4" />
            )}
            Send
            <span className="hidden text-xs opacity-70 sm:inline">⌘↵</span>
          </Button>
        </div>
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center gap-1 border-b border-border px-2 py-1">
          {(["payload", "headers", "overview"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              className={cn(
                "rounded-md px-3 py-1.5 text-xs capitalize",
                previewTab === tab
                  ? "bg-accent font-medium"
                  : "text-muted-foreground hover:text-foreground",
              )}
              onClick={() => setPreviewTab(tab)}
            >
              {tab}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-auto p-4">
          {parseError && (
            <div className="mb-3 flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              {parseError}
            </div>
          )}
          {parseWarnings.length > 0 && (
            <ul className="mb-3 space-y-1 text-xs text-warning">
              {parseWarnings.map((w) => (
                <li key={w}>• {w}</li>
              ))}
            </ul>
          )}

          {previewTab === "overview" && parsed && (
            <div className="space-y-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="method">{parsed.method}</Badge>
                <code className="break-all text-xs">{parsed.url}</code>
              </div>
            </div>
          )}

          {previewTab === "headers" && (
            <table className="w-full text-xs">
              <tbody>
                {headerEntries.length === 0 ? (
                  <tr>
                    <td className="text-muted-foreground">No headers</td>
                  </tr>
                ) : (
                  headerEntries.map(([k, v]) => (
                    <tr key={k} className="border-b border-border/60">
                      <td className="py-2 pr-4 font-medium align-top">{k}</td>
                      <td className="py-2 font-mono break-all text-muted-foreground">
                        {v}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {previewTab === "payload" && (
            <div className="min-h-[120px] rounded-md border border-border">
              {parsed?.body ? (
                <JsonViewer text={prettyBody} className="min-h-[120px]" />
              ) : (
                <p className="p-4 text-sm text-muted-foreground">No body</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
