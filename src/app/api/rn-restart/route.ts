// Triggers a JS reload on a Metro-connected React Native app.
// Dev tool only: connects to localhost, never to a user-supplied host.
import {
  METRO_URL,
  resolveMetroInspectorTarget,
} from "@/lib/metro-targets";

type CdpMessage = {
  id?: number;
  method?: string;
  result?: {
    result?: { type?: string; value?: unknown };
    exceptionDetails?: { text?: string; exception?: { description?: string } };
  };
  error?: { message?: string };
};

const RELOAD_EXPR = `(() => {
  try {
    const RN = require("react-native");
    if (RN.DevSettings && typeof RN.DevSettings.reload === "function") {
      RN.DevSettings.reload();
      return JSON.stringify({ ok: true, via: "DevSettings" });
    }
    const ds = RN.NativeModules && RN.NativeModules.DevSettings;
    if (ds && typeof ds.reload === "function") {
      ds.reload();
      return JSON.stringify({ ok: true, via: "NativeModules.DevSettings" });
    }
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    return JSON.stringify({ ok: false, error: msg });
  }
  return JSON.stringify({
    ok: false,
    error: "Reload API not found. Use a __DEV__ build with DevSettings enabled.",
  });
})()`;

function reloadViaCdp(
  wsUrl: string,
  signal: AbortSignal,
): Promise<{ via?: string }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const id = 1;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      try {
        ws.close();
      } catch {}
      reject(err);
    };
    const ok = (via?: string) => {
      if (settled) return;
      settled = true;
      try {
        ws.close();
      } catch {}
      resolve({ via });
    };

    const timer = setTimeout(
      () => fail(new Error("CDP reload timed out")),
      10_000,
    );

    const onAbort = () => fail(new Error("Aborted"));
    signal.addEventListener("abort", onAbort);

    ws.onopen = () => {
      ws.send(JSON.stringify({ id: 0, method: "Runtime.enable" }));
      ws.send(
        JSON.stringify({
          id,
          method: "Runtime.evaluate",
          params: {
            expression: RELOAD_EXPR,
            returnByValue: true,
            awaitPromise: false,
          },
        }),
      );
    };

    ws.onmessage = (e) => {
      const msg = JSON.parse(String(e.data)) as CdpMessage;
      if (msg.id !== id) return;
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);

      if (msg.error?.message) {
        fail(new Error(msg.error.message));
        return;
      }
      const ex = msg.result?.exceptionDetails;
      if (ex) {
        fail(
          new Error(
            ex.exception?.description ?? ex.text ?? "Runtime exception",
          ),
        );
        return;
      }

      const raw = msg.result?.result?.value;
      if (typeof raw !== "string") {
        fail(new Error(`Unexpected reload result: ${typeof raw}`));
        return;
      }

      const parsed = JSON.parse(raw) as {
        ok: boolean;
        via?: string;
        error?: string;
      };
      if (!parsed.ok) {
        fail(new Error(parsed.error ?? "Reload failed"));
        return;
      }
      ok(parsed.via);
    };

    ws.onerror = () => fail(new Error("WebSocket error talking to Metro CDP"));
    ws.onclose = () => {
      if (!settled) fail(new Error("CDP socket closed before reload returned"));
    };
  });
}

async function reloadViaMetro(signal: AbortSignal): Promise<boolean> {
  try {
    const res = await fetch(`${METRO_URL}/reload`, {
      method: "POST",
      signal,
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function POST(req: Request) {
  try {
    const signal = req.signal;
    let targetId: string | null = null;
    try {
      const body = (await req.json()) as { targetId?: string };
      if (typeof body.targetId === "string" && body.targetId.trim()) {
        targetId = body.targetId.trim();
      }
    } catch {
      // empty body is fine
    }

    if (await reloadViaMetro(signal)) {
      return Response.json({ ok: true, via: "metro-reload" });
    }

    const target = await resolveMetroInspectorTarget(targetId, signal);
    if (!target) {
      return Response.json(
        {
          ok: false,
          error: "Metro is running but no app is connected",
        },
        { status: 503 },
      );
    }

    const { via } = await reloadViaCdp(target.webSocketDebuggerUrl, signal);

    return Response.json({
      ok: true,
      title: target.title ?? "app",
      via: via ?? "cdp",
    });
  } catch (err) {
    return Response.json(
      {
        ok: false,
        error: `Cannot restart app via Metro at ${METRO_URL}: ${(err as Error).message}`,
      },
      { status: 503 },
    );
  }
}