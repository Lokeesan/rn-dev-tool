// Reads React fiber render stats from a Metro-connected RN app via CDP.
// Short-lived connection so it does not hold the single Metro debugger slot.
// Dev tool only: connects to localhost, never to a user-supplied host.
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

// Installs a light root tracker + commit counters, then walks fibers with
// componentName / displayName / screenName for easier identification.
// Apps need a __DEV__ build with React DevTools hook (default in RN debug).
const COLLECT_RENDERS_EXPR = `(() => {
  try {
    var g = typeof globalThis !== "undefined" ? globalThis
      : typeof global !== "undefined" ? global : this;
    var hook = g.__REACT_DEVTOOLS_GLOBAL_HOOK__;
    if (!hook) {
      return JSON.stringify({
        ok: false,
        error: "No __REACT_DEVTOOLS_GLOBAL_HOOK__. Use a __DEV__ / debug build.",
      });
    }

    var ns = g.__RN_CUSTOM_DEV_TOOL__ || (g.__RN_CUSTOM_DEV_TOOL__ = {});

    function unwrapType(type) {
      if (!type || typeof type === "string") return type;
      var cur = type;
      for (var i = 0; i < 6 && cur; i++) {
        if (cur.render) { cur = cur.render; continue; } // forwardRef / memo
        if (cur.type) { cur = cur.type; continue; } // memo
        if (cur._payload && cur._init) {
          try { cur = cur._init(cur._payload); continue; } catch (_) { break; }
        }
        break;
      }
      return cur || type;
    }

    function describeFiber(fiber) {
      if (!fiber || fiber.type == null) return null;
      if (typeof fiber.type === "string") {
        return {
          componentName: fiber.type,
          displayName: fiber.type,
          key: fiber.type,
        };
      }
      var raw = fiber.type;
      var inner = unwrapType(raw);
      var componentName =
        (inner && (inner.displayName || inner.name)) ||
        raw.displayName ||
        raw.name ||
        null;
      var displayName =
        raw.displayName ||
        (inner && inner.displayName) ||
        componentName;
      // Strip wrappers like Memo(Foo) / ForwardRef(Foo) for a clean label
      if (displayName && /^[A-Za-z]+\\(/.test(displayName)) {
        var m = displayName.match(/^[A-Za-z]+\\((.+)\\)$/);
        if (m) displayName = m[1];
      }
      if (!componentName && !displayName) return null;
      return {
        componentName: componentName || displayName,
        displayName: displayName || componentName,
        key: (displayName || componentName),
      };
    }

    function routeNameFromProps(props) {
      if (!props || typeof props !== "object") return null;
      if (props.route && typeof props.route.name === "string") return props.route.name;
      if (typeof props.name === "string" && (
        props.component || props.getComponent || props.children || props.options
      )) return props.name;
      if (props.options && typeof props.options.title === "string") return props.options.title;
      if (typeof props.screenName === "string") return props.screenName;
      return null;
    }

    function screenFromFiber(fiber, inherited) {
      var props = fiber.memoizedProps || fiber.pendingProps;
      var fromProps = routeNameFromProps(props);
      if (fromProps) return fromProps;
      var desc = describeFiber(fiber);
      if (desc) {
        var n = desc.displayName || desc.componentName || "";
        if (/Screen$/.test(n) || /Scene$/.test(n) || n === "Screen" || n === "SceneView") {
          // Prefer route prop; else use the Screen component's own name
          return fromProps || (/^(Screen|SceneView|NavigationContainer)$/.test(n) ? inherited : n);
        }
      }
      return inherited || null;
    }

    function makeId(componentName, displayName, screenName) {
      return (displayName || componentName || "?") +
        "@@" + (componentName || "") +
        "@@" + (screenName || "");
    }

    function bump(map, id, meta, ms) {
      var prev = map[id];
      if (!prev) {
        map[id] = {
          componentName: meta.componentName,
          displayName: meta.displayName,
          screenName: meta.screenName || null,
          renders: 1,
          totalMs: ms || 0,
          instances: 0,
          totalActualDuration: 0,
          selfBaseDuration: 0,
        };
      } else {
        prev.renders += 1;
        prev.totalMs += ms || 0;
        if (!prev.screenName && meta.screenName) prev.screenName = meta.screenName;
        if (meta.displayName && meta.displayName !== prev.componentName) {
          prev.displayName = meta.displayName;
        }
      }
    }

    function installTracker() {
      if (ns.trackerInstalled) return;
      ns.trackerInstalled = true;
      ns.roots = new Set();
      ns.commitRenders = Object.create(null);
      ns.commits = 0;
      ns.startedAt = Date.now();
      var orig = hook.onCommitFiberRoot;
      hook.onCommitFiberRoot = function (rendererID, root, priorityLevel) {
        try {
          if (root) ns.roots.add(root);
          ns.commits = (ns.commits || 0) + 1;
          function walk(fiber, depth, screen) {
            if (!fiber || depth > 40) return;
            var nextScreen = screenFromFiber(fiber, screen);
            var desc = describeFiber(fiber);
            if (desc && typeof fiber.type !== "string") {
              var rendered =
                fiber.actualDuration === undefined
                  ? false
                  : fiber.actualDuration > 0;
              if (rendered) {
                var id = makeId(desc.componentName, desc.displayName, nextScreen);
                bump(ns.commitRenders, id, {
                  componentName: desc.componentName,
                  displayName: desc.displayName,
                  screenName: nextScreen,
                }, fiber.actualDuration || 0);
              }
            }
            if (fiber.child) walk(fiber.child, depth + 1, nextScreen);
            if (fiber.sibling) walk(fiber.sibling, depth, screen);
          }
          if (root && root.current) walk(root.current, 0, null);
        } catch (_) {}
        if (typeof orig === "function") {
          return orig.apply(this, arguments);
        }
      };
    }

    function collectRoots() {
      var out = [];
      var seen = new Set();
      function addRoot(root) {
        if (!root || !root.current || seen.has(root)) return;
        seen.add(root);
        out.push(root);
      }
      if (ns.roots && ns.roots.forEach) ns.roots.forEach(addRoot);
      var renderers = hook.renderers || hook._renderers;
      if (renderers && hook.getFiberRoots && typeof renderers.forEach === "function") {
        renderers.forEach(function (_r, id) {
          try {
            var rs = hook.getFiberRoots(id);
            if (!rs) return;
            if (typeof rs.forEach === "function") rs.forEach(addRoot);
            else Array.from(rs).forEach(addRoot);
          } catch (_) {}
        });
      }
      var legacy = hook._fiberRoots || hook.fiberRoots || ns.roots;
      if (legacy) {
        var iter = legacy.values
          ? legacy.values()
          : typeof legacy.forEach === "function"
            ? null
            : Object.values(legacy);
        if (iter) {
          for (var root of iter) addRoot(root);
        } else if (legacy.forEach) {
          legacy.forEach(addRoot);
        }
      }
      return out;
    }

    installTracker();

    var live = Object.create(null);
    function walkLive(fiber, depth, screen) {
      if (!fiber || depth > 40) return;
      var nextScreen = screenFromFiber(fiber, screen);
      var desc = describeFiber(fiber);
      if (desc && typeof fiber.type !== "string") {
        var id = makeId(desc.componentName, desc.displayName, nextScreen);
        if (!live[id]) {
          live[id] = {
            componentName: desc.componentName,
            displayName: desc.displayName,
            screenName: nextScreen || null,
            instances: 0,
            totalActualDuration: 0,
            selfBaseDuration: 0,
            renders: 0,
            totalMs: 0,
          };
        }
        live[id].instances += 1;
        if (!live[id].screenName && nextScreen) live[id].screenName = nextScreen;
        if (fiber.actualDuration !== undefined) {
          live[id].totalActualDuration += fiber.actualDuration || 0;
        }
        if (fiber.selfBaseDuration !== undefined) {
          live[id].selfBaseDuration += fiber.selfBaseDuration || 0;
        }
      }
      if (fiber.child) walkLive(fiber.child, depth + 1, nextScreen);
      if (fiber.sibling) walkLive(fiber.sibling, depth, screen);
    }

    var roots = collectRoots();
    for (var i = 0; i < roots.length; i++) walkLive(roots[i].current, 0, null);

    return JSON.stringify({
      ok: true,
      commits: ns.commits || 0,
      startedAt: ns.startedAt || Date.now(),
      rootCount: roots.length,
      commitRenders: ns.commitRenders || {},
      live: live,
    });
  } catch (e) {
    return JSON.stringify({
      ok: false,
      error: String(e && e.message ? e.message : e),
    });
  }
})()`;

const RESET_EXPR = `(() => {
  try {
    var g = typeof globalThis !== "undefined" ? globalThis
      : typeof global !== "undefined" ? global : this;
    var ns = g.__RN_CUSTOM_DEV_TOOL__;
    if (ns) {
      ns.commitRenders = Object.create(null);
      ns.commits = 0;
      ns.startedAt = Date.now();
    }
    return JSON.stringify({ ok: true });
  } catch (e) {
    return JSON.stringify({
      ok: false,
      error: String(e && e.message ? e.message : e),
    });
  }
})()`;

function evaluateOnTarget(
  wsUrl: string,
  expression: string,
  signal: AbortSignal,
): Promise<{ value: unknown }> {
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
    const ok = (value: unknown) => {
      if (settled) return;
      settled = true;
      try {
        ws.close();
      } catch {}
      resolve({ value });
    };

    const timer = setTimeout(
      () => fail(new Error("CDP evaluate timed out")),
      12_000,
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
      ok(msg.result?.result?.value);
    };

    ws.onerror = () => fail(new Error("WebSocket error talking to Metro CDP"));
    ws.onclose = () => {
      if (!settled) fail(new Error("CDP socket closed before evaluate returned"));
    };
  });
}

type NamedEntry = {
  componentName?: string;
  displayName?: string;
  screenName?: string | null;
  instances?: number;
  totalActualDuration?: number;
  selfBaseDuration?: number;
  renders?: number;
  totalMs?: number;
};

export type ProfilerComponent = {
  id: string;
  name: string;
  componentName: string;
  displayName: string;
  screenName: string | null;
  renders: number;
  instances: number;
  totalMs: number;
  selfBaseMs: number;
  hot: boolean;
};

function mergeComponents(
  live: Record<string, NamedEntry>,
  commitRenders: Record<string, NamedEntry>,
  top: number,
): ProfilerComponent[] {
  const ids = new Set([...Object.keys(live), ...Object.keys(commitRenders)]);

  const rows: ProfilerComponent[] = [];
  for (const id of ids) {
    const c = commitRenders[id];
    const l = live[id];
    const componentName =
      c?.componentName || l?.componentName || id.split("@@")[1] || id;
    const displayName =
      c?.displayName || l?.displayName || componentName;
    const screenName = c?.screenName || l?.screenName || null;

    // Skip anonymous / host-like noise when there is no commit activity
    if (
      !c &&
      (componentName[0] === componentName[0]?.toLowerCase() ||
        componentName.startsWith("("))
    ) {
      continue;
    }

    rows.push({
      id,
      name: displayName,
      componentName,
      displayName,
      screenName,
      renders: c?.renders ?? 0,
      instances: l?.instances ?? 0,
      totalMs: Number(
        ((c?.totalMs ?? 0) || (l?.totalActualDuration ?? 0)).toFixed(2),
      ),
      selfBaseMs: Number((l?.selfBaseDuration ?? 0).toFixed(2)),
      hot: false,
    });
  }

  rows.sort((a, b) => {
    if (b.renders !== a.renders) return b.renders - a.renders;
    if (b.totalMs !== a.totalMs) return b.totalMs - a.totalMs;
    return b.instances - a.instances;
  });

  const sliced = rows.slice(0, top);
  if (sliced[0] && (sliced[0].renders > 0 || sliced[0].totalMs > 0)) {
    sliced[0].hot = true;
  }
  return sliced;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const top = Math.min(
    100,
    Math.max(5, Number(url.searchParams.get("top") ?? "25") || 25),
  );
  const reset = url.searchParams.get("reset") === "1";
  const targetId = readTargetIdFromUrl(url);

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

    if (reset) {
      await evaluateOnTarget(
        target.webSocketDebuggerUrl,
        RESET_EXPR,
        req.signal,
      );
    }

    const { value } = await evaluateOnTarget(
      target.webSocketDebuggerUrl,
      COLLECT_RENDERS_EXPR,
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
      error?: string;
      commits?: number;
      startedAt?: number;
      rootCount?: number;
      commitRenders?: Record<string, NamedEntry>;
      live?: Record<string, NamedEntry>;
    };

    if (!parsed.ok) {
      return Response.json(
        {
          ok: false,
          title: target.title ?? "app",
          error: parsed.error ?? "Failed to read profiler data",
        },
        { status: 422 },
      );
    }

    const components = mergeComponents(
      parsed.live ?? {},
      parsed.commitRenders ?? {},
      top,
    );

    const hot = components.find((c) => c.hot) ?? components[0];

    return Response.json({
      ok: true,
      title: target.title ?? "app",
      fetchedAt: Date.now(),
      commits: parsed.commits ?? 0,
      startedAt: parsed.startedAt,
      rootCount: parsed.rootCount ?? 0,
      components,
      hottest: hot?.displayName,
      hottestScreen: hot?.screenName ?? null,
      hottestId: hot?.id,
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
