"use client";

import { MetroDeviceSelect } from "@/components/metro-device-select";
import { getSelectedMetroDeviceId } from "@/lib/metro-device";
import { cn } from "@/lib/utils";
import {
  ScrollText,
  Terminal,
  Database,
  Flame,
  Code,
  Link2,
  Loader2,
  RotateCcw,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useState } from "react";
import { toast } from "react-toastify";
import { Button } from "./ui/button";

const MENU = [
  { href: "/", label: "curls", icon: Terminal },
  { href: "/logs", label: "logger", icon: ScrollText },
  { href: "/requests", label: "Requests", icon: Code },
  { href: "/store", label: "Store", icon: Database },
  { href: "/profiler", label: "Profiler", icon: Flame },
  { href: "/deep-link", label: "Deep Link", icon: Link2 },
];

export function Sidebar() {
  const pathname = usePathname();
  const [restarting, setRestarting] = useState(false);

  const handleRestartApp = useCallback(async () => {
    setRestarting(true);
    try {
      const targetId = getSelectedMetroDeviceId();
      const res = await fetch("/api/rn-restart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(targetId ? { targetId } : {}),
      });
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!data.ok) {
        toast.error(data.error ?? "Could not restart app");
        return;
      }
      toast.success("App reload triggered");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Request failed");
    } finally {
      setRestarting(false);
    }
  }, []);

  return (
    <nav className="flex w-44 shrink-0 flex-col gap-1 border-r border-border p-2">
      <MetroDeviceSelect />
      {MENU.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          className={cn(
            "flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-accent",
            pathname === href && "bg-accent font-medium",
          )}
        >
          <Icon className="h-4 w-4" />
          {label}
        </Link>
      ))}
      <Button
        variant="ghost"
        size="sm"
        className="w-full justify-start gap-2 mt-auto"
        onClick={handleRestartApp}
        disabled={restarting}
      >
        {restarting ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <RotateCcw className="h-4 w-4" />
        )}
        Restart App
      </Button>
    </nav>
  );
}
