import type { ParsedRequest } from "./parseCurl";


const DEFAULT_HEADER_TEMPLATES: Record<string, string> = {
  Accept: "application/json, text/plain, */*",
  "Content-Type": "application/json",
  "Accept-Language": "en",
};

export function resolveDefaultHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const [key, template] of Object.entries(DEFAULT_HEADER_TEMPLATES)) {
    headers[key] = template;
  }
  return headers;
}

export function mergeWithDefaultHeaders(
  requestHeaders: Record<string, string>,
): Record<string, string> {
  const merged = resolveDefaultHeaders();
  for (const [key, value] of Object.entries(requestHeaders)) {
    const existing = Object.keys(merged).find(
      (k) => k.toLowerCase() === key.toLowerCase(),
    );
    if (existing) delete merged[existing];
    merged[key] = value;
  }
  return merged;
}

export function applyDefaultHeadersToRequest(
  request: ParsedRequest,
): ParsedRequest {
  return {
    ...request,
    headers: mergeWithDefaultHeaders(request.headers),
  };
}
