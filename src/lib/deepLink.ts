export type DeepLinkPlatform = "ios" | "android";

export const DEFAULT_DEEP_LINK_BASE = "https://gorafeeq.com/gorafeeq";

export const DEFAULT_DEEP_LINK_PARAMS_JSON = `{
  "pay_for_me_token": "wiolevXomFcqNPvAwNC7KORwcIL2oID0Zf08eXmV03Pv1rG6eraJ73atG_Il3eLNZW0Ymf6OrG-TwV8WC_PxUw"
}`;

export type DeepLinkParamsResult =
  | { ok: true; params: Record<string, string> }
  | { ok: false; error: string };

export type DeepLinkUrlResult =
  | { ok: true; url: string }
  | { ok: false; error: string };

function paramValueToString(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return null;
}

export type ExtractQueryParamsFromUrlResult =
  | { ok: true; params: Record<string, string>; baseUrl: string | null }
  | { ok: false };

function parseUrlForQueryExtraction(trimmed: string): URL | null {
  if (trimmed.startsWith("?")) {
    try {
      return new URL(trimmed, "https://example.invalid/");
    } catch {
      return null;
    }
  }
  const candidates = /^https?:\/\//i.test(trimmed)
    ? [trimmed]
    : [trimmed, `https://${trimmed}`];
  for (const candidate of candidates) {
    try {
      const url = new URL(candidate);
      if (url.protocol === "http:" || url.protocol === "https:") return url;
    } catch {
      // try next candidate
    }
  }
  return null;
}

/** When clipboard text is a URL (or `?a=b`), pull query string into param key/value pairs. */
export function extractQueryParamsFromUrl(
  raw: string,
): ExtractQueryParamsFromUrlResult {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false };

  const url = parseUrlForQueryExtraction(trimmed);
  if (!url) return { ok: false };

  const params: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    params[key] = value;
  });
  if (Object.keys(params).length === 0) return { ok: false };

  const baseUrl = trimmed.startsWith("?")
    ? null
    : `${url.origin}${url.pathname}`;

  return { ok: true, params, baseUrl };
}

export function formatDeepLinkParamsJson(params: Record<string, string>): string {
  return JSON.stringify(params, null, 2);
}

export function parseDeepLinkParamsJson(raw: string): DeepLinkParamsResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, params: {} };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: "Params must be valid JSON." };
  }
  if (parsed == null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "Params must be a JSON object." };
  }
  const params: Record<string, string> = {};
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!key) {
      return { ok: false, error: "Param keys cannot be empty." };
    }
    const asString = paramValueToString(value);
    if (asString === null) {
      return {
        ok: false,
        error: `Param "${key}" must be a string, number, or boolean.`,
      };
    }
    params[key] = asString;
  }
  return { ok: true, params };
}

export function buildDeepLinkUrl(
  baseUrl: string,
  params: Record<string, string>,
): DeepLinkUrlResult {
  const raw = baseUrl.trim();
  if (!raw) {
    return { ok: false, error: "Base URL is required." };
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, error: "Base URL is not valid." };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, error: "Base URL must use http or https." };
  }
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return { ok: true, url: url.toString() };
}

export function formatDeepLinkCommand(
  platform: DeepLinkPlatform,
  url: string,
): string {
  if (platform === "ios") {
    return `xcrun simctl openurl booted ${JSON.stringify(url)}`;
  }
  return `adb shell am start -a android.intent.action.VIEW -d ${JSON.stringify(url)}`;
}