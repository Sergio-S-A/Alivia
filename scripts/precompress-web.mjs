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

// Start downloading the selected public page while the entry module is still in flight.
// Follow static dependencies only. Lazy private workspaces must stay out of these pages.
const dist = join(directory, '..');
const manifest = JSON.parse(readFileSync(join(dist, '.vite/manifest.json'), 'utf8'));
const html = readFileSync(join(dist, 'index.html'), 'utf8');
for (const page of ['PublicTracking', 'PublicTransactions']) {
  const links = new Set();
  const visited = new Set(['index.html']);
  function preload(key) {
    if (visited.has(key)) return;
    visited.add(key);
    const chunk = manifest[key];
    links.add(`<link rel="modulepreload" crossorigin href="/${chunk.file}">`);
    for (const file of chunk.css ?? [])
      links.add(`<link rel="preload" as="style" crossorigin href="/${file}">`);
    for (const dependency of chunk.imports ?? []) preload(dependency);
  }
  preload('src/' + page + '.tsx');
  writeFileSync(
    join(dist, page + '.html'),
    html.replace('  </head>', [...links, '  </head>'].join('\n')),
  );
}
