import type { ParsedRequest } from "./parseCurl";

export type UrlRequestConfig = {
  url: string;
  method?: string;
  params?: Record<string, string> | URLSearchParams | string;
  headers?: Record<string, string>;
  body?: string;
};

/** Axios-style config used in your app when opening cURL Studio. */
export type CurlStudioClientConfig = {
  baseURL?: string;
  url: string;
  method?: string;
  params?: Record<string, string> | URLSearchParams | string;
  data?: unknown;
  headers?: Record<string, string>;
};

export function joinApiUrl(baseURL: string | undefined, url: string): string {
  if (url.startsWith("http://") || url.startsWith("https://")) return url;
  if (!baseURL) return url;
  const base = baseURL.replace(/\/+$/, "");
  if (url.startsWith("/")) return `${base}${url}`;
  return `${base}/${url}`;
}

/** Same shape as `new URLSearchParams(config.params).toString()` in your app. */
export function paramsToQueryString(
  params: UrlRequestConfig["params"],
): string {
  if (params == null || params === "") return "";
  if (typeof params === "string") return params;
  return new URLSearchParams(params).toString();
}

function decodeParam(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function parseJsonRecord(raw: string): Record<string, string> | null {
  const decoded = decodeParam(raw.trim());
  if (!decoded) return null;
  try {
    const parsed: unknown = JSON.parse(decoded);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    const out: Record<string, string> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (val !== undefined && val !== null) {
        out[key] = String(val);
      }
    }
    return out;
  } catch {
    return null;
  }
}

function mergeParamsIntoUrl(url: string, paramsRaw: string): string {
  const base = new URL(url.startsWith("http") ? url : `https://${url}`);
  const decoded = decodeParam(paramsRaw.trim());
  if (!decoded) return base.toString();

  // Primary format: URLSearchParams(config.params).toString() → "a=1&b=2"
  const fromQueryString = new URLSearchParams(decoded);
  let merged = false;
  fromQueryString.forEach((value, key) => {
    merged = true;
    base.searchParams.set(key, value);
  });
  if (merged) return base.toString();

  // Optional fallback: JSON object in params
  const asJson = parseJsonRecord(decoded);
  if (asJson) {
    for (const [key, value] of Object.entries(asJson)) {
      base.searchParams.set(key, value);
    }
  }
  return base.toString();
}

/** Build studio URL with encoded query string (safe for JSON bodies). */
function buildStudioSearchParams(
  targetUrl: string,
  method: string | undefined,
  params: UrlRequestConfig["params"],
  body: string | undefined,
  headers?: Record<string, string>,
): URLSearchParams {
  const sp = new URLSearchParams();
  sp.set("url", targetUrl);
  if (method) sp.set("method", method.toUpperCase());

  const PARAMS = paramsToQueryString(params);
  if (PARAMS) sp.set("params", PARAMS);

  if (headers && Object.keys(headers).length > 0) {
    sp.set("headers", JSON.stringify(headers));
  }
  if (body != null && body !== "") sp.set("body", body);
  return sp;
}

/** Build `/?url=…&method=…&params=…` for cURL Studio (values are encoded safely). */
export function buildAppUrlFromConfig(
  config: UrlRequestConfig,
  origin = "",
): string {
  const qs = buildStudioSearchParams(
    config.url,
    config.method,
    config.params,
    config.body,
    config.headers,
  ).toString();
  return origin ? `${origin.replace(/\/$/, "")}/?${qs}` : `/?${qs}`;
}

/**
 * Matches your client snippet — use this instead of manual template strings
 * (manual `?url=${FULL_URL}` breaks without encodeURIComponent).
 *
 * `url` is baseURL + path only; query keys go in `params` (not concatenated onto url).
 */
export function buildCurlStudioUrl(
  config: CurlStudioClientConfig,
  studioOrigin = "http://localhost:8888",
): string {
  const METHOD = config.method?.toUpperCase();
  const targetUrl = joinApiUrl(config.baseURL, config.url);
  const DATA = JSON.stringify(config.data ?? {}, null, 2);

  const qs = buildStudioSearchParams(
    targetUrl,
    METHOD,
    config.params,
    DATA,
    config.headers,
  ).toString();

  return `${studioOrigin.replace(/\/$/, "")}?${qs}`;
}

function inferContentType(
  method: string,
  body: string,
  headers: Record<string, string>,
): void {
  if (
    !body ||
    headers["Content-Type"] ||
    headers["content-type"] ||
    !["POST", "PUT", "PATCH"].includes(method)
  ) {
    return;
  }
  const looksJson =
    (body.startsWith("{") && body.endsWith("}")) ||
    (body.startsWith("[") && body.endsWith("]"));
  headers["Content-Type"] = looksJson
    ? "application/json"
    : "application/x-www-form-urlencoded";
}

export function hasUrlRequestParams(searchParams: URLSearchParams): boolean {
  return searchParams.has("url");
}

export function parseRequestFromSearchParams(
  searchParams: URLSearchParams,
): ParsedRequest | null {
  const urlRaw = searchParams.get("url");
  if (!urlRaw?.trim()) return null;

  let url = decodeParam(urlRaw.trim());
  if (!url.startsWith("http")) {
    url = `https://${url}`;
  }

  const paramsRaw = searchParams.get("params");
  if (paramsRaw) {
    url = mergeParamsIntoUrl(url, paramsRaw);
  }

  const method = (
    searchParams.get("method")?.trim() || "GET"
  ).toUpperCase();

  const headers: Record<string, string> = {};
  const headerRaw =
    searchParams.get("headers") ?? searchParams.get("header") ?? "";
  if (headerRaw.trim()) {
    const parsed = parseJsonRecord(headerRaw);
    if (parsed) {
      Object.assign(headers, parsed);
    }
  }

  const bodyRaw = searchParams.get("body") ?? searchParams.get("data");
  const body = bodyRaw != null ? decodeParam(bodyRaw) : undefined;
  const resolvedBody = body && body.length > 0 ? body : undefined;

  inferContentType(method, resolvedBody ?? "", headers);

  return {
    method,
    url,
    headers,
    body: resolvedBody,
    followRedirects: false,
    insecure: false,
  };
}
