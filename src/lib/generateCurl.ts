import type { ParsedRequest } from "./parseCurl";

function shellEscape(value: string): string {
  if (/^[a-zA-Z0-9_./:?&=-]+$/.test(value)) return value;
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function generateCurl(request: ParsedRequest): string {
  const parts = ["curl"];
  parts.push("-X", request.method);
  parts.push(shellEscape(request.url));

  for (const [key, value] of Object.entries(request.headers)) {
    parts.push("-H", shellEscape(`${key}: ${value}`));
  }

  if (request.body) {
    parts.push("--data-raw", shellEscape(request.body));
  }

  if (request.followRedirects) {
    parts.push("-L");
  }

  return parts.join(" ");
}
