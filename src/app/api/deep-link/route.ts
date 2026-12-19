import {
  buildDeepLinkUrl,
  parseDeepLinkParamsJson,
  type DeepLinkPlatform,
} from "@/lib/deepLink";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

type Body = {
  platform?: DeepLinkPlatform;
  baseUrl?: string;
  paramsJson?: string;
};

async function openOnIos(url: string): Promise<void> {
  await execFileAsync("xcrun", ["simctl", "openurl", "booted", url], {
    timeout: 15_000,
  });
}

async function openOnAndroid(url: string): Promise<void> {
  await execFileAsync(
    "adb",
    ["shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", url],
    { timeout: 15_000 },
  );
}

export async function POST(req: Request) {
  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return Response.json({ ok: false, error: "Invalid JSON body." }, { status: 400 });
  }

  const platform = body.platform;
  if (platform !== "ios" && platform !== "android") {
    return Response.json(
      { ok: false, error: 'Platform must be "ios" or "android".' },
      { status: 400 },
    );
  }

  const paramsResult = parseDeepLinkParamsJson(body.paramsJson ?? "");
  if (!paramsResult.ok) {
    return Response.json({ ok: false, error: paramsResult.error }, { status: 400 });
  }

  const urlResult = buildDeepLinkUrl(body.baseUrl ?? "", paramsResult.params);
  if (!urlResult.ok) {
    return Response.json({ ok: false, error: urlResult.error }, { status: 400 });
  }

  const url = urlResult.url;

  try {
    if (platform === "ios") {
      await openOnIos(url);
    } else {
      await openOnAndroid(url);
    }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to open URL on emulator.";
    const hint =
      platform === "ios"
        ? "Is an iOS Simulator booted? Try: xcrun simctl list devices booted"
        : "Is adb connected to a running emulator? Try: adb devices";
    return Response.json(
      {
        ok: false,
        error: message,
        hint,
        url,
      },
      { status: 502 },
    );
  }

  return Response.json({ ok: true, url });
}