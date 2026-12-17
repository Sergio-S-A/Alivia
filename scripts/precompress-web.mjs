import { readdirSync, writeFileSync } from 'node:fs';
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
