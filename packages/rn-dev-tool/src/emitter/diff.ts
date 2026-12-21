// Small structural diff for immutable state. Identical references are skipped
// without descending, so with Redux it only walks the branches that changed.

import type { StateChange } from '../protocol.ts';

const isObj = (v: unknown): v is Record<string | number, unknown> =>
  v !== null && typeof v === 'object' && !(v instanceof Date);

export function diffState(prev: unknown, next: unknown, limit = 500): { changes: StateChange[]; truncated: boolean } {
  const changes: StateChange[] = [];
  let truncated = false;

  const walk = (a: unknown, b: unknown, path: (string | number)[], depth: number) => {
    if (a === b || truncated) return;
    if (changes.length >= limit) {
      truncated = true;
      return;
    }
    if (!isObj(a) || !isObj(b) || Array.isArray(a) !== Array.isArray(b) || depth > 20) {
      changes.push({ type: 'CHANGE', path, value: b, oldValue: a });
      return;
    }
    for (const key of Object.keys(a)) {
      const k = Array.isArray(a) ? Number(key) : key;
      if (!(key in b)) changes.push({ type: 'REMOVE', path: [...path, k], oldValue: a[key] });
      else walk(a[key], b[key], [...path, k], depth + 1);
    }
    for (const key of Object.keys(b)) {
      if (!(key in a)) changes.push({ type: 'CREATE', path: [...path, Array.isArray(b) ? Number(key) : key], value: b[key] });
    }
  };

  walk(prev, next, [], 0);
  if (changes.length > limit) {
    changes.length = limit;
    truncated = true;
  }
  return { changes, truncated };
}
