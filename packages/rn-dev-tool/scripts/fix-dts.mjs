// tsc rewrites './x.ts' to './x.js' in emitted .js files (rewriteRelativeImportExtensions)
// but leaves './x.ts' in the .d.ts files. Older TypeScript versions in consuming apps reject
// that, so rewrite relative specifiers to '.js' here.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (p.endsWith('.d.ts')) yield p;
  }
}

let changed = 0;
for (const file of walk(dist)) {
  const src = readFileSync(file, 'utf8');
  const out = src.replace(/(from\s+|import\s*\(\s*)(['"])(\.{1,2}\/[^'"]*?)\.ts\2/g, '$1$2$3.js$2');
  if (out !== src) { writeFileSync(file, out); changed++; }
}
console.log(`[fix-dts] rewrote .ts specifiers in ${changed} declaration file(s)`);
