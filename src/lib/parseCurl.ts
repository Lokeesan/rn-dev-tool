import { parse as shellParse } from "shell-quote";

export type ParsedRequest = {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
  followRedirects: boolean;
  insecure: boolean;
  query?: string;
};

export type ParseResult =
  | { ok: true; request: ParsedRequest; warnings: string[] }
  | { ok: false; error: string; warnings: string[] };

function normalizeCurl(input: string): string {
  return input
    .trim()
    .replace(/\\\r?\n/g, " ")
    .replace(/\s+/g, " ");
}

function stripCurlPrefix(input: string): string {
  return input.replace(/^curl\s+/i, "");
}

function isUrlToken(arg: string): boolean {
  return /^https?:\/\//i?.test?.(arg) || arg?.startsWith?.("www.");
}

function setHeader(
  headers: Record<string, string>,
  line: string,
): void {
  const idx = line.indexOf(":");
  if (idx === -1) return;
  const key = line.slice(0, idx).trim();
  const value = line.slice(idx + 1).trim();
  if (key) headers[key] = value;
}

export function parseCurl(input: string): ParseResult {
  const warnings: string[] = [];
  const trimmed = input.trim();
  if (!trimmed) {
    return { ok: false, error: "Paste a cURL command to get started.", warnings };
  }

  const normalized = stripCurlPrefix(normalizeCurl(trimmed));
  let args: string[];
  try {
    args = shellParse(normalized) as string[];
  } catch {
    return { ok: false, error: "Could not tokenize cURL command.", warnings };
  }

  if (args.length === 0) {
    return { ok: false, error: "Empty cURL command.", warnings };
  }

  let method: string | undefined;
  let url: string | undefined;
  const headers: Record<string, string> = {};
  const dataParts: string[] = [];
  let useGetWithQuery = false;
  let followRedirects = false;
  let insecure = false;

  const takeValue = (i: number, flag: string): [string | undefined, number] => {
    const next = args[i + 1];
    if (next === undefined || next.startsWith("-")) {
      warnings.push(`Flag ${flag} is missing a value.`);
      return [undefined, i];
    }
    return [next, i + 1];
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg?.startsWith?.("-")) {
      if (isUrlToken(arg)) {
        url = arg.startsWith("http") ? arg : `https://${arg}`;
      }
      continue;
    }

    switch (arg) {
      case "-X":
      case "--request": {
        const [value, nextI] = takeValue(i, arg);
        if (value) method = value.toUpperCase();
        i = nextI;
        break;
      }
      case "-H":
      case "--header": {
        const [value, nextI] = takeValue(i, arg);
        if (value) setHeader(headers, value);
        i = nextI;
        break;
      }
      case "-d":
      case "--data":
      case "--data-raw":
      case "--data-binary":
      case "--data-urlencode": {
        const [value, nextI] = takeValue(i, arg);
        if (value !== undefined) dataParts.push(value);
        i = nextI;
        break;
      }
      case "-u":
      case "--user": {
        const [value, nextI] = takeValue(i, arg);
        if (value) {
          headers.Authorization = `Basic ${btoa(value)}`;
        }
        i = nextI;
        break;
      }
      case "--url": {
        const [value, nextI] = takeValue(i, arg);
        if (value) url = value;
        i = nextI;
        break;
      }
      case "-A":
      case "--user-agent": {
        const [value, nextI] = takeValue(i, arg);
        if (value) headers["User-Agent"] = value;
        i = nextI;
        break;
      }
      case "-b":
      case "--cookie": {
        const [value, nextI] = takeValue(i, arg);
        if (value) headers.Cookie = value;
        i = nextI;
        break;
      }
      case "-G":
      case "--get":
        useGetWithQuery = true;
        break;
      case "-L":
      case "--location":
        followRedirects = true;
        break;
      case "-k":
      case "--insecure":
        insecure = true;
        warnings.push(
          "Insecure TLS (-k) is noted but not applied by the server proxy.",
        );
        break;
      case "-F":
      case "--form":
        warnings.push("Multipart form (-F) is not fully supported yet.");
        i = takeValue(i, arg)[1];
        break;
      case "-I":
      case "--head":
        method = "HEAD";
        break;
      default:
        if (arg.startsWith("-")) {
          warnings.push(`Unsupported flag: ${arg}`);
        }
        break;
    }
  }

  if (!url) {
    return {
      ok: false,
      error: "No URL found. Include https://… in the command.",
      warnings,
    };
  }

  if (!url.startsWith("http")) {
    url = `https://${url}`;
  }

  let body = dataParts.length > 0 ? dataParts.join("&") : undefined;
  let query = undefined;
  let resolvedMethod = method;

  if (useGetWithQuery && body) {
    try {
      const base = new URL(url);
      const params = new URLSearchParams(body);
      params.forEach((value, key) => base.searchParams.set(key, value));
      url = base.toString();
      body = undefined;
      resolvedMethod = resolvedMethod ?? "GET";
    } catch {
      warnings.push("Could not merge -G query parameters into URL.");
    }
  }

  if (!resolvedMethod) {
    resolvedMethod = body ? "POST" : "GET";
  }

  if (resolvedMethod === "GET") {
    const base = new URL(url);
    query = JSON.stringify(Object.fromEntries(base.searchParams.entries())) ?? {};
  }

  if (
    body &&
    !headers["Content-Type"] &&
    !headers["content-type"] &&
    (resolvedMethod === "POST" ||
      resolvedMethod === "PUT" ||
      resolvedMethod === "PATCH")
  ) {
    const looksJson =
      (body.startsWith("{") && body.endsWith("}")) ||
      (body.startsWith("[") && body.endsWith("]"));
    headers["Content-Type"] = looksJson
      ? "application/json"
      : "application/x-www-form-urlencoded";
  }

  return {
    ok: true,
    request: {
      method: resolvedMethod,
      url,
      headers,
      body,
      query,
      followRedirects,
      insecure,
    },
    warnings,
  };
}
