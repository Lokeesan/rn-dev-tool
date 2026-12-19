"use client";

import { cn } from "@/lib/utils";
import { useTheme } from "next-themes";
import { useMemo, useSyncExternalStore } from "react";
import JsonView from "react18-json-view";
import "react18-json-view/src/style.css";
import "react18-json-view/src/dark.css";

const subscribe = () => () => {};

export function JsonViewer({
  text,
  src,
  className,
  expandAll = true,
}: {
  /** Raw JSON string — parsed when `src` is not provided. */
  text?: string;
  /** Already-parsed value; preferred when you already have an object. */
  src?: unknown;
  className?: string;
  expandAll?: boolean;
}) {
  const { resolvedTheme } = useTheme();
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  const dark = mounted && resolvedTheme === "dark";

  const parsed = useMemo(() => {
    if (src !== undefined) return { ok: true as const, data: src };
    if (text === undefined) return { ok: false as const, raw: "" };
    try {
      return { ok: true as const, data: JSON.parse(text) as unknown };
    } catch {
      return { ok: false as const, raw: text };
    }
  }, [src, text]);

  if (!parsed.ok) {
    return (
      <pre
        className={cn(
          "overflow-auto p-4 font-mono text-xs whitespace-pre-wrap break-all",
          className,
        )}
      >
        {parsed.raw}
      </pre>
    );
  }

  return (
    <div
      className={cn(
        "overflow-auto p-3 font-mono text-[12px] leading-5",
        className,
      )}
    >
      <JsonView
        src={parsed.data}
        dark={dark}
        theme="vscode"
        collapsed={!expandAll}
        enableClipboard
        displaySize="collapsed"
        collapseStringsAfterLength={120}
        style={{ background: "transparent", fontSize: 12 }}
      />
    </div>
  );
}
