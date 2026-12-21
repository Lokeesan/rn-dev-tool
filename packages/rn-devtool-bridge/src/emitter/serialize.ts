// Safe serialization: handles cycles, functions, Dates, Maps/Sets, Errors,
// depth limits and big strings, so a weird value never crashes the app.

const MAX_DEPTH = 8;
const MAX_STRING = 10_000;
const MAX_KEYS = 500;

export function toSerializable(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.length > MAX_STRING ? value.slice(0, MAX_STRING) + '…[truncated]' : value;
  if (typeof value === 'undefined') return undefined; // dropped by JSON.stringify
  if (typeof value === 'function') return `[Function ${value.name || 'anonymous'}]`;
  if (typeof value === 'symbol' || typeof value === 'bigint') return String(value);
  if (depth >= MAX_DEPTH) return '[MaxDepth]';

  const obj = value as object;
  if (seen.has(obj)) return '[Circular]';
  seen.add(obj);

  if (obj instanceof Date) return obj.toISOString();
  if (obj instanceof Error) return { name: obj.name, message: obj.message, stack: obj.stack };
  if (obj instanceof Map) return { '[Map]': Array.from(obj.entries()).slice(0, MAX_KEYS).map(([k, v]) => [toSerializable(k, depth + 1, seen), toSerializable(v, depth + 1, seen)]) };
  if (obj instanceof Set) return { '[Set]': Array.from(obj).slice(0, MAX_KEYS).map((v) => toSerializable(v, depth + 1, seen)) };
  if (Array.isArray(obj)) return obj.slice(0, MAX_KEYS).map((v) => toSerializable(v, depth + 1, seen));

  const out: Record<string, unknown> = {};
  const keys = Object.keys(obj);
  for (const k of keys.slice(0, MAX_KEYS)) out[k] = toSerializable((obj as any)[k], depth + 1, seen);
  if (keys.length > MAX_KEYS) out['…'] = `${keys.length - MAX_KEYS} more keys`;
  return out;
}

// ---- Redaction ----
const SENSITIVE = /^(authorization|cookie|set-cookie|x-api-key|password|pass|token|access_?token|refresh_?token|secret|otp|pin)$/i;

export function redact<T>(value: T, depth = 0): T {
  if (!value || typeof value !== 'object' || depth > 6) return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1)) as any;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as any)) out[k] = SENSITIVE.test(k) ? '[REDACTED]' : redact(v, depth + 1);
  return out as T;
}

export function tryParseJson(text: string): unknown {
  try { return JSON.parse(text); } catch { return text; }
}
