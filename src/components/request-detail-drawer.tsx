"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { JsonViewer } from "@/components/json-viewer";
import { applyDefaultHeadersToRequest } from "@/lib/defaultHeaders";
import type { ApiRequestRow } from "@/lib/rn-api-logs";
import { copyToClipboard } from "@/lib/copy-to-clipboard";
import { parseCurl } from "@/lib/parseCurl";
import { cn } from "@/lib/utils";
import { Copy, ExternalLink, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

type DetailTab = "overview" | "payload" | "response" | "headers" | "curl";

export function RequestDetailDrawer({
  open,
  row,
  endpointCalls,
  onClose,
  onOpenInStudio,
}: {
  open: boolean;
  row: ApiRequestRow | null;
  endpointCalls: number;
  onClose: () => void;
  onOpenInStudio: (curl: string) => void;
}) {
  const [tab, setTab] = useState<DetailTab>("payload");

  useEffect(() => {
    setTab("payload");
  }, [row?.id]);

  const parsed = useMemo(() => {
    if (!row?.curl) return null;
    const result = parseCurl(row.curl);
    return result.ok ? result.request : null;
  }, [row?.curl]);

  const headerEntries = useMemo(() => {
    if (!parsed) return [];
    return Object.entries(applyDefaultHeadersToRequest(parsed).headers);
  }, [parsed]);

  const prettyBody = useMemo(() => {
    if (!parsed) return "";
    const body =
      parsed.method === "GET" ? parsed.query : parsed.body;
    if (!body) return "";
    try {
      return JSON.stringify(JSON.parse(body), null, 2);
    } catch {
      return body;
    }
  }, [parsed]);

  const formatLoggedValue = (value: unknown | null | undefined) => {
    if (value === null || value === undefined) return "";
    if (typeof value === "string") return value;
    try {
      return JSON.stringify(value, null, 2);
    } catch {
      return String(value);
    }
  };

  const payloadText = useMemo(
    () => formatLoggedValue(row?.payloadData),
    [row?.payloadData],
  );

  const responseText = useMemo(
    () => formatLoggedValue(row?.responseData),
    [row?.responseData],
  );

  if (!open || !row) return null;

  const copyCurl = async () => {
    if (!row.curl) return;
    await copyToClipboard(row.curl, "cURL copied to clipboard");
  };

  return (
    <>
      <button
        type="button"
        className="fixed inset-0 z-40 bg-black/40"
        aria-label="Close request details"
        onClick={onClose}
      />
      <aside
        className={cn(
          "fixed right-0 top-0 z-50 flex h-full w-full max-w-lg flex-col border-l border-border bg-card shadow-xl",
        )}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant={
                  row.method === "GET"
                    ? "success"
                    : row.method === "POST"
                      ? "warning"
                      : row.method === "DELETE"
                        ? "destructive"
                        : "default"
                }
                className="font-mono uppercase"
              >
                {row.method}
              </Badge>
              <code className="truncate text-xs font-mono">{row.endpointKey}</code>
            </div>
            <p className="text-[11px] text-muted-foreground">
              {new Date(row.ts).toLocaleString()}
            </p>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex items-center gap-1 border-b border-border px-2 py-1">
          {(["overview", "payload", "response", "headers", "curl"] as const).map((t) => (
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
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {tab === "overview" && (
            <div className="space-y-4 text-sm">
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-xs">
                <dt className="text-muted-foreground">Method</dt>
                <dd className="font-mono">{row.method}</dd>
                <dt className="text-muted-foreground">Path</dt>
                <dd className="font-mono break-all">{row.path}</dd>
                <dt className="text-muted-foreground">Endpoint</dt>
                <dd className="font-mono break-all">{row.endpointKey}</dd>
                <dt className="text-muted-foreground">Time</dt>
                <dd className="font-mono tabular-nums">
                  {new Date(row.ts).toLocaleString()}
                </dd>
                <dt className="text-muted-foreground">Endpoint calls</dt>
                <dd className="font-mono tabular-nums">{endpointCalls}</dd>
                {parsed?.url ? (
                  <>
                    <dt className="text-muted-foreground">URL</dt>
                    <dd className="break-all font-mono text-[11px]">{parsed.url}</dd>
                  </>
                ) : null}
              </dl>
              {row.groupText.trim() ? (
                <div>
                  <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                    Log group
                  </p>
                  <pre className="max-h-48 overflow-auto rounded-md border border-border bg-muted/30 p-3 font-mono text-[11px] whitespace-pre-wrap break-all">
                    {row.groupText}
                  </pre>
                </div>
              ) : null}
            </div>
          )}

          {tab === "payload" && (
            <div className="min-h-[120px] rounded-md border border-border">
              {row.payloadData !== null && row.payloadData !== undefined ? (
                typeof row.payloadData === "object" ? (
                  <JsonViewer
                    src={row.payloadData}
                    className="min-h-[120px]"
                  />
                ) : (
                  <JsonViewer text={payloadText} className="min-h-[120px]" />
                )
              ) : prettyBody ? (
                <JsonViewer text={prettyBody} className="min-h-[120px]" />
              ) : (
                <p className="p-4 text-sm text-muted-foreground">
                  No payload — log{" "}
                  <code className="text-[11px]">
                    console.log(&quot;payload&quot;, params)
                  </code>{" "}
                  inside this API group.
                </p>
              )}
            </div>
          )}

          {tab === "response" && (
            <div className="min-h-[120px] rounded-md border border-border">
              {row.responseData !== null && row.responseData !== undefined ? (
                typeof row.responseData === "object" ? (
                  <JsonViewer
                    src={row.responseData}
                    className="min-h-[120px]"
                  />
                ) : (
                  <JsonViewer text={responseText} className="min-h-[120px]" />
                )
              ) : (
                <p className="p-4 text-sm text-muted-foreground">
                  No response — log{" "}
                  <code className="text-[11px]">console.log(&quot;data&quot;, data)</code>{" "}
                  inside this API group.
                </p>
              )}
            </div>
          )}

          {tab === "headers" && (
            <table className="w-full text-xs">
              <tbody>
                {headerEntries.length === 0 ? (
                  <tr>
                    <td className="text-muted-foreground">
                      {row.curl
                        ? "No headers"
                        : "No cURL in log group — headers unavailable"}
                    </td>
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

          {tab === "curl" && (
            <div className="space-y-3">
              {row.curl ? (
                <>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" size="sm" onClick={() => void copyCurl()}>
                      <Copy className="mr-1 h-3.5 w-3.5" />
                      Copy
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onOpenInStudio(row.curl!)}
                    >
                      <ExternalLink className="mr-1 h-3.5 w-3.5" />
                      Open in Studio
                    </Button>
                  </div>
                  <pre className="overflow-auto rounded-md border border-border bg-muted/30 p-3 font-mono text-[11px] whitespace-pre-wrap break-all">
                    {row.curl}
                  </pre>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No cURL found in this log group.
                </p>
              )}
            </div>
          )}
        </div>
      </aside>
    </>
  );
}