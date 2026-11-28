import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { territory, floodMetadata, floodInBounds, parseMapBounds } from '../server/territory.mjs';
import { createSeed } from '../server/seed.mjs';

const captureFolder = new URL('../docs/geography/territory/', import.meta.url);
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const compressed = path => JSON.parse(gunzipSync(readFileSync(path)).toString('utf8'));
const normalize = value => value.normalize('NFD').replace(/\p{M}/gu, '').trim().toUpperCase();

test('catálogo distingue localidad censal, referencia CSV e identidad pendiente, sin crear actores operativos', () => {
  const census = readdirSync(new URL('inei-2017/', captureFolder)).filter(p => p.startsWith('page-')).flatMap(p => compressed(new URL(`inei-2017/${p}`, captureFolder)).features);
  const reviews = read(new URL('google-maps-review.json', captureFolder));
  assert.equal(territory.localities.length, 36);
  assert.equal(new Set(territory.localities.map(l => l.id)).size, 36);
  assert.equal(reviews.places.length, 36);
  assert.equal(territory.quality.officialMatches, 20);
  assert.equal(territory.quality.unmappedLocalities, 10);
  for (const locality of territory.localities) {
    assert.equal(locality.operational, false); assert.equal(locality.boundary, null);
    if (locality.ineiCode) {
      const feature = census.find(f => f.attributes.codccpp === locality.ineiCode);
      assert.ok(feature);
      for (const [field, attribute] of [['name', 'arnombre'], ['district', 'nomb_dist'], ['province', 'nomb_pro']]) assert.equal(normalize(locality[field]), normalize(feature.attributes[attribute]));
      assert.deepEqual(locality.position, [feature.geometry.y, feature.geometry.x]);
      assert.equal(locality.status, 'VERIFICADA_INEI_2017');
    } else if (locality.position) assert.deepEqual(locality.position, locality.csvReference.position);
    else assert.equal(locality.googleReview.ambiguousIdentity, true);
  }
  const d = createSeed();
  assert.equal(d.communes.length, 7);
  assert.ok(territory.localities.every(l => !d.users.some(u => u.entityId === l.id)));
  assert.equal(territory.facilities.length, 8);
  assert.equal(territory.logistics.length, 20);
  assert.ok(territory.facilities.every(f => !f.operational));
  assert.ok(territory.logistics.every(c => c.position === null && !c.operational && !d.warehouses.some(w => w.id === c.id)));
});

test('captura histórica conserva los 40457 polígonos y todos los vértices originales, incluidos huecos', () => {
  const ids = read(new URL('indeci-2017/ids.json', captureFolder)).objectIds;
  const actual = new Set();
  const folder = new URL('../server/data/flood-2017/', import.meta.url);
  const index = read(new URL('index.json', folder));
  const indexById = new Map(index.map(item => [item.id, item]));
  for (const filename of readdirSync(folder).filter(p => p.startsWith('page-'))) {
    const original = compressed(new URL(`indeci-2017/${filename}`, captureFolder)).features;
    const prepared = compressed(new URL(filename, folder));
    const originalById = new Map(original.map(f => [f.properties.OBJECTID, f]));
    for (const feature of prepared) {
      const id = feature.properties.OBJECTID;
      assert.ok(!actual.has(id)); actual.add(id);
      const source = originalById.get(id); assert.ok(source);
      assert.deepEqual(feature.geometry, source.geometry);
      assert.equal(feature.properties.ID, source.properties.ID);
      assert.ok(feature.properties.areaApproxM2 >= 0);
      assert.ok(feature.properties.perimeterApproxM > 0);
      assert.deepEqual(feature.bbox, indexById.get(id).bbox);
    }
  }
  assert.equal(actual.size, 40457);
  assert.deepEqual([...actual].sort((a, b) => a-b), ids.sort((a, b) => a-b));
  assert.equal(floodMetadata.featureCount, actual.size);
  assert.equal(floodMetadata.year, 2017);
  assert.equal(floodMetadata.overview.projection, 'EPSG:3857');
  assert.ok(existsSync(new URL(`../public${floodMetadata.overview.url}`, import.meta.url)));
});

test('consultas por extensión no recortan polígonos, no ocultan truncamiento ni acreditan seguridad fuera de cobertura', () => {
  const regional = floodInBounds(floodMetadata.extent);
  assert.equal(regional.metadata.needsZoom, true);
  assert.equal(regional.metadata.visibleCount, 40457);
  assert.deepEqual(regional.features, []);
  assert.ok(regional.metadata.overview);
  const local = floodInBounds([-80.69, -5.28, -80.65, -5.25]);
  assert.equal(local.metadata.needsZoom, false);
  assert.equal(local.features.length, local.metadata.visibleCount);
  const complete = compressed(new URL('../server/data/flood-2017/page-40000.json.gz', import.meta.url)).find(f => f.properties.OBJECTID === 40457);
  assert.deepEqual(local.features.find(f => f.properties.OBJECTID === 40457).geometry, complete.geometry);
  const outside = floodInBounds([-79.62, -5.49, -79.58, -5.45]);
  assert.equal(outside.features.length, 0);
  assert.match(outside.metadata.limitation, /no acredita ausencia de inundación/);
});

test('extensiones mal formadas y fuera de rango se rechazan', () => {
  for (const value of [null, '', ',,,', 'a,b,c,d', '0,0,1', '1,0,0,1', '-181,-5,-80,0', '-80,-91,-79,-5', '0,0,Infinity,1']) assert.throws(() => parseMapBounds(value));
  assert.deepEqual(parseMapBounds('-80.7,-5.3,-80.6,-5.2'), [-80.7,-5.3,-80.6,-5.2]);
});

test('área calculada usa unidad métrica aproximada y descuenta huecos sin interpretar AREA_KM2', () => {
  const result = execFileSync('python3', ['-c', `
import importlib.util,math
s=importlib.util.spec_from_file_location('territory','scripts/prepare-territory.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
outer=[[-80,-5],[-79.99,-5],[-79.99,-4.99],[-80,-4.99],[-80,-5]]
hole=[[-79.998,-4.998],[-79.992,-4.998],[-79.992,-4.992],[-79.998,-4.992],[-79.998,-4.998]]
_,area,perimeter=m.metrics({'type':'Polygon','coordinates':[outer,hole]})
expected=m.RADIUS**2*(math.radians(.01)*(math.sin(math.radians(-4.99))-math.sin(math.radians(-5)))-math.radians(.006)*(math.sin(math.radians(-4.992))-math.sin(math.radians(-4.998))))
assert abs(area-expected)/expected<1e-7
assert perimeter>4400
print('METRICS_OK')
`], { encoding: 'utf8' });
  assert.match(result, /METRICS_OK/);
  assert.match(floodMetadata.sourceAreaWarning, /no se usa/);
});
