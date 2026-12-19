"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { JsonViewer } from "@/components/json-viewer";
import { copyToClipboard } from "@/lib/copy-to-clipboard";
import { useAppStore } from "@/lib/store";
import { cn, formatBytes } from "@/lib/utils";
import CodeMirror from "@uiw/react-codemirror";
import { Copy, Download, Loader2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useTheme } from "next-themes";
import { json } from "@codemirror/lang-json";

type ResponseTab = "body" | "headers" | "raw";

function statusVariant(status: number): "success" | "warning" | "destructive" {
  if (status >= 200 && status < 300) return "success";
  if (status >= 300 && status < 400) return "warning";
  return "destructive";
}

export function ResponsePanel() {
  const response = useAppStore((s) => s.response);
  const responseError = useAppStore((s) => s.responseError);
  const loading = useAppStore((s) => s.loading);
  const [tab, setTab] = useState<ResponseTab>("body");
  const [expandAll, setExpandAll] = useState(true);
  const [expandTick, setExpandTick] = useState(0);
  const { resolvedTheme } = useTheme();

  const setExpanded = (all: boolean) => {
    setExpandAll(all);
    setExpandTick((n) => n + 1);
  };

  const isJsonBody = useMemo(() => {
    if (!response || response.isBinary) return false;
    try {
      JSON.parse(response.body);
      return true;
    } catch {
      return false;
    }
  }, [response]);

  const displayBody = useMemo(() => {
    if (!response) return "";
    if (response.isBinary) {
      return `[Binary content — ${formatBytes(response.size)}. Use Download.]`;
    }
    try {
      return JSON.stringify(JSON.parse(response.body), null, 2);
    } catch {
      return response.body;
    }
  }, [response]);

  const prettyBody = useMemo(() => {
    if (!response || response.isBinary) return displayBody;
    try {
      return JSON.stringify(JSON.parse(response.body), null, 2);
    } catch {
      return response.body;
    }
  }, [response, displayBody]);

  const copyBody = async () => {
    if (!response) return;
    await copyToClipboard(
      response.isBinary ? response.body : prettyBody,
      "Response copied to clipboard",
    );
  };

  const downloadBody = () => {
    if (!response) return;
    const blob = response.isBinary
      ? new Blob([Uint8Array.from(atob(response.body), (c) => c.charCodeAt(0))])
      : new Blob([prettyBody], { type: response.contentType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = response.isBinary ? "response.bin" : "response.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Response
        </h2>
        {response && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Badge variant={statusVariant(response.status)}>
              {response.status} {response.statusText}
            </Badge>
            <span className="text-muted-foreground">{response.timeMs} ms</span>
            <span className="text-muted-foreground">
              {formatBytes(response.size)}
            </span>
          </div>
        )}
      </div>

      <div className="flex items-center gap-1 border-b border-border px-2 py-1">
        {(["body", "headers", "raw"] as const).map((t) => (
          <button
            key={t}
            type="button"
            className={cn(
              "rounded-md px-3 py-1.5 text-xs capitalize",
              tab === t
                ? "bg-accent font-medium"
                : "text-muted-foreground hover:text-foreground",
            )}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
        <div className="ml-auto flex gap-1">
          {tab === "body" && isJsonBody && (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setExpanded(true)}
              >
                Expand all
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setExpanded(false)}
              >
                Collapse all
              </Button>
            </>
          )}
          <Button
            variant="ghost"
            size="sm"
            disabled={!response}
            onClick={copyBody}
          >
            <Copy className="h-3.5 w-3.5" />
            Copy
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={!response}
            onClick={downloadBody}
          >
            <Download className="h-3.5 w-3.5" />
            Download
          </Button>
        </div>
      </div>

      <div className="relative min-h-0 flex-1 overflow-auto bg-muted/20">
        {loading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-background/60">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        )}

        {!loading && responseError && (
          <div className="p-4 text-sm text-destructive">{responseError}</div>
        )}

        {!loading && !response && !responseError && (
          <p className="p-8 text-center text-sm text-muted-foreground">
            Run a request to see the response here.
          </p>
        )}

        {!loading && response && tab === "body" && !response.isBinary && (
          <JsonViewer
            key={expandTick}
            text={prettyBody}
            expandAll={expandAll}
            className="min-h-full"
          />
        )}

        {!loading && response && tab === "body" && response.isBinary && (
          <p className="p-4 text-sm text-muted-foreground">{displayBody}</p>
        )}

        {!loading && response && tab === "headers" && (
          <table className="w-full p-4 text-xs">
            <tbody>
              {Object.entries(response.headers).map(([k, v]) => (
                <tr key={k} className="border-b border-border/60">
                  <td className="px-4 py-2 font-medium align-top">{k}</td>
                  <td className="px-4 py-2 font-mono break-all text-muted-foreground">
                    {v}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!loading && response && tab === "raw" && (
          <CodeMirror
            value={displayBody}
            height="100%"
            minHeight="240px"
            theme={resolvedTheme === "dark" ? "dark" : "light"}
            editable={false}
            extensions={[json()]}
            className="text-xs [&_.cm-editor]:rounded-md"
          />
        )}
      </div>
    </div>
  );
}
