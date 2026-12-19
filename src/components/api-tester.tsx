"use client";

import { HistoryDrawer } from "@/components/history-drawer";
import { RequestPanel } from "@/components/request-panel";
import { ResponsePanel } from "@/components/response-panel";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import { applyDefaultHeadersToRequest } from "@/lib/defaultHeaders";
import { parseCurl } from "@/lib/parseCurl";
import { useAppStore } from "@/lib/store";
import { Group, Panel, Separator } from "react-resizable-panels";
import { History, Save, Terminal } from "lucide-react";
import { useCallback, useState } from "react";

export function ApiTester() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const curlInput = useAppStore((s) => s.curlInput);
  const parsed = useAppStore((s) => s.parsed);
  const setLoading = useAppStore((s) => s.setLoading);
  const setResponse = useAppStore((s) => s.setResponse);
  const pushHistory = useAppStore((s) => s.pushHistory);
  const saveRequest = useAppStore((s) => s.saveRequest);
  const setCurlInput = useAppStore((s) => s.setCurlInput);

  const send = useCallback(async (curlOverride?: string) => {
    const parseResult = parseCurl(curlOverride ?? curlInput);
    if (!parseResult.ok || !parseResult.request) {
      setResponse(null, parseResult.ok ? "Invalid request." : parseResult.error);
      return;
    }

    const req = applyDefaultHeadersToRequest(parseResult.request);
    setLoading(true);
    setResponse(null, null);

    try {
      const res = await fetch("/api/proxy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          method: req.method,
          url: req.url,
          headers: req.headers,
          body: req.body,
          followRedirects: req.followRedirects,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setResponse(null, data.error ?? "Proxy request failed.");
        return;
      }

      setResponse(data, null);
      pushHistory(curlOverride ?? curlInput);
    } catch (err) {
      setResponse(
        null,
        err instanceof Error ? err.message : "Network error.",
      );
    } finally {
      setLoading(false);
    }
  }, [curlInput, pushHistory, setLoading, setResponse]);

  const handleSave = () => {
    const name =
      parsed?.url.replace(/^https?:\/\//, "").slice(0, 48) ||
      `Request ${new Date().toLocaleTimeString()}`;
    const label = window.prompt("Name this request", name);
    if (label?.trim()) saveRequest(label.trim(), curlInput);
  };

  return (
    <div className="flex h-dvh min-h-0 flex-col">
      <header className="flex shrink-0 items-center justify-between gap-4 border-b border-border bg-card px-4 py-3">
        <div className="flex items-center gap-2">
          <Terminal className="h-5 w-5" />
          <span className="font-semibold tracking-tight">cURL Studio</span>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="secondary" size="sm" onClick={() => setDrawerOpen(true)}>
            <History className="h-4 w-4" />
            <span className="hidden sm:inline">History</span>
          </Button>
          <Button variant="secondary" size="sm" onClick={handleSave}>
            <Save className="h-4 w-4" />
            <span className="hidden sm:inline">Save</span>
          </Button>
          <ThemeToggle />
        </div>
      </header>

      <div className="min-h-0 flex-1">
        <Group
          orientation="horizontal"
          className="hidden h-full md:flex"
          id="curl-panels"
        >
          <Panel defaultSize={50} minSize={25}>
            <RequestPanel onSend={send} />
          </Panel>
          <Separator />
          <Panel defaultSize={50} minSize={25}>
            <ResponsePanel />
          </Panel>
        </Group>

        <div className="flex h-full flex-col md:hidden">
          <div className="min-h-[45dvh] border-b border-border">
            <RequestPanel onSend={send} />
          </div>
          <div className="min-h-[45dvh] flex-1">
            <ResponsePanel />
          </div>
        </div>
      </div>

      <HistoryDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onRestore={(curl) => {
          setCurlInput(curl);
        }}
      />
    </div>
  );
}
