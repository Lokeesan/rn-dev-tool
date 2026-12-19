// Streams console logs of a running React Native app (via Metro's CDP inspector) as SSE.
// Dev tool only: it connects to localhost, never to a user-supplied host.
import {
  METRO_URL,
  readTargetIdFromUrl,
  resolveMetroInspectorTarget,
} from "@/lib/metro-targets";

type RemoteObject = {
  value?: unknown;
  description?: string;
  type: string;
  subtype?: string;
  objectId?: string;
  preview?: { properties: { name: string; value?: string }[] };
};

const ANSI = /\u001b\[[0-9;]*m/g;

function previewValue(a: RemoteObject): unknown {
  if (!a.preview) return a.description ?? a.type;
  const props = a.preview.properties;
  if (a.subtype === "array") {
    const arr: unknown[] = [];
    for (const p of props) {
      const i = Number(p.name);
      if (!Number.isNaN(i)) arr[i] = p.value;
    }
    return arr;
  }
  return Object.fromEntries(props.map((p) => [p.name, p.value]));
}

function argToText(v: unknown): string {
  if (typeof v === "string") return v;
  if (v === undefined) return "undefined";
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

export async function GET(req: Request) {
  const targetId = readTargetIdFromUrl(new URL(req.url));
  const enc = new TextEncoder();
  let ws: WebSocket | undefined;

  const stream = new ReadableStream({
    async start(ctrl) {
      const send = (event: string, data: unknown) => {
        try {
          ctrl.enqueue(
            enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
          );
        } catch {}
      };
      const end = () => {
        ws?.close();
        try {
          ctrl.close();
        } catch {}
      };
      req.signal.addEventListener("abort", end);

      try {
        const target = await resolveMetroInspectorTarget(targetId, req.signal);
        if (!target) throw new Error("Metro is running but no app is connected");

        ws = new WebSocket(target.webSocketDebuggerUrl);

        let nextId = 2;
        const pending = new Map<number, (v: unknown) => void>();
        // Serialize console handling so group depth / order stay correct while
        // we await Runtime.callFunctionOn for object/array args.
        let queue = Promise.resolve();

        const resolveArg = (a: RemoteObject): Promise<unknown> => {
          if ("value" in a) return Promise.resolve(a.value);
          if (a.type === "undefined") return Promise.resolve(undefined);
          if (!a.objectId || !ws || ws.readyState !== WebSocket.OPEN) {
            return Promise.resolve(previewValue(a));
          }

          return new Promise((resolve) => {
            const id = nextId++;
            const timer = setTimeout(() => {
              if (pending.delete(id)) resolve(previewValue(a));
            }, 1500);
            pending.set(id, (v) => {
              clearTimeout(timer);
              resolve(v);
            });
            try {
              // shortcut: JSON round-trip so circular / non-JSON values fall back cleanly
              ws!.send(
                JSON.stringify({
                  id,
                  method: "Runtime.callFunctionOn",
                  params: {
                    objectId: a.objectId,
                    functionDeclaration:
                      "function(){try{return JSON.parse(JSON.stringify(this))}catch(e){return (this&&this.toString)?this.toString():Object.prototype.toString.call(this)}}",
                    returnByValue: true,
                  },
                }),
              );
            } catch {
              clearTimeout(timer);
              pending.delete(id);
              resolve(previewValue(a));
            }
          });
        };

        const handleMessage = async (raw: string) => {
          const m = JSON.parse(raw);

          if (typeof m.id === "number" && pending.has(m.id)) {
            const done = pending.get(m.id)!;
            pending.delete(m.id);
            const r = m.result?.result as RemoteObject | undefined;
            if (m.error || !r) {
              done(null);
            } else if ("value" in r) {
              done(r.value);
            } else if (r.type === "undefined") {
              done(undefined);
            } else {
              done(r.description ?? null);
            }
            return;
          }

          if (m.method === "Runtime.consoleAPICalled") {
            const remoteArgs = (m.params.args ?? []) as RemoteObject[];
            const args = await Promise.all(remoteArgs.map(resolveArg));
            const text = args.map(argToText).join(" ").replace(ANSI, "");
            send("log", {
              level: m.params.type,
              ts: m.params.timestamp ?? Date.now(),
              text,
              args,
            });
          } else if (m.method === "Runtime.exceptionThrown") {
            const d = m.params.exceptionDetails;
            const text = d.exception?.description ?? d.text;
            send("log", {
              level: "error",
              ts: Date.now(),
              text,
              args: [text],
            });
          }
        };

        ws.onopen = () => {
          ws!.send(JSON.stringify({ id: 1, method: "Runtime.enable" }));
          send("status", `Connected to ${target.title ?? "app"}`);
        };
        ws.onmessage = (e) => {
          const data = String(e.data);
          // Responses to callFunctionOn must not wait behind the console queue
          // or object resolution deadlocks waiting on its own reply.
          const probe = JSON.parse(data);
          if (typeof probe.id === "number" && pending.has(probe.id)) {
            void handleMessage(data);
            return;
          }
          queue = queue.then(() => handleMessage(data)).catch(() => {});
        };
        // Metro allows one debugger per app, so React Native DevTools or another client evicts this one.
        ws.onclose = () => {
          send(
            "status",
            "Disconnected (another debugger may have taken over). Press Reconnect.",
          );
          end();
        };
      } catch (err) {
        send(
          "status",
          `Cannot reach Metro at ${METRO_URL}: ${(err as Error).message}`,
        );
        end();
      }
    },
    cancel() {
      ws?.close();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
    },
  });
}
