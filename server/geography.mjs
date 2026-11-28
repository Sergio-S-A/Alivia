import { readFileSync } from 'node:fs';

const original = JSON.parse(readFileSync(new URL('./data/piura-geography.json', import.meta.url), 'utf8'));
export const operations = JSON.parse(readFileSync(new URL('./data/piura-operations.json', import.meta.url), 'utf8'));
export const geography = { ...original, version: operations.version, capturedAt: operations.capturedAt,
  places: { ...original.places, ...Object.fromEntries(operations.sites.map(s => [s.id, s])) },
  routes: [...original.routes.filter(r => !r.from.startsWith('acopio-') && !r.to.startsWith('acopio-')), ...operations.routes] };
const key = p => `${p[0].toFixed(6)},${p[1].toFixed(6)}`;
const arcIds = points => points.slice(1).flatMap((p, i) => key(points[i]) === key(p) ? [] : [`${key(points[i])}>${key(p)}`]);
const boundaries = JSON.parse(readFileSync(new URL('../public/piura-districts.geojson', import.meta.url), 'utf8'));
export const territorialCommune = c => ({ ...c, boundary: boundaries.features.find(f => f.properties.communeId === c.id)?.properties ?? null });
export const distance = (a, b) => {
  const rad = Math.PI / 180;
  const h = Math.sin((b[0] - a[0]) * rad / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin((b[1] - a[1]) * rad / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
};

// Cada arco procede de un trazado de conducción OSRM. No se invierten arcos:
// las rutas capturadas en ambos sentidos conservan el sentido de las calles.
export function geographicGraph() {
  const nodes = new Map(), arcs = new Map(), endpoints = {};
  const node = point => {
    const id = key(point);
    if (!nodes.has(id)) nodes.set(id, { id, position: point });
    return id;
  };
  for (const route of geography.routes) {
    const ids = route.points.map(node);
    for (const [entity, endpoint] of [[route.from, ids[0]], [route.to, ids.at(-1)]]) {
      endpoints[entity] ??= [];
      if (!endpoints[entity].includes(endpoint)) endpoints[entity].push(endpoint);
    }
    for (let i = 1; i < ids.length; i++) {
      const from = ids[i - 1], to = ids[i];
      if (from === to) continue;
      const id = `${from}>${to}`;
      if (!arcs.has(id)) arcs.set(id, { id, from, to, directed: true, points: [route.points[i - 1], route.points[i]], distance: distance(route.points[i - 1], route.points[i]), blocked: false });
    }
  }
  for (const closure of operations.closures) {
    const ids = new Set([...arcIds(closure.points), ...arcIds([...closure.points].reverse())]);
    for (const edge of arcs.values()) if (ids.has(edge.id)) {
      edge.blocked = true; edge.closureId = closure.id; edge.name = closure.name; edge.evidence = closure.evidence;
    }
  }
  return { nodes: [...nodes.values()], edges: [...arcs.values()], endpoints, source: 'OpenStreetMap / OSRM', capturedAt: geography.capturedAt, version: geography.version };
}

export function preloadedRoute(d, dispatch) {
  if (d.graph.version !== operations.version) return null; // Compatibilidad con estados/fixtures anteriores.
  const candidates = operations.routes.filter(r => r.from === dispatch.warehouseId && r.to === dispatch.communeId);
  const blockedEdges = d.graph.edges.filter(e => e.blocked);
  const blocked = new Set(blockedEdges.map(e => e.id));
  const convert = r => r ? { available: true, points: r.points, edgeIds: arcIds(r.points), nodeIds: [r.from, r.to], distance: r.distance, source: r.source, capturedAt: r.capturedAt, kind: r.kind, roadNames: r.roadNames } : null;
  const normal = convert(candidates.find(r => r.kind === 'normal'));
  const alternative = convert(candidates.find(r => r.kind === 'alternative'));
  const affected = normal?.edgeIds.some(id => blocked.has(id)) ?? false;
  const normalIds = new Set(normal?.edgeIds ?? []);
  const relevantClosures = operations.closures.filter(c => blockedEdges.some(e => e.closureId === c.id && normalIds.has(e.id)));
  const viableAlternative = alternative && !alternative.edgeIds.some(id => blocked.has(id)) ? alternative : null;
  // Cura Mori demuestra un acceso final cerrado sin desvío precargado: no acredita aislamiento real.
  const usable = !affected ? normal : viableAlternative;
  return { ...(usable ?? { available: false, points: [], edgeIds: [], nodeIds: [], distance: 0, source: 'OpenStreetMap / OSRM · captura estática de conducción', capturedAt: operations.capturedAt }),
    scenario: { normal, alternative: viableAlternative, affected, closures: relevantClosures,
      simulated: true, limitation: operations.limitations } };
}

export function applyVerifiedGeography(d) {
  if (d.geographyVersion === geography.version) return false;
  for (const c of d.communes) {
    const reference = geography.places[c.id];
    if (reference) { c.position = reference.position; c.geography = reference; }
  }
  for (const w of d.warehouses) {
    const reference = geography.places[w.id];
    if (reference) { w.name = reference.reference; w.position = reference.position; w.geography = reference; w.simulated = true; }
  }
  d.graph = geographicGraph();
  d.geographyVersion = geography.version;
  return true;
}
