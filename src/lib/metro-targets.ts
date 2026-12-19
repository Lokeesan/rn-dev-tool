// Metro CDP target helpers (server-only; connects to localhost Metro).

export const METRO_URL = process.env.METRO_URL ?? "http://localhost:8081";

export type MetroInspectorTarget = {
  id: string;
  title: string;
  description?: string;
  webSocketDebuggerUrl: string;
};

type RawTarget = {
  id?: string;
  title?: string;
  description?: string;
  webSocketDebuggerUrl?: string;
};

export function metroTargetLabel(target: MetroInspectorTarget): string {
  const title = target.title?.trim();
  if (title) return title;
  const desc = target.description?.trim();
  if (desc) return desc;
  return target.id;
}

export async function fetchMetroInspectorTargets(
  signal?: AbortSignal,
): Promise<MetroInspectorTarget[]> {
  const res = await fetch(`${METRO_URL}/json/list`, {
    signal: signal ?? AbortSignal.timeout(8880),
  });
  const raw = (await res.json()) as RawTarget[];
  if (!Array.isArray(raw)) return [];

  const out: MetroInspectorTarget[] = [];
  for (const t of raw) {
    if (!t.webSocketDebuggerUrl || !t.id) continue;
    out.push({
      id: t.id,
      title: t.title?.trim() || "app",
      description: t.description?.trim(),
      webSocketDebuggerUrl: t.webSocketDebuggerUrl,
    });
  }
  return out;
}

export function pickMetroInspectorTarget(
  targets: MetroInspectorTarget[],
  targetId?: string | null,
): MetroInspectorTarget | undefined {
  if (!targets.length) return undefined;
  if (targetId) {
    const match = targets.find((t) => t.id === targetId);
    if (match) return match;
  }
  return targets[0];
}

export function readTargetIdFromUrl(url: URL): string | null {
  const id = url.searchParams.get("targetId")?.trim();
  return id || null;
}

export async function resolveMetroInspectorTarget(
  targetId: string | null | undefined,
  signal?: AbortSignal,
): Promise<MetroInspectorTarget | undefined> {
  const targets = await fetchMetroInspectorTargets(signal);
  return pickMetroInspectorTarget(targets, targetId);
}