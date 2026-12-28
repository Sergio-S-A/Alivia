import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { staticAsset } from '../apps/api/src/static-assets.mjs';

const directory = fileURLToPath(new URL('../apps/web/dist/assets/', import.meta.url));
for (const name of readdirSync(directory)) {
  if (!/\.(?:js|css)$/.test(name)) continue;
  const path = join(directory, name);
  const { brotli, gzip } = staticAsset(path);
  writeFileSync(path + '.br', brotli);
  writeFileSync(path + '.gz', gzip);
}

// Start downloading the selected route's static dependency graph while the entry
// module is still in flight. Follow static imports only so lazy private workspaces
// stay isolated from public and login routes.
const dist = join(directory, '..');
const manifest = JSON.parse(readFileSync(join(dist, '.vite/manifest.json'), 'utf8'));
const html = readFileSync(join(dist, 'index.html'), 'utf8');

function resolveEntryKey(target) {
  if (manifest[target]) return target;
  const match = Object.entries(manifest).find(
    ([, chunk]) => chunk.isDynamicEntry && chunk.name === target,
  );
  if (!match) throw new Error(`No se encontró la entrada de precarga en el manifiesto: ${target}`);
  return match[0];
}

const routeEntries = {
  Home: ['src/landing/LandingPage.tsx'],
  Login: ['src/LoginRoute.tsx'],
  PublicTracking: ['src/PublicTracking.tsx'],
  PublicTransactions: ['src/PublicTransactions.tsx'],
  App: ['AppShell', 'src/operational-storage.ts', 'src/command-recovery.ts'],
};

for (const [page, entries] of Object.entries(routeEntries)) {
  const links = new Set();
  const visited = new Set(['index.html']);
  function preload(key) {
    if (visited.has(key)) return;
    visited.add(key);
    const chunk = manifest[key];
    if (!chunk) return;
    links.add(`<link rel="modulepreload" crossorigin href="/${chunk.file}">`);
    for (const file of chunk.css ?? [])
      links.add(`<link rel="preload" as="style" crossorigin href="/${file}">`);
    for (const dependency of chunk.imports ?? []) preload(dependency);
  }
  for (const entry of entries) preload(resolveEntryKey(entry));
  writeFileSync(
    join(dist, page + '.html'),
    html.replace('  </head>', [...links, '  </head>'].join('\n')),
  );
}
