"use client";

import { Badge } from "@/components/ui/badge";
import { ThemeToggle } from "@/components/theme-toggle";
import { cn } from "@/lib/utils";
import { CheckCircle2, CircleDashed, TestTube, XCircle } from "lucide-react";
import { useMemo, useState } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";

type StepStatus = "passed" | "failed" | "skipped";
type ScriptStatus = "passed" | "failed" | "pending";

type TestStep = {
  name: string;
  status: StepStatus;
  durationMs: number;
  message?: string;
};

type TestScript = {
  id: string;
  name: string;
  description: string;
  path: string;
  status: ScriptStatus;
  lastRunAt: number | null;
  durationMs: number | null;
  body: string;
  steps: TestStep[];
  output: string;
};

// shortcut: hardcoded sample scripts until a scripts API exists
const SAMPLE_SCRIPTS: TestScript[] = [
  {
    id: "login-flow",
    name: "Login flow",
    description: "Email + password sign-in and home redirect",
    path: "flows/login.yaml",
    status: "passed",
    lastRunAt: Date.now() - 1000 * 60 * 12,
    durationMs: 4820,
    body: `name: login-flow
device: ios-simulator
steps:
  - tap: "Email"
  - type: "dev@example.com"
  - tap: "Password"
  - type: "••••••••"
  - tap: "Sign in"
  - await: "Home"
`,
    steps: [
      { name: "Launch app", status: "passed", durationMs: 910 },
      { name: "Enter email", status: "passed", durationMs: 420 },
      { name: "Enter password", status: "passed", durationMs: 380 },
      { name: "Tap Sign in", status: "passed", durationMs: 640 },
      { name: "Await Home", status: "passed", durationMs: 2470 },
    ],
    output: "PASS login-flow (4.82s)\n5 passed, 0 failed",
  },
  {
    id: "checkout",
    name: "Checkout",
    description: "Add item to cart and complete payment sheet",
    path: "flows/checkout.yaml",
    status: "failed",
    lastRunAt: Date.now() - 1000 * 60 * 45,
    durationMs: 7130,
    body: `name: checkout
device: android-emulator
steps:
  - tap: "Add to cart"
  - tap: "Cart"
  - tap: "Checkout"
  - await: "Payment"
  - tap: "Pay"
`,
    steps: [
      { name: "Add to cart", status: "passed", durationMs: 520 },
      { name: "Open cart", status: "passed", durationMs: 310 },
      { name: "Tap Checkout", status: "passed", durationMs: 480 },
      {
        name: "Await Payment",
        status: "failed",
        durationMs: 5000,
        message: "Timed out waiting for accessibility label \"Payment\"",
      },
      { name: "Tap Pay", status: "skipped", durationMs: 0 },
    ],
    output:
      "FAIL checkout (7.13s)\n3 passed, 1 failed, 1 skipped\nError: Timed out waiting for \"Payment\"",
  },
  {
    id: "settings-toggle",
    name: "Settings toggle",
    description: "Flip dark mode and verify preference persists",
    path: "flows/settings-toggle.yaml",
    status: "pending",
    lastRunAt: null,
    durationMs: null,
    body: `name: settings-toggle
device: ios-simulator
steps:
  - tap: "Settings"
  - tap: "Appearance"
  - tap: "Dark"
  - restart-app
  - await: "Dark theme"
`,
    steps: [],
    output: "",
  },
];

function statusBadge(status: ScriptStatus | StepStatus) {
  if (status === "passed") return <Badge variant="success">passed</Badge>;
  if (status === "failed") return <Badge variant="destructive">failed</Badge>;
  if (status === "skipped") return <Badge variant="warning">skipped</Badge>;
  return <Badge variant="default">pending</Badge>;
}

function StatusIcon({ status }: { status: ScriptStatus | StepStatus }) {
  if (status === "passed")
    return <CheckCircle2 className="h-3.5 w-3.5 text-success" />;
  if (status === "failed")
    return <XCircle className="h-3.5 w-3.5 text-destructive" />;
  return <CircleDashed className="h-3.5 w-3.5 text-muted-foreground" />;
}

function formatDuration(ms: number | null) {
  if (ms == null) return "—";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function formatTime(ts: number | null) {
  if (ts == null) return "Never run";
  return new Date(ts).toLocaleString();
}

export function RnTestScripts() {
  const [scripts] = useState(SAMPLE_SCRIPTS);
  const [selectedId, setSelectedId] = useState(SAMPLE_SCRIPTS[0]?.id ?? "");

  const selected = useMemo(
    () => scripts.find((s) => s.id === selectedId) ?? null,
    [scripts, selectedId],
  );

  const counts = useMemo(() => {
    const passed = scripts.filter((s) => s.status === "passed").length;
    const failed = scripts.filter((s) => s.status === "failed").length;
    const pending = scripts.filter((s) => s.status === "pending").length;
    return { passed, failed, pending, total: scripts.length };
  }, [scripts]);

  return (
    <div className="flex h-dvh min-h-0 flex-col">
      <header className="flex shrink-0 items-center justify-between gap-4 border-b border-border bg-card px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex items-center gap-2">
            <TestTube className="h-5 w-5" />
            <span className="font-semibold tracking-tight">Test Scripts</span>
          </div>
          <span className="truncate text-xs text-muted-foreground">
            {counts.total} scripts · {counts.passed} passed · {counts.failed}{" "}
            failed · {counts.pending} pending
          </span>
        </div>
        <ThemeToggle />
      </header>

      <div className="min-h-0 flex-1">
        <Group
          orientation="horizontal"
          className="hidden h-full md:flex"
          id="test-script-panels"
        >
          <Panel defaultSize={48} minSize={28}>
            <ScriptsPane
              scripts={scripts}
              selectedId={selectedId}
              onSelect={setSelectedId}
              selected={selected}
            />
          </Panel>
          <Separator />
          <Panel defaultSize={52} minSize={28}>
            <ResultsPane script={selected} />
          </Panel>
        </Group>

        <div className="flex h-full flex-col md:hidden">
          <div className="min-h-[45dvh] border-b border-border">
            <ScriptsPane
              scripts={scripts}
              selectedId={selectedId}
              onSelect={setSelectedId}
              selected={selected}
            />
          </div>
          <div className="min-h-[45dvh] flex-1">
            <ResultsPane script={selected} />
          </div>
        </div>
      </div>
    </div>
  );
}

function ScriptsPane({
  scripts,
  selectedId,
  onSelect,
  selected,
}: {
  scripts: TestScript[];
  selectedId: string;
  onSelect: (id: string) => void;
  selected: TestScript | null;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col bg-card">
      <div className="shrink-0 border-b border-border px-4 py-2 text-[11px] font-medium text-muted-foreground">
        Scripts
      </div>
      <ul className="max-h-[40%] shrink-0 space-y-0.5 overflow-auto border-b border-border p-2">
        {scripts.map((script) => {
          const active = script.id === selectedId;
          return (
            <li key={script.id}>
              <button
                type="button"
                onClick={() => onSelect(script.id)}
                className={cn(
                  "flex w-full items-start gap-2 rounded-md px-2.5 py-2 text-left hover:bg-accent",
                  active && "bg-accent",
                )}
              >
                <StatusIcon status={script.status} />
                <span className="min-w-0 flex-1">
                  <span
                    className={cn(
                      "block truncate text-sm",
                      active && "font-medium",
                    )}
                  >
                    {script.name}
                  </span>
                  <span className="mt-0.5 block truncate font-mono text-[11px] text-muted-foreground">
                    {script.path}
                  </span>
                </span>
                {statusBadge(script.status)}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="min-h-0 flex-1 overflow-auto">
        {selected ? (
          <>
            <div className="border-b border-border px-4 py-2">
              <p className="text-sm font-medium">{selected.name}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {selected.description}
              </p>
            </div>
            <pre className="p-4 font-mono text-xs leading-5 whitespace-pre-wrap text-foreground">
              {selected.body}
            </pre>
          </>
        ) : (
          <p className="p-4 text-xs text-muted-foreground">
            Select a script to inspect.
          </p>
        )}
      </div>
    </div>
  );
}

function ResultsPane({ script }: { script: TestScript | null }) {
  if (!script) {
    return (
      <div className="flex h-full items-center justify-center bg-background p-4 text-xs text-muted-foreground">
        No script selected
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-2">
        <span className="text-[11px] font-medium text-muted-foreground">
          Results
        </span>
        {statusBadge(script.status)}
        <span className="text-[11px] text-muted-foreground">
          {formatDuration(script.durationMs)} · {formatTime(script.lastRunAt)}
        </span>
      </div>

      {script.status === "pending" ? (
        <p className="p-4 font-mono text-xs text-muted-foreground">
          No results yet — script has not been run.
        </p>
      ) : (
        <>
          <ul className="min-h-0 flex-1 space-y-1 overflow-auto p-3">
            {script.steps.map((step, i) => (
              <li
                key={`${step.name}-${i}`}
                className="rounded-md border border-border px-3 py-2"
              >
                <div className="flex items-center gap-2">
                  <StatusIcon status={step.status} />
                  <span className="min-w-0 flex-1 truncate text-sm">
                    {step.name}
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {formatDuration(step.durationMs)}
                  </span>
                  {statusBadge(step.status)}
                </div>
                {step.message ? (
                  <p className="mt-1.5 pl-5 font-mono text-[11px] text-destructive">
                    {step.message}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
          <div className="shrink-0 border-t border-border">
            <div className="px-4 py-1.5 text-[11px] font-medium text-muted-foreground">
              Output
            </div>
            <pre className="max-h-40 overflow-auto px-4 pb-4 font-mono text-xs leading-5 whitespace-pre-wrap text-muted-foreground">
              {script.output || "—"}
            </pre>
          </div>
        </>
      )}
    </div>
  );
}
