// Builds a copy-pasteable curl command from a captured request.

/** Wrap in single quotes for POSIX shells: ' becomes '\'' */
const q = (s: string) => `'${String(s).replace(/'/g, `'\\''`)}'`;

export interface CurlInput {
  method: string;
  url: string;
  headers?: Record<string, string>;
  /** string, FormData (React Native) or any JSON-serializable value */
  body?: unknown;
}

export function buildCurl({ method, url, headers = {}, body }: CurlInput): string {
  const m = (method || 'GET').toUpperCase();
  const lines = [`curl --location --request ${m} ${q(url)}`];

  for (const [key, value] of Object.entries(headers)) lines.push(`--header ${q(`${key}: ${value}`)}`);

  if (body != null && body !== '') {
    const parts = typeof FormData !== 'undefined' && body instanceof FormData ? (body as any).getParts?.() : null;
    if (parts) {
      for (const p of parts) {
        if (p.uri) lines.push(`--form ${q(`${p.fieldName}=@${p.uri}`)}`);
        else lines.push(`--form ${q(`${p.fieldName}=${p.string ?? ''}`)}`);
      }
    } else {
      let data: string;
      if (typeof body === 'string') data = body;
      else {
        try {
          data = JSON.stringify(body);
        } catch {
          data = String(body);
        }
      }
      lines.push(`--data-raw ${q(data)}`);
    }
  }

  return lines.join(' \\\n  ');
}
