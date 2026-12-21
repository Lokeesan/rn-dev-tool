// Server-only: the shared rn-devtool-bridge receiver for this Next.js process.
import { getReceiver, type DevToolReceiver } from "rn-devtool-bridge/receiver";

export const RECEIVER_PORT = Number(process.env.RN_DEVTOOL_RECEIVER_PORT ?? 8099);

export function devtoolReceiver(): DevToolReceiver {
  return getReceiver({ port: RECEIVER_PORT });
}

export async function startDevtoolReceiver() {
  const receiver = devtoolReceiver();
  try {
    await receiver.ready;
    console.log(`[rn-devtool] receiver listening on ws://0.0.0.0:${RECEIVER_PORT}/app`);
  } catch (err) {
    console.warn(
      `[rn-devtool] receiver could not start on port ${RECEIVER_PORT}: ${(err as Error).message}. ` +
        "Is another dashboard already running? Set RN_DEVTOOL_RECEIVER_PORT to use another port.",
    );
  }
  return receiver;
}

/** Most recent connected session that reported Redux, or a specific one. */
export function reduxSessionId(receiver: DevToolReceiver, sessionId?: string | null): string | null {
  if (sessionId) return sessionId;
  const sessions = receiver
    .getSessions()
    .filter((s) => s.connected)
    .sort((a, b) => b.connectedAt - a.connectedAt);
  for (const s of sessions) {
    if (receiver.getEvents(s.id, "REDUX_INIT").length > 0) return s.id;
  }
  return null;
}

/** Ask the app for its current Redux state and wait for the answer. */
export function requestReduxState(
  receiver: DevToolReceiver,
  sessionId: string,
  timeoutMs = 2500,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      off();
      reject(new Error("App did not answer GET_STATE in time"));
    }, timeoutMs);
    const off = receiver.on("REDUX_STATE", (e) => {
      if (e.sessionId !== sessionId) return;
      clearTimeout(timer);
      off();
      resolve(e.payload.state);
    });
    if (!receiver.send(sessionId, { type: "GET_STATE" })) {
      clearTimeout(timer);
      off();
      reject(new Error("App is not connected"));
    }
  });
}
