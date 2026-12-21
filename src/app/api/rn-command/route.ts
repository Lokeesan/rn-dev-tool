// Sends a command to a connected RN app (GET_STATE, DISPATCH, SET_STATE, or your own),
// or clears stored history: { "clear": true, "sessionId"?: string }.
import { devtoolReceiver } from "@/lib/devtool-receiver";

type Body = { sessionId?: string; command?: { type?: unknown; [k: string]: unknown }; clear?: boolean };

export async function POST(req: Request) {
  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return Response.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }
  const receiver = devtoolReceiver();

  if (body.clear) {
    receiver.clear(body.sessionId);
    return Response.json({ ok: true });
  }
  if (!body.sessionId || typeof body.command?.type !== "string") {
    return Response.json({ ok: false, error: "sessionId and command.type are required" }, { status: 400 });
  }
  // Command shape is validated by the app; the dashboard can send custom commands too.
  const sent = receiver.send(body.sessionId, body.command as Parameters<typeof receiver.send>[1]);
  return sent
    ? Response.json({ ok: true })
    : Response.json({ ok: false, error: "App is not connected" }, { status: 404 });
}
