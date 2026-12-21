// Reads Redux state from the RN app. Prefers rn-devtool-bridge (reduxEnhancer in the app);
// falls back to Metro CDP Runtime.evaluate on global.__REDUX_STORE__.
// Short-lived connection so it does not hold the single Metro debugger slot.
// Dev tool only: connects to localhost, never to a user-supplied host.
import {
  devtoolReceiver,
  reduxSessionId,
  requestReduxState,
} from "@/lib/devtool-receiver";
import {
  METRO_URL,
  readTargetIdFromUrl,
  resolveMetroInspectorTarget,
} from "@/lib/metro-targets";

type CdpMessage = {
  id?: number;
  method?: string;
  result?: {
    result?: { type?: string; value?: unknown; description?: string };
    exceptionDetails?: { text?: string; exception?: { description?: string } };
  };
  error?: { message?: string };
};

// Looks for a Redux store on common global names, then JSON-stringifies getState().
// Apps should expose the store in __DEV__: global.__REDUX_STORE__ = store
const READ_STATE_EXPR = `(() => {
  const g = typeof globalThis !== "undefined" ? globalThis
    : typeof global !== "undefined" ? global : this;
  const keys = ["__REDUX_STORE__", "store", "$store", "__store__", "reduxStore"];
  for (const key of keys) {
    const s = g[key];
    if (s && typeof s.getState === "function") {
      try {
        return JSON.stringify({ ok: true, source: key, state: s.getState() });
      } catch (e) {
        return JSON.stringify({
          ok: false,
          source: key,
          error: "getState() is not JSON-serializable: " + (e && e.message ? e.message : String(e)),
        });
      }
    }
  }
  return JSON.stringify({
    ok: false,
    error: "No Redux store found. In __DEV__, set global.__REDUX_STORE__ = store after createStore/configureStore.",
  });
})()`;

function pickPath(state: unknown, path: string): unknown {
  if (!path) return state;
  const parts = path.split(".").filter(Boolean);
  let cur: unknown = state;
  for (const part of parts) {
    if (cur == null || typeof cur !== "object") {
      throw new Error(`Cannot read "${part}" under path "${path}"`);
    }
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function evaluateOnTarget(
  wsUrl: string,
  expression: string,
  signal: AbortSignal,
): Promise<{ value: unknown; description?: string }> {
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
    const ok = (value: unknown, description?: string) => {
      if (settled) return;
      settled = true;
      try {
        ws.close();
      } catch {}
      resolve({ value, description });
    };

    const timer = setTimeout(
      () => fail(new Error("CDP evaluate timed out")),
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
            expression,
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
      const remote = msg.result?.result;
      ok(remote?.value, remote?.description);
    };

    ws.onerror = () => fail(new Error("WebSocket error talking to Metro CDP"));
    ws.onclose = () => {
      if (!settled) fail(new Error("CDP socket closed before evaluate returned"));
    };
  });
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const path = url.searchParams.get("path")?.trim() ?? "";
  const targetId = readTargetIdFromUrl(url);

  // 1) rn-devtool-bridge: app uses reduxEnhancer(devtool)
  const receiver = devtoolReceiver();
  const sessionId = reduxSessionId(receiver, url.searchParams.get("session"));
  if (sessionId) {
    const session = receiver.getSessions().find((s) => s.id === sessionId);
    const title = session?.hello?.appName ?? "app";
    try {
      let state = await requestReduxState(receiver, sessionId);
      if (path) state = pickPath(state, path);
      return Response.json({
        ok: true,
        title,
        source: "rn-devtool-bridge",
        path: path || undefined,
        fetchedAt: Date.now(),
        state,
      });
    } catch (err) {
      return Response.json(
        { ok: false, title, source: "rn-devtool-bridge", error: (err as Error).message },
        { status: path ? 400 : 504 },
      );
    }
  }

  // An app using the bridge but without reduxEnhancer: say so instead of opening a
  // Metro debugger connection on every refresh (each one logs "Connection established/closed").
  const bridgeApp = receiver.getSessions().find((s) => s.connected);
  if (bridgeApp && url.searchParams.get("cdp") !== "1") {
    return Response.json(
      {
        ok: false,
        title: bridgeApp.hello?.appName ?? "app",
        source: "rn-devtool-bridge",
        error:
          "App is connected but doesn't send Redux state. Add reduxEnhancer(devtool) to your store's enhancers.",
      },
      { status: 422 },
    );
  }

  // 2) Metro CDP fallback: global.__REDUX_STORE__ (apps without the bridge)
  try {
    const target = await resolveMetroInspectorTarget(targetId, req.signal);
    if (!target) {
      return Response.json(
        {
          ok: false,
          error: "Metro is running but no app is connected",
        },
        { status: 503 },
      );
    }

    const { value } = await evaluateOnTarget(
      target.webSocketDebuggerUrl,
      READ_STATE_EXPR,
      req.signal,
    );

    if (typeof value !== "string") {
      return Response.json(
        {
          ok: false,
          error: `Unexpected evaluate result: ${typeof value}`,
        },
        { status: 502 },
      );
    }

    const parsed = JSON.parse(value) as {
      ok: boolean;
      source?: string;
      state?: unknown;
      error?: string;
    };

    if (!parsed.ok) {
      return Response.json(
        {
          ok: false,
          title: target.title ?? "app",
          source: parsed.source,
          error: parsed.error ?? "Failed to read store",
        },
        { status: 422 },
      );
    }

    let state = parsed.state;
    if (path) {
      try {
        state = pickPath(state, path);
      } catch (err) {
        return Response.json(
          {
            ok: false,
            title: target.title ?? "app",
            source: parsed.source,
            error: (err as Error).message,
          },
          { status: 400 },
        );
      }
    }

    return Response.json({
      ok: true,
      title: target.title ?? "app",
      source: parsed.source,
      path: path || undefined,
      fetchedAt: Date.now(),
      state,
    });
  } catch (err) {
    return Response.json(
      {
        ok: false,
        error: `Cannot reach Metro at ${METRO_URL}: ${(err as Error).message}`,
      },
      { status: 503 },
    );
  }
}
