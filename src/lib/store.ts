"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ParsedRequest } from "./parseCurl";

export type ProxyResponse = {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  contentType: string;
  isBinary: boolean;
  timeMs: number;
  size: number;
};

export type HistoryEntry = {
  id: string;
  curl: string;
  label?: string;
  createdAt: number;
};

export type SavedRequest = {
  id: string;
  name: string;
  curl: string;
  createdAt: number;
};

const DEFAULT_AUTH_TOKEN = "";

type AppState = {
  authToken: string;
  curlInput: string;
  parsed: ParsedRequest | null;
  parseError: string | null;
  parseWarnings: string[];
  response: ProxyResponse | null;
  responseError: string | null;
  loading: boolean;
  history: HistoryEntry[];
  saved: SavedRequest[];
  setAuthToken: (value: string) => void;
  setCurlInput: (value: string) => void;
  setParsed: (
    parsed: ParsedRequest | null,
    error: string | null,
    warnings: string[],
  ) => void;
  setLoading: (loading: boolean) => void;
  setResponse: (response: ProxyResponse | null, error: string | null) => void;
  pushHistory: (curl: string) => void;
  restoreHistory: (id: string) => string | null;
  saveRequest: (name: string, curl: string) => void;
  removeSaved: (id: string) => void;
};

const HISTORY_LIMIT = 50;

function getRandomId () {
  const now = Date.now();
  const random = Math.random();
  return `${now}-${random.toString(36).substring(2, 15)}`;

}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      authToken: DEFAULT_AUTH_TOKEN,
      curlInput: `curl -X GET 'https://httpbin.org/get'`,
      parsed: null,
      parseError: null,
      parseWarnings: [],
      response: null,
      responseError: null,
      loading: false,
      history: [],
      saved: [],
      setAuthToken: (value) => set({ authToken: value }),
      setCurlInput: (value) => set({ curlInput: value }),
      setParsed: (parsed, parseError, parseWarnings) =>
        set({ parsed, parseError, parseWarnings }),
      setLoading: (loading) => set({ loading }),
      setResponse: (response, responseError) =>
        set({ response, responseError }),
      pushHistory: (curl) => {
        const entry: HistoryEntry = {
          id: getRandomId(),
          curl,
          createdAt: Date.now(),
        };
        set({
          history: [entry, ...get().history].slice(0, HISTORY_LIMIT),
        });
      },
      restoreHistory: (id) => {
        const item = get().history.find((h) => h.id === id);
        if (!item) return null;
        set({ curlInput: item.curl });
        return item.curl;
      },
      saveRequest: (name, curl) => {
        const entry: SavedRequest = {
          id: getRandomId(),
          name,
          curl,
          createdAt: Date.now(),
        };
        set({ saved: [entry, ...get().saved] });
      },
      removeSaved: (id) =>
        set({ saved: get().saved.filter((s) => s.id !== id) }),
    }),
    {
      name: "curl-tester-storage",
      partialize: (state) => ({
        authToken: state.authToken,
        curlInput: state.curlInput,
        history: state.history,
        saved: state.saved,
      }),
    },
  ),
);
