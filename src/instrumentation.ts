// Starts the rn-devtool-bridge receiver when the Next.js server boots, so RN
// apps can connect (ws://<this machine>:8099/app) before any page is opened.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startDevtoolReceiver } = await import("@/lib/devtool-receiver");
  await startDevtoolReceiver();
}
