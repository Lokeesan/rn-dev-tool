#!/usr/bin/env node
// Builds the Next.js dashboard (repo root) in standalone mode and copies the
// self-contained server into ./dashboard, so the npm package can run it with
// plain `node dashboard/server.js` — no Next.js install needed in the RN app.
//
//   npm run build:dashboard        (runs automatically on `npm pack` / `npm publish`)

import { execSync } from 'node:child_process';
import { cpSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const appDir = resolve(pkgDir, '../..'); // the Next.js app at the repo root
const out = join(pkgDir, 'dashboard');

if (!existsSync(join(appDir, 'next.config.ts')) && !existsSync(join(appDir, 'next.config.js'))) {
  console.error(`[build-dashboard] No Next.js app found at ${appDir}`);
  process.exit(1);
}

// The dashboard's own dependencies (next, react...) live in the repo root's node_modules.
if (!existsSync(join(appDir, 'node_modules', 'next', 'package.json'))) {
  const pm = existsSync(join(appDir, 'pnpm-lock.yaml')) && !existsSync(join(appDir, 'package-lock.json')) ? 'pnpm' : 'npm';
  console.log(`[build-dashboard] Next.js isn't installed in ${appDir}; running \`${pm} install\` there first`);
  execSync(`${pm} install`, { cwd: appDir, stdio: 'inherit' });
}

console.log(`[build-dashboard] next build in ${appDir}`);
execSync('npx next build', { cwd: appDir, stdio: 'inherit', env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' } });

const standalone = join(appDir, '.next/standalone');
if (!existsSync(join(standalone, 'server.js'))) {
  console.error('[build-dashboard] .next/standalone/server.js missing. Is `output: "standalone"` set in next.config?');
  process.exit(1);
}

rmSync(out, { recursive: true, force: true });
cpSync(standalone, out, {
  recursive: true,
  dereference: true,
  // sharp is only for next/image optimization, which the dashboard doesn't use.
  filter: (src) => !/node_modules[\\/](sharp|@img)([\\/]|$)/.test(src),
});
cpSync(join(appDir, '.next/static'), join(out, '.next/static'), { recursive: true });
if (existsSync(join(appDir, 'public'))) cpSync(join(appDir, 'public'), join(out, 'public'), { recursive: true });

// npm drops nested .gitignore'd / package files it doesn't expect; mark the folder as ours.
writeFileSync(join(out, 'BUILD_INFO.json'), JSON.stringify({ builtAt: new Date().toISOString() }, null, 2));
console.log(`[build-dashboard] done -> ${out}`);
