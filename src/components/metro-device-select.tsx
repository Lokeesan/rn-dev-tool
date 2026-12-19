"use client";

import {
  setSelectedMetroDeviceId,
  useMetroDeviceStore,
} from "@/lib/metro-device";
import { cn } from "@/lib/utils";
import { useEffect, useState } from "react";

type Device = { id: string; label: string };

const selectClassName =
  "h-8 w-full truncate rounded-md border border-border bg-background px-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-foreground/20";

export function MetroDeviceSelect() {
  const [devices, setDevices] = useState<Device[]>([]);
  const [offline, setOffline] = useState(false);
  const selectedId = useMetroDeviceStore((s) => s.selectedId);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const res = await fetch("/api/rn-devices");
        const data = (await res.json()) as {
          ok: boolean;
          devices?: Device[];
        };
        const m = new Map(data.devices?.reverse().map((d) => [d.label, d]));
        const devices = Array.from(m.values());

        if (cancelled) return;
        if (!data.ok || !devices) {
          setOffline(true);
          setDevices([]);
          return;
        }
        setOffline(false);
        setDevices(devices);
        const ids = new Set(devices.map((d) => d.id));

        const cur = useMetroDeviceStore.getState().selectedId;
        if (devices.length === 0) {
          if (cur) setSelectedMetroDeviceId(null);
        } else if (!cur || !ids.has(cur)) {
          setSelectedMetroDeviceId(devices[0].id);
        }
      } catch {
        if (!cancelled) {
          setOffline(true);
          setDevices([]);
        }
      }
    };

    void load();
    const id = setInterval(() => void load(), 3000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  if (offline) {
    return (
      <p className="px-1 text-[11px] text-muted-foreground">Metro offline</p>
    );
  }

  if (devices.length === 0) {
    return (
      <p className="px-1 text-[11px] text-muted-foreground">No app connected</p>
    );
  }

  if (devices.length === 1) {
    return (
      <p
        className="truncate px-1 text-[11px] text-muted-foreground"
        title={devices[0].label}
      >
        {devices[0].label}
      </p>
    );
  }

  const value = selectedId ?? devices[0].id;

  return (
    <label className="flex flex-col gap-1 px-1">
      <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
        Metro device
      </span>
      <select
        value={value}
        onChange={(e) => setSelectedMetroDeviceId(e.target.value)}
        className={cn(selectClassName)}
        aria-label="Metro device"
      >
        {devices.map((d) => (
          <option key={d.id} value={d.id}>
            {d.label?.split(" ")?.[1]?.replace("(", "")?.replace(")", "") ||
              d.label}
          </option>
        ))}
      </select>
    </label>
  );
}