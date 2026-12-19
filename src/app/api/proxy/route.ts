import { validateRequestUrl } from "@/lib/validateUrl";
import { NextResponse } from "next/server";
import { z } from "zod";

const MAX_BODY_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 30_000;

const requestSchema = z.object({
  method: z.string().min(1).max(16),
  url: z.string().url().max(2048),
  headers: z.record(z.string(), z.string()).default({}),
  body: z.string().max(MAX_BODY_BYTES).optional(),
  followRedirects: z.boolean().optional(),
});

const rateLimit = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 60;

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const entry = rateLimit.get(key);
  if (!entry || now > entry.resetAt) {
    rateLimit.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (entry.count >= RATE_LIMIT_MAX) return false;
  entry.count += 1;
  return true;
}

function headersToObject(headers: Headers): Record<string, string> {
  const result: Record<string, string> = {};
  headers.forEach((value, key) => {
    result[key] = value;
  });
  return result;
}

export async function POST(request: Request) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (!checkRateLimit(ip)) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Try again in a minute." },
      { status: 429 },
    );
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = requestSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request payload." },
      { status: 400 },
    );
  }

  const { method, url, headers, body, followRedirects } = parsed.data;
  const urlCheck = validateRequestUrl(url);
  if (!urlCheck.ok) {
    return NextResponse.json({ error: urlCheck.error }, { status: 400 });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const started = performance.now();

  try {
    const upstream = await fetch(urlCheck.url.toString(), {
      method: method.toUpperCase(),
      headers,
      body:
        body && !["GET", "HEAD"].includes(method.toUpperCase())
          ? body
          : undefined,
      redirect: followRedirects ? "follow" : "manual",
      signal: controller.signal,
    });

    const buffer = Buffer.from(await upstream.arrayBuffer());
    if (buffer.byteLength > MAX_BODY_BYTES) {
      return NextResponse.json(
        { error: "Response exceeds the 5 MB size limit." },
        { status: 413 },
      );
    }

    const contentType =
      upstream.headers.get("content-type") ?? "application/octet-stream";
    const isText =
      contentType.includes("json") ||
      contentType.includes("text") ||
      contentType.includes("xml") ||
      contentType.includes("javascript") ||
      contentType.includes("html");

    const timeMs = Math.round(performance.now() - started);

    return NextResponse.json({
      status: upstream.status,
      statusText: upstream.statusText,
      headers: headersToObject(upstream.headers),
      body: isText
        ? buffer.toString("utf8")
        : buffer.toString("base64"),
      contentType,
      isBinary: !isText,
      timeMs,
      size: buffer.byteLength,
    });
  } catch (err) {
    const message =
      err instanceof Error && err.name === "AbortError"
        ? "Request timed out after 30 seconds."
        : err instanceof Error
          ? err.message
          : "Request failed.";
    return NextResponse.json({ error: message }, { status: 502 });
  } finally {
    clearTimeout(timeout);
  }
}
