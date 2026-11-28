import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

// Reference geography is independent of accounts, inventory and operational state.
export const territory = JSON.parse(readFileSync(new URL('./data/piura-territory.json', import.meta.url), 'utf8'));
export const floodMetadata = JSON.parse(readFileSync(new URL('./data/piura-flood-2017-meta.json', import.meta.url), 'utf8'));
let floodIndex;
const pages = new Map();

export function parseMapBounds(value) {
  if (typeof value !== 'string' || value.length > 150) throw new Error('Extensión geográfica no válida.');
  const parts = value.split(',');
  if (parts.length !== 4 || parts.some(p => !p.trim())) throw new Error('Extensión geográfica no válida.');
  const [west, south, east, north] = parts.map(Number);
  if (![west, south, east, north].every(Number.isFinite) || west < -180 || east > 180 || south < -90 || north > 90 || west >= east || south >= north) throw new Error('Extensión geográfica no válida.');
  return [west, south, east, north];
}

export function floodInBounds(bounds, limit = 6000) {
  floodIndex ??= JSON.parse(readFileSync(new URL('./data/flood-2017/index.json', import.meta.url), 'utf8'));
  const [west, south, east, north] = bounds;
  const visible = floodIndex.filter(({ bbox: [w, s, e, n] }) => w <= east && e >= west && s <= north && n >= south);
  const needsZoom = visible.length > limit;
  const features = [];
  if (!needsZoom) {
    const ids = new Set(visible.map(item => item.id));
    for (const page of new Set(visible.map(item => item.page))) {
      if (!pages.has(page)) {
        const features = JSON.parse(gunzipSync(readFileSync(new URL(`./data/flood-2017/${page}`, import.meta.url))).toString('utf8'));
        pages.set(page, features);
        if (pages.size > 2) pages.delete(pages.keys().next().value);
      }
      features.push(...pages.get(page).filter(f => ids.has(f.properties.OBJECTID)));
    }
  }
  // No truncated subsets or fabricated generalized envelopes. Each returned polygon is whole.
  return { type: 'FeatureCollection', features, metadata: { ...floodMetadata, visibleCount: visible.length, needsZoom } };
}
