// Network capture by patching XMLHttpRequest.prototype.
//
// In React Native both `fetch` (whatwg-fetch polyfill) and axios run on top of
// XMLHttpRequest, so one patch catches every library: axios, fetch, ky,
// apisauce, RTK Query, Apollo... and you can delete the console.log interceptor.
//
// Gotcha handled below: `fetch` sets xhr.responseType = 'blob', so
// xhr.responseText is unavailable and we read the Blob with FileReader.

import type { DevToolEmitter } from './emitter.ts';
import { redact, toSerializable, tryParseJson } from './serialize.ts';
import { buildCurl } from './curl.ts';
import type { ApiErrorPayload, CommandMap, EventMap } from '../protocol.ts';

const MAX_BODY = 256 * 1024; // chars, default
const TEXTUAL = /json|text|xml|html|javascript|x-www-form-urlencoded|graphql/i;

type Meta = { id: string; method: string; url: string; headers: Record<string, string>; start: number; done?: boolean };
const META = Symbol('devtoolMeta');

let uninstall: (() => void) | null = null;
let reqCounter = 0;

export interface CaptureNetworkOptions {
  /** Requests whose URL matches are not captured. Metro's /symbolicate and /logs are always ignored. */
  ignoreUrls?: string[];
  /** Max captured body size in characters. Default 256 KB. */
  maxBodySize?: number;
  /**
   * Attach a copy-pasteable curl command to every API event.
   * 'full' (default): real header values, so the command can be replayed as-is.
   * 'redacted': auth/cookie/token headers and body fields replaced with [REDACTED].
   * false: no curl.
   */
  curl?: 'full' | 'redacted' | false;
}

/**
 * Captures every request made through XMLHttpRequest, which in React Native
 * covers axios, fetch, RTK Query, Apollo, ky... Returns an uninstall function.
 */
export function captureNetwork<E extends EventMap, C extends CommandMap>(
  anyEmitter: DevToolEmitter<E, C>,
  opts: CaptureNetworkOptions = {},
): () => void {
  const emitter = anyEmitter as unknown as DevToolEmitter; // only built-in events are sent here
  if (!emitter.enabled || typeof XMLHttpRequest === 'undefined') return () => {};
  uninstall?.();
  const maxBody = opts.maxBodySize ?? MAX_BODY;
  const curlMode = opts.curl ?? 'full';

  const ignore = [/\/symbolicate$/, /\/logs$/, ...(opts.ignoreUrls?.map((url) => new RegExp(url)) ?? [])];
  const proto = XMLHttpRequest.prototype as any;
  const origOpen = proto.open;
  const origSetHeader = proto.setRequestHeader;
  const origSend = proto.send;

  proto.open = function (method: string, url: string, ...rest: unknown[]) {
    this[META] = { id: `r${++reqCounter}`, method: String(method).toUpperCase(), url: String(url), headers: {}, start: 0 } as Meta;
    return origOpen.call(this, method, url, ...rest);
  };

  proto.setRequestHeader = function (name: string, value: string) {
    const m: Meta | undefined = this[META];
    if (m) m.headers[name] = value;
    return origSetHeader.call(this, name, value);
  };

  proto.send = function (body?: unknown) {
    const xhr: XMLHttpRequest & { [META]?: Meta } = this;
    const m = xhr[META];
    if (!m || ignore.some((r) => r.test(m.url))) return origSend.call(this, body);

    m.start = Date.now();
    let curl: string | undefined;
    // Do all devtool work inside try/catch: instrumentation must never break the request.
    try {
      if (curlMode) {
        const redacted = curlMode === 'redacted';
        const curlBody =
          typeof body === 'string'
            ? redacted ? JSON.stringify(redact(tryParseJson(body))) : body.slice(0, maxBody)
            : body;
        curl = buildCurl({ method: m.method, url: m.url, headers: redacted ? redact(m.headers) : m.headers, body: curlBody });
      }
      emitter.emit('API_REQUEST', {
        requestId: m.id, method: m.method, url: m.url,
        headers: redact(m.headers),
        body: serializeRequestBody(body, maxBody),
        curl,
      });
    } catch {}

    const finish = (kind: 'load' | ApiErrorPayload['kind']) => {
      if (m.done) return;
      m.done = true;
      const durationMs = Date.now() - m.start;
      try {
        if (kind === 'load') {
          readResponseBody(xhr, maxBody).then(({ body: resBody, truncated }) => {
            emitter.emit('API_RESPONSE', {
              requestId: m.id, status: xhr.status,
              headers: redact(parseHeaders(xhr.getAllResponseHeaders())),
              body: redact(resBody), bodyTruncated: truncated, durationMs, curl,
            });
          });
        } else {
          emitter.emit('API_ERROR', {
            requestId: m.id, kind, durationMs, curl,
            message: kind === 'network' ? 'Network request failed' : kind === 'timeout' ? 'Request timed out' : 'Request aborted',
          });
        }
      } catch {}
    };

    xhr.addEventListener('load', () => finish('load'));
    xhr.addEventListener('error', () => finish('network'));
    xhr.addEventListener('timeout', () => finish('timeout'));
    xhr.addEventListener('abort', () => finish('abort'));

    return origSend.call(this, body);
  };

  uninstall = () => {
    proto.open = origOpen;
    proto.setRequestHeader = origSetHeader;
    proto.send = origSend;
    uninstall = null;
  };
  return uninstall;
}

function serializeRequestBody(body: unknown, maxBody: number): unknown {
  if (body == null) return undefined;
  if (typeof body === 'string') return redact(tryParseJson(body.slice(0, maxBody)));
  if (typeof FormData !== 'undefined' && body instanceof FormData) {
    // RN FormData exposes getParts()
    const parts = (body as any).getParts?.() ?? [];
    return { '[FormData]': parts.map((p: any) => ({ name: p.fieldName, value: p.string ?? (p.uri ? `[file ${p.uri}]` : '[binary]') })) };
  }
  return toSerializable(body);
}

async function readResponseBody(xhr: XMLHttpRequest, maxBody: number): Promise<{ body: unknown; truncated: boolean }> {
  const type = xhr.getResponseHeader('content-type') ?? '';
  if (type && !TEXTUAL.test(type)) return { body: `[${type} body not captured]`, truncated: false };

  let text: string | null = null;
  try {
    if (xhr.responseType === '' || xhr.responseType === 'text') text = xhr.responseText;
    else if (xhr.responseType === 'json') return { body: toSerializable(xhr.response), truncated: false };
    else if (xhr.responseType === 'blob' && xhr.response) text = await blobToText(xhr.response as Blob);
  } catch {
    return { body: '[body unreadable]', truncated: false };
  }
  if (text == null) return { body: undefined, truncated: false };
  const truncated = text.length > maxBody;
  const sliced = truncated ? text.slice(0, maxBody) : text;
  return { body: truncated ? sliced : tryParseJson(sliced), truncated };
}

function blobToText(blob: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsText(blob); // reading a Blob doesn't consume it: the app's own response.json() still works
    } catch {
      resolve(null);
    }
  });
}

function parseHeaders(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of raw.trim().split(/[\r\n]+/)) {
    const i = line.indexOf(':');
    if (i > 0) out[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  }
  return out;
}
