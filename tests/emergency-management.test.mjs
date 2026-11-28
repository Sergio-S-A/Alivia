import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { openStore } from '../server/database.mjs';
import { execute, view, validateState } from '../server/model.mjs';
import { checkEmergencyContext } from '../server/emergency-operations.mjs';
import { administerEmergency } from '../server/emergencies.mjs';
import { projectWorkspace, workspaceLocation } from '../server/workspace.mjs';
import { inspectDatabase, restoreDatabase } from '../server/recovery.mjs';
import { emergencyFixture, countryScope, departmentScope } from './helpers/emergency-fixture.mjs';

const withFixture = work => { const f = emergencyFixture(); try { return work(f); } finally { f.store.close(); } };
const current = (f, id) => f.store.read().emergencies.find(e => e.id === id);
const transition = (f, id, type, actor = f.admin) => f.run(actor, type, { id, version: current(f, id).version ?? 1, reason: 'Transición controlada del ensayo F1.' });

test('F1: solo superadmin inicia simulacros en una instancia separada; DC conserva consulta', () => withFixture(f => {
  for (const actor of [f.dc1, f.dc2, f.representative, f.ngo, f.brigade]) assert.throws(() => f.create({}, actor), e => e.status === 403);
  const before = f.store.read(), id = f.create(), after = f.store.read();
  assert.equal(current(f, id).simulation, true); assert.equal(current(f, id).coordinator, undefined);
  for (const key of ['users','communes','ngos','brigades','warehouses','lots','requests','coordinationAccesses']) assert.deepEqual(after[key], before[key]);
  assert.throws(() => f.run(f.admin, 'ADD_STOCK', { warehouseId: f.warehouseId, productId: 'frazada', quantity: 1 }), e => e.status === 403);
  assert.deepEqual(f.store.read(), after);
  const dc = view(after, after.users.find(u => u.id === f.dc1));
  assert.equal(dc.emergencies.find(e => e.id === id).canManageSimulation, false);
  assert.deepEqual(dc.coordinationAccesses, []);
  for (const type of ['CREATE_EMERGENCY','UPDATE_EMERGENCY','CLOSE_EMERGENCY_ASSIGNMENTS','FINALIZE_EMERGENCY','SET_COORDINATION_ACCESS','REASSIGN_EMERGENCY']) {
    assert.throws(() => f.run(f.dc1, type, { ...f.profile(), id, version: 1 }), e => e.status === 403);
  }
}));
test('F1: base habitual rechaza simulacros sin crear datos o modificar permisos', () => {
  const f = emergencyFixture({ trainingWorkspace: false });
  try { const before = f.store.read(); assert.throws(() => f.create(), e => e.status === 403); assert.deepEqual(f.store.read(), before); }
  finally { f.store.close(); }
});

test('F1: varios peligros comparten comunidad sin seleccionar globalmente ni duplicar operaciones', () => withFixture(f => {
  const before = f.store.read().activeEmergencyId;
  const a = f.create({ name: 'Sismo de ensayo' }), b = f.create({ name: 'Inundación de ensayo', hazardType: 'INUNDACION' });
  assert.notEqual(a, b); assert.equal(current(f, a).state, 'ACTIVA'); assert.equal(current(f, b).state, 'ACTIVA');
  assert.deepEqual(current(f, a).communityIds, current(f, b).communityIds);
  assert.equal(f.store.read().activeEmergencyId, before);
  assert.throws(() => f.request(undefined), e => e.status === 422 && Boolean(e.fields.emergencyId));
  const unrelated = f.request(null, 1); assert.equal(f.store.read().requests.find(r => r.id === unrelated).emergencyId, null);
}));

test('F1: entradas y ámbitos reales se validan sin inventar coordenadas, fechas ni áreas afectadas', () => withFixture(f => {
  for (const overrides of [
    { hazardType: '__proto__' }, { name: ' ' }, { source: { reference: ' ' } },
    { source: { reference: 'Prueba', observedAt: '2026-02-30T10:00:00Z' } },
    { location: { reference: 'Prueba', position: [91, -80] } },
    { communityIds: [f.communeId, f.communeId] }, { communityIds: ['inexistente'] },
    { scope: { ...departmentScope('20'), departmentCode: 'XX' } },
  ]) assert.throws(() => f.create(overrides), e => [403, 404, 409, 422].includes(e.status));
  assert.throws(() => f.create({ location: { reference: 'Ubicación por confirmar', position: null } }), e => e.status === 422);
  const id = f.createLegacy({ scope: departmentScope('20'), location: { reference: 'Ubicación por confirmar', position: null } });
  assert.equal(current(f, id).location.position, null); assert.equal(current(f, id).source.observedAt, null);
  assert.equal(current(f, id).scope.departmentName, 'PIURA'); assert.equal(current(f, id).informationStatus, 'REPORTADA');
  assert.throws(() => f.run(f.dc2, 'FINALIZE_EMERGENCY', null), e => e.status === 422);
}));

test('F1: la solicitud exige un evento compatible y conserva la opción sin vinculación', () => withFixture(f => {
  const outside = f.createLegacy({ scope: departmentScope('15'), location: { reference: 'Referencia sin punto', position: null }, communityIds: [] });
  assert.throws(() => f.request(outside), e => e.status === 422 && Boolean(e.fields.emergencyId));
  const id = f.request(null, 5), before = f.store.read().requests.find(r => r.id === id);
  f.create(); assert.deepEqual(f.store.read().requests.find(r => r.id === id), before);
}));

test('F1: territorio provincial y distrital respeta el catálogo y la jerarquía', () => withFixture(f => {
  const province = { ...departmentScope('20'), level: 'PROVINCE', provinceCode: '2001' };
  const district = { ...province, level: 'DISTRICT', districtCode: '200104' };
  const a = f.create({ scope: province }), b = f.create({ scope: district });
  assert.equal(current(f, a).scope.provinceName, 'PIURA'); assert.equal(current(f, b).scope.districtName, 'CASTILLA');
  assert.throws(() => f.create({ scope: { ...district, districtCode: '150101' } }), e => e.status === 422);
  assert.throws(() => f.create({ scope: { ...province, districtCode: '200104' } }), e => e.status === 422);
}));

test('F1: reservas compartidas entre eventos respetan la existencia física y el destino de cada solicitud', () => withFixture(f => {
  const a = f.create(), b = f.create({ hazardType: 'INCENDIO' });
  const ra = f.request(a, 80), rb = f.request(b, 80);
  f.accept(ra); f.accept(rb);
  const d = f.store.read(); assert.equal(d.lots.reduce((n, l) => n + l.reserved, 0), 100); assert.equal(d.lots.reduce((n, l) => n + l.physical, 0), 100);
  assert.equal(d.assignments.filter(x => x.requestId === ra)[0].lines[0].quantity, 80);
  assert.equal(d.assignments.filter(x => x.requestId === rb)[0].lines[0].quantity, 20);
  validateState(d);
}));

test('F1: proyecciones e indicadores siguen el evento de cada pantalla y las operaciones abiertas', () => withFixture(f => {
  const a = f.create(), b = f.create({ hazardType: 'MOVIMIENTO_MASA' });
  const ra = f.request(a, 20), rb = f.request(b, 30), none = f.request(null, 5);
  const data = f.store.read(), actor = data.users.find(u => u.id === f.dc1);
  const screen = path => projectWorkspace(data, actor, workspaceLocation(path, actor), 'test');
  const selected = screen(`/defensa-civil/informes?emergency=${b}`);
  assert.deepEqual(selected.requests.map(r => r.id), [rb]); assert.equal(selected.workspace.summary.requests, 1); assert.equal(selected.workspace.summary.totals[0].requested, 30);
  assert.equal(screen('/defensa-civil/dashboard').workspace.summary.requests, 3);
  assert.deepEqual(screen('/defensa-civil/informes?emergency=none').requests.map(r => r.id), [none]);
  const representative = data.users.find(u => u.id === f.representative);
  const form = projectWorkspace(data, representative, workspaceLocation('/comuna/solicitudes/nueva?emergency=none', representative), 'test');
  assert.equal(form.workspace.emergencyContext, 'none'); assert.equal(form.workspace.summary.requests, 1);
  assert.equal(screen(`/defensa-civil/mapa?emergency=${a}`).workspace.territories[0].totals[0].requested, 20);
  assert.equal(screen(`/defensa-civil/brechas?emergency=${a}`).workspace.territories[0].totals[0].requested, 20);
  assert.throws(() => screen('/defensa-civil/informes?emergency=inexistente'), e => e.status === 404);
  assert.equal(data.requests.find(r => r.id === ra).emergencyId, a);
}));

test('F1: contexto de envío y versiones antiguas impiden modificar otra selección o pisar correcciones', () => withFixture(f => {
  const a = f.create(), b = f.create({ hazardType: 'OTRO' }), request = f.request(a, 10);
  assert.throws(() => checkEmergencyContext(f.store.read(), 'AMEND_REQUEST', { id: request }, b), e => e.status === 409);
  assert.throws(() => checkEmergencyContext(f.store.read(), 'CREATE_REQUEST', { emergencyId: a }, b), e => e.status === 409);
  const original = current(f, a);
  f.run(f.admin, 'UPDATE_EMERGENCY', { ...f.profile({ name: 'Nombre corregido' }), id: a, version: original.version, reason: 'Corrección comprobable.' });
  assert.throws(() => f.run(f.admin, 'UPDATE_EMERGENCY', { ...f.profile(), id: a, version: original.version, reason: 'Formulario anterior' }), e => e.status === 409);
  const updated = current(f, a); assert.equal(updated.history.at(-1).previous.name, original.name); assert.equal(updated.source.observedAt, null);
  assert.equal(current(f, b).version, 1);
}));

test('F1: no se reduce un ámbito hasta excluir solicitudes ya vinculadas', () => withFixture(f => {
  const a = f.create(); f.request(a, 10);
  const other = f.person('representante_otro', 'COM', 'Otra persona');
  const c = f.store.read().communes[0];
  const administrativeArea = Object.fromEntries(['countryCode','departmentCode','provinceCode','districtCode','catalogVersion'].map(k => [k,c.administrativeArea[k]]));
  const admission = f.run(other, 'SUBMIT_COMMUNITY', { name: 'Otra comunidad', zone: '', population: null, administrativeArea, position: c.position, reference: 'Castilla', locationConfirmed: true });
  const otherId = f.run(f.admin,'REVIEW_ADMISSION',{id:admission.id,approve:true}).id;
  const before = f.store.read();
  assert.throws(() => f.run(f.admin, 'UPDATE_EMERGENCY', { ...f.profile({ communityIds: [otherId] }), id: a, version: 1, reason: 'Excluir la comunidad con solicitud' }), e => e.status === 409);
  assert.deepEqual(f.store.read(), before);
}));

test('F1: eventos anteriores conservan datos y no se convierten automáticamente en simulacros', () => withFixture(f => {
  f.store.update(d => administerEmergency(d, { action: 'activate', emergencyId: 'evento-anterior', name: 'Registro anterior de ensayo', eventId: 'alta-anterior', operator: 'Ensayo', reason: 'Registro previo de prueba.' }));
  const request = f.request('evento-anterior', 2), before = f.store.read();
  assert.throws(() => f.run(f.admin, 'REASSIGN_EMERGENCY', { id: 'evento-anterior', version: 1 }), e => e.status === 403);
  assert.throws(() => transition(f, 'evento-anterior', 'CLOSE_EMERGENCY_ASSIGNMENTS'), e => e.status === 403);
  assert.deepEqual(f.store.read(), before);
  assert.equal(before.requests.find(r => r.id === request).emergencyId, 'evento-anterior');
  assert.equal(current(f, 'evento-anterior').simulation, undefined);
}));

test('F1: autorizaciones antiguas no conceden operaciones ni bloquean la gestión de cuentas', () => withFixture(f => {
  const id = f.create();
  f.store.update(d => d.coordinationAccesses.push({ id: 'historial-coordinacion', userId: f.dc1, active: true, version: 1, scope: countryScope, history: [] }));
  const before = f.store.read();
  assert.throws(() => f.run(f.admin, 'SET_COORDINATION_ACCESS', { userId: f.dc2, version: 0, active: true, scope: countryScope, reason: 'No permitido' }), e => e.status === 403);
  assert.throws(() => transition(f, id, 'CLOSE_EMERGENCY_ASSIGNMENTS', f.dc1), e => e.status === 403);
  assert.deepEqual(f.store.read(), before);
  const person = before.users.find(u => u.id === f.dc1);
  f.run(f.admin, 'SET_ACCOUNT_STATE', { id: person.id, version: person.accountVersion, state: 'SUSPENDED', reason: 'Cuenta de ensayo suspendida.' });
  assert.equal(f.store.read().users.find(u => u.id === person.id).active, false);
  assert.equal(current(f, id).state, 'ACTIVA');
}));

test('F1: cerrar un evento permite conciliarlo mientras otros siguen operando y conserva el informe', () => withFixture(f => {
  const a = f.create(), b = f.create({ hazardType: 'INUNDACION' });
  const ra = f.request(a, 30), rb = f.request(b, 30), assignment = f.accept(ra);
  transition(f, a, 'CLOSE_EMERGENCY_ASSIGNMENTS');
  assert.throws(() => f.request(a), e => e.status === 409);
  assert.equal(current(f, b).state, 'ACTIVA'); f.request(b, 1);
  assert.throws(() => transition(f, a, 'FINALIZE_EMERGENCY'), e => e.status === 409);
  const dispatch = f.authorize(assignment); assert.throws(() => transition(f, a, 'FINALIZE_EMERGENCY'), e => e.status === 409);
  f.deliver(dispatch); transition(f, a, 'FINALIZE_EMERGENCY');
  const snapshot = f.store.read().reports.find(r => r.emergency.id === a);
  assert.equal(snapshot.emergency.state, 'FINALIZADA'); assert.equal(snapshot.emergency.version, current(f, a).version); assert.deepEqual(snapshot.requests.map(r => r.id), [ra]);
  assert.equal(snapshot.audit.find(r => r.type === 'CIERRE_FINAL_AUTORIZADO').userId, f.admin);
  f.accept(rb); assert.deepEqual(f.store.read().reports.find(r => r.id === snapshot.id), snapshot);
  assert.equal(current(f, b).state, 'ACTIVA');
  const data = f.store.read(), actor = data.users.find(u => u.id === f.dc1);
  assert.equal(projectWorkspace(data, actor, workspaceLocation('/defensa-civil/dashboard', actor), 'test').workspace.summary.requests, 3);
  assert.equal(projectWorkspace(data, actor, workspaceLocation('/defensa-civil/dashboard?emergency=active', actor), 'test').workspace.summary.requests, 2);
}));

test('F1: migración v6 conserva filas y credenciales, respalda y no concede coordinación retroactiva', async () => {
  const f = emergencyFixture({ authorized: false }), directory = f.directory;
  f.store.close();
  const raw = new DatabaseSync(join(directory, 'state.sqlite'));
  raw.exec('DROP TABLE coordinationAccesses; DELETE FROM settings WHERE key = \'emergencyAccessVersion\'; PRAGMA user_version = 6;');
  const tables = raw.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r => r.name);
  const original = Object.fromEntries(tables.map(t => [t, raw.prepare(`SELECT * FROM "${t}" ORDER BY rowid`).all()])); raw.close();
  const migrated = openStore(directory, { allowCreate: false });
  assert.equal(migrated.integrity().schemaVersion, 7); assert.deepEqual(migrated.read().coordinationAccesses, []); migrated.close();
  const db = new DatabaseSync(join(directory, 'state.sqlite'), { readOnly: true });
  for (const table of tables) assert.deepEqual(db.prepare(`SELECT * FROM "${table}" ${table === 'settings' ? "WHERE key != 'emergencyAccessVersion'" : ''} ORDER BY rowid`).all(), original[table]);
  db.close();
  const backup = join(directory, readdirSync(directory).find(name => name.startsWith('before-schema-7-'))); assert.equal(inspectDatabase(backup).schemaVersion, 6);
  const restored = await restoreDatabase(backup, join(directory, 'restored'));
  const reopened = openStore(join(directory, 'restored'), { allowCreate: false }); assert.equal(reopened.integrity().schemaVersion, 7); reopened.close();
  assert.equal(inspectDatabase(restored).schemaVersion, 7);
});
