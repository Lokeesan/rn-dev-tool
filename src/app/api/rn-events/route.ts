// Streams rn-devtool-bridge events (network, Redux, custom) to the browser as SSE.
// On connect it sends the current sessions and the stored history, then live events.
import { devtoolReceiver } from "@/lib/devtool-receiver";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const receiver = devtoolReceiver();
  try {
    await receiver.ready;
  } catch (err) {
    return Response.json({ ok: false, error: (err as Error).message }, { status: 503 });
  }

  const enc = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream({
    start(ctrl) {
      let closed = false;
      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          ctrl.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          closed = true;
        }
      };
      send("sessions", receiver.getSessions());
      send("history", receiver.getEvents());

      // Batch live events so a burst of requests doesn't flood the browser.
      let pending: unknown[] = [];
      let timer: ReturnType<typeof setTimeout> | null = null;
      const offEvent = receiver.onEvent((e) => {
        pending.push(e);
        timer ??= setTimeout(() => {
          timer = null;
          const batch = pending;
          pending = [];
          send("events", batch);
        }, 50);
      });
      const offSessions = receiver.onSessionsChange((s) => send("sessions", s));
      const ping = setInterval(() => send("ping", Date.now()), 15_000);

      cleanup = () => {
        closed = true;
        offEvent();
        offSessions();
        clearInterval(ping);
        if (timer) clearTimeout(timer);
      };
      req.signal.addEventListener("abort", () => {
        cleanup();
        try {
          ctrl.close();
        } catch {}
      });
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
    },
  });
}
