"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

const LEGACY_STORAGE_KEY = "rn-metro-device-id";
const PERSIST_NAME = "rn-metro-device";

type MetroDeviceState = {
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
};

export const useMetroDeviceStore = create<MetroDeviceState>()(
  persist(
    (set) => ({
      selectedId: null,
      setSelectedId: (id) =>
        set({ selectedId: id?.trim() ? id.trim() : null }),
    }),
    {
      name: PERSIST_NAME,
      partialize: (state) => ({ selectedId: state.selectedId }),
      onRehydrateStorage: () => (state) => {
        if (state?.selectedId) return;
        try {
          const legacy = localStorage.getItem(LEGACY_STORAGE_KEY)?.trim();
          if (legacy) {
            useMetroDeviceStore.setState({ selectedId: legacy });
            localStorage.removeItem(LEGACY_STORAGE_KEY);
          }
        } catch {
          // shortcut: ignore private mode
        }
      },
    },
  ),
);

type Listener = () => void;

export function getSelectedMetroDeviceId(): string | null {
  return useMetroDeviceStore.getState().selectedId;
}

export function setSelectedMetroDeviceId(id: string | null) {
  useMetroDeviceStore.getState().setSelectedId(id);
}

export function subscribeMetroDevice(listener: Listener) {
  return useMetroDeviceStore.subscribe((state, prev) => {
    if (state.selectedId !== prev.selectedId) listener();
  });
}

export function appendMetroTargetId(
  params?: URLSearchParams | Record<string, string>,
): URLSearchParams {
  const sp =
    params instanceof URLSearchParams
      ? new URLSearchParams(params)
      : new URLSearchParams(params);
  const id = getSelectedMetroDeviceId();
  if (id) sp.set("targetId", id);
  return sp;
}

export function metroDeviceQueryString(
  params?: URLSearchParams | Record<string, string>,
): string {
  const qs = appendMetroTargetId(params).toString();
  return qs ? `?${qs}` : "";
}