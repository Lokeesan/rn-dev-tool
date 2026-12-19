import {
  fetchMetroInspectorTargets,
  metroTargetLabel,
  METRO_URL,
} from "@/lib/metro-targets";

export async function GET(req: Request) {
  try {
    const targets = await fetchMetroInspectorTargets(req.signal);
    return Response.json({
      ok: true,
      devices: targets.map((t) => ({
        id: t.id,
        title: t.title,
        label: metroTargetLabel(t),
      })),
    });
  } catch (err) {
    return Response.json(
      {
        ok: false,
        error: `Cannot reach Metro at ${METRO_URL}: ${(err as Error).message}`,
        devices: [] as { id: string; title: string; label: string }[],
      },
      { status: 503 },
    );
  }
}