import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSeed } from '../server/seed.mjs';
import { applyVerifiedGeography, geography, distance, operations } from '../server/geography.mjs';
import { suggestedRoute } from '../server/model.mjs';

test('ubicaciones conocidas corresponden a nodos OSM verificables, especialmente Monte Castillo y Cucungará', () => {
  const source = JSON.parse(readFileSync(new URL('../docs/geography/osm-places-source.json', import.meta.url))).response;
  for (const place of Object.values(geography.places)) {
    const osm = source.elements.find(n => place.source === `https://www.openstreetmap.org/node/${n.id}`);
    if (osm) assert.deepEqual(place.position, [osm.lat, osm.lon]);
    else {
      const nodeId = new URL(place.source).pathname.split('/').at(-1);
      const capture = readFileSync(new URL(`../docs/geography/operations/node-${nodeId}.osm`, import.meta.url), 'utf8');
      const lat = Number(capture.match(/\blat="([^"]+)"/)[1]), lon = Number(capture.match(/\blon="([^"]+)"/)[1]);
      assert.deepEqual(place.position, [lat, lon]);
      assert.ok(place.operationalSource.startsWith('https://'));
      assert.equal(place.currentStatus, 'ACTIVIDAD_ACTUAL_NO_VERIFICADA');
    }
  }
  assert.deepEqual(geography.places['monte-castillo'].position, [-5.2791699, -80.7130669]);
  assert.deepEqual(geography.places['cura-mori'].position, [-5.3202649, -80.6636591]);
});
test('recorridos siguen geometrías capturadas, omiten cierres y terminan a menos de 50 m del punto de referencia', () => {
  const d = createSeed(), vertices = new Set(geography.routes.flatMap(r => r.points.map(p => JSON.stringify(p))));
  const arcs = new Map(d.graph.edges.map(e => [e.id, e]));
  for (const w of d.warehouses) for (const c of d.communes) {
    const r = suggestedRoute(d, { warehouseId: w.id, communeId: c.id });
    if (c.id === 'cura-mori') { assert.equal(r.available, false); continue; }
    assert.equal(r.available, true);
    assert.ok(r.edgeIds.every(id => !arcs.get(id).blocked && arcs.get(id).directed));
    assert.ok(r.points.every(p => vertices.has(JSON.stringify(p))));
    assert.ok(distance(r.points[0], w.position) < 50); assert.ok(distance(r.points.at(-1), c.position) < 50);
  }
});
test('un arco vial con sentido único no habilita circulación en sentido contrario', () => {
  const d = { graph: { nodes: [{ id: 'a', position: [-5.2, -80.6] }, { id: 'b', position: [-5.21, -80.6] }], edges: [{ id: 'ab', from: 'a', to: 'b', directed: true, blocked: false }] } };
  assert.equal(suggestedRoute(d, { warehouseId: 'a', communeId: 'b' }).available, true);
  assert.equal(suggestedRoute(d, { warehouseId: 'b', communeId: 'a' }).available, false);
});
test('migración geográfica conserva operaciones, usuarios, saldos e informes; un segundo arranque no la repite', () => {
  const d = createSeed(); delete d.geographyVersion; d.communes[0].position = [-5, -80]; d.graph = { nodes: [], edges: [] };
  const keys = ['users', 'requests', 'proposals', 'assignments', 'dispatches', 'receipts', 'lots', 'reports', 'audit', 'commands'];
  const before = Object.fromEntries(keys.map(k => [k, structuredClone(d[k])]));
  assert.equal(applyVerifiedGeography(d), true);
  for (const k of keys) assert.deepEqual(d[k], before[k]);
  assert.equal(applyVerifiedGeography(d), false);
});
test('límites distritales son anillos cerrados construidos exclusivamente con vértices de relaciones OSM', () => {
  const source = JSON.parse(readFileSync(new URL('../docs/geography/osm-boundaries-source.json', import.meta.url))).response;
  const collection = JSON.parse(readFileSync(new URL('../public/piura-districts.geojson', import.meta.url)));
  assert.equal(collection.features.length, 6);
  for (const f of collection.features) {
    const relation = source.elements.find(r => f.properties.source === `https://www.openstreetmap.org/relation/${r.id}`);
    assert.ok(relation);
    const points = new Set(relation.members.flatMap(m => (m.geometry ?? []).map(p => JSON.stringify([p.lon, p.lat]))));
    for (const polygon of f.geometry.coordinates) for (const ring of polygon) {
      assert.deepEqual(ring[0], ring.at(-1)); assert.ok(ring.length > 3);
      assert.ok(ring.every(p => points.has(JSON.stringify(p))));
    }
  }
});


test('normal, cierre y alternativa se corresponden con trazados precapturados y el desvío evita el tramo cerrado', () => {
  const d = createSeed(), r = suggestedRoute(d, { warehouseId: 'acopio-amanecer', communeId: 'catacaos' });
  const blocked = new Set(d.graph.edges.filter(e => e.blocked).map(e => e.id));
  assert.equal(r.kind, 'alternative'); assert.equal(r.scenario.affected, true);
  assert.ok(r.scenario.normal.edgeIds.some(id => blocked.has(id)));
  assert.ok(r.scenario.alternative.edgeIds.every(id => !blocked.has(id)));
  assert.deepEqual(r.points, operations.routes.find(r => r.id === 'acopio-amanecer:catacaos:alternative').points);
  assert.ok(r.scenario.closures.every(c => c.evidence === 'SIMULADO' && c.source === null && c.eventDate === null));
  assert.ok(r.scenario.alternative.roadNames.includes('Avenida Grau'));
  assert.ok(r.scenario.normal.roadNames.includes('Avenida Guillermo Gullman'));
});

test('todos los recorridos normales y alternativos tienen extremos coherentes y puntos de vías capturadas', () => {
  for (const r of operations.routes) {
    assert.ok(distance(r.points[0], geography.places[r.from].position) < 50);
    assert.ok(distance(r.points.at(-1), geography.places[r.to].position) < 50);
    assert.match(r.url, /^https:\/\/router\.project-osrm\.org\/route\/v1\/driving\//);
    assert.ok(r.waypoints.every(p => p.distance < 50));
    assert.ok(r.roadNames.length > 0);
  }
});
