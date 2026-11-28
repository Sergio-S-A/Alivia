import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { pointWithinGeometry } from '../shared/territory-point.mjs';
import { districtGeometry, resolveAdministrativeArea, administrativeMetadata } from '../server/administrative-territory.mjs';
import { emergencyFixture } from './helpers/emergency-fixture.mjs';
import { clientModuleUrl } from './helpers/client-module.mjs';
const { accountResponsibilities } = await import(clientModuleUrl(new URL('../src/account-responsibilities.ts', import.meta.url)));

test('relevo reúne todas las organizaciones de una persona y no las de otro usuario', () => {
  const data = { communes: [{ id: 'c1', name: 'Comunidad 1' }, { id: 'c2', name: 'Comunidad 2' }], ngos: [{ id: 'n', name: 'ONG 1' }], brigades: [{ id: 'b', name: 'Brigada 1' }],
    team: [{ communeId: 'c1', userId: 'u', active: true, role: 'REPRESENTATIVE' }, { communeId: 'c2', userId: 'u', active: true, role: 'REPRESENTATIVE' }, { communeId: 'other', userId: 'v', active: true, role: 'REPRESENTATIVE' }],
    ngoTeam: [{ ngoId: 'n', userId: 'u', active: true, role: 'RESPONSIBLE' }], brigadeTeam: [{ brigadeId: 'b', userId: 'u', active: true, role: 'RESPONSIBLE' }] };
  assert.deepEqual(accountResponsibilities(data, 'u').map(r => r.name), ['Comunidad 1', 'Comunidad 2', 'ONG 1', 'Brigada 1']);
  data.team[0].active = false;
  assert.deepEqual(accountResponsibilities(data, 'u').map(r => r.key), ['COM:c2', 'ONG:n', 'BRI:b']);
});

test('integrantes y vínculos históricos no se presentan como responsables pendientes de relevo', () => {
  const data = { communes: [], ngos: [], brigades: [], team: [{ userId: 'u', active: true, role: 'COLLABORATOR' }],
    ngoTeam: [{ userId: 'u', active: false, role: 'RESPONSIBLE' }], brigadeTeam: [{ userId: 'u', active: true, role: 'MEMBER' }] };
  assert.deepEqual(accountResponsibilities(data, 'u'), []);
});

const outer = [[-81, -6], [-80, -6], [-80, -5], [-81, -5], [-81, -6]];
test('comprobación territorial comparte orden latitud/longitud y reconoce interior, exterior y borde', () => {
  const geometry = { type: 'Polygon', coordinates: [outer] };
  assert.equal(pointWithinGeometry(geometry, [-5.5, -80.5]), true);
  assert.equal(pointWithinGeometry(geometry, [-5.5, -81.1]), false);
  assert.equal(pointWithinGeometry(geometry, [-5.5, -81]), true);
  assert.equal(pointWithinGeometry(geometry, [-6, -81]), true);
});

test('comprobación territorial respeta huecos e islas sin convertir geometría ausente en dentro', () => {
  const hole = [[-80.8, -5.8], [-80.2, -5.8], [-80.2, -5.2], [-80.8, -5.2], [-80.8, -5.8]];
  const island = [[-79, -4], [-78, -4], [-78, -3], [-79, -3], [-79, -4]];
  const geometry = { type: 'MultiPolygon', coordinates: [[outer, hole], [island]] };
  assert.equal(pointWithinGeometry(geometry, [-5.5, -80.5]), false);
  assert.equal(pointWithinGeometry(geometry, [-3.5, -78.5]), true);
  assert.equal(pointWithinGeometry(null, [-5.5, -80.5]), null);
  assert.equal(pointWithinGeometry({ type: 'Point', coordinates: [-80.5, -5.5] }, [-5.5, -80.5]), null);
});

test('punto censal de Castilla procede de la captura INEI y concuerda con el mismo límite usado por servidor y cliente', () => {
  const census = JSON.parse(gunzipSync(readFileSync(new URL('../docs/geography/territory/inei-2017/page-00000.json.gz', import.meta.url))));
  const place = census.features.find(f => f.attributes.codccpp === '2001040001');
  assert.equal(place.attributes.arnombre, 'CASTILLA');
  const point = [place.geometry.y, place.geometry.x];
  const area = { countryCode: 'PE', departmentCode: '20', provinceCode: '2001', districtCode: '200104', catalogVersion: administrativeMetadata.version };
  for (const position of [point, [-5.19, -80.63]]) {
    assert.equal(pointWithinGeometry(districtGeometry('200104').features[0].geometry, position), resolveAdministrativeArea(area, position).pointWithinReference);
  }
  assert.equal(resolveAdministrativeArea(area, point).pointWithinReference, true);
  const f = emergencyFixture();
  try { assert.deepEqual(f.store.read().communes[0].position, point); assert.equal(f.store.read().communes[0].administrativeArea.pointWithinReference, true); }
  finally { f.store.close(); }
});
