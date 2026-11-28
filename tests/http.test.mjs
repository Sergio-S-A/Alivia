import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, copyFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import { createSeed } from '../server/seed.mjs';
import { execute, validateState } from '../server/model.mjs';
import { administerEmergency } from '../server/emergencies.mjs';
import { openStore } from '../server/database.mjs';

test('API local: sesiones, permisos, reintentos, concurrencia, exportables y recuperación', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'reto21-api-')), port = 4200 + Math.floor(Math.random() * 500), base = `http://127.0.0.1:${port}`;
  const initial = createSeed();
  const mainUser = initial.users.find(u => u.email === 'amanecer@demo.local');
  initial.lots.forEach(l => { l.physical = 0; l.reserved = 0; });
  for (const key of ['requests', 'proposals', 'assignments', 'dispatches', 'receipts', 'reports', 'audit', 'processedEvents']) initial[key] = [];
  initial.responses = {}; initial.commands = {}; initial.inventoryRevision = 0;
  initial.lots.find(l => l.ngoId === mainUser.entityId && l.productId === 'kit-alimentario').physical = 100;
  for (const communeId of ['catacaos', 'catacaos']) execute(initial, initial.users.find(u => u.entityId === communeId), 'CREATE_REQUEST', { population: 100, situation: 'Caso de concurrencia ficticio', justification: 'Validación', duplicateReason: 'Segundo caso independiente de concurrencia', lines: [{ productId: 'kit-alimentario', quantity: 80 }] });
  const candidates = initial.proposals.filter(p => p.state === 'PENDIENTE'); candidates.forEach(p => { p.lines[0].quantity = 80; });
  validateState(initial); writeFileSync(join(dir, 'state.json'), JSON.stringify(initial));
  let child, serverDir = dir;
  async function start() {
    child = spawn(process.execPath, ['server/index.mjs'], { cwd: resolve('.'), env: { ...process.env, PORT: String(port), RETO21_DATA_DIR: serverDir }, stdio: ['ignore', 'pipe', 'pipe'] });
    await new Promise((resolve, reject) => { const timeout = setTimeout(() => reject(new Error('No arrancó el servidor de prueba.')), 15000); child.stdout.on('data', chunk => { if (String(chunk).includes('Prototipo local:')) { clearTimeout(timeout); resolve(); } }); child.on('error', reject); child.on('exit', code => { if (code) reject(new Error(`Servidor terminó: ${code}`)); }); });
  }
  async function stop() { if (!child || child.exitCode !== null) return; const exited = new Promise(resolve => child.once('exit', resolve)); child.kill('SIGTERM'); await exited; }
  await start(); t.after(stop);
  async function login(email, password = 'Demo2026!') { const response = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) }); return { response, cookie: response.headers.get('set-cookie')?.split(';')[0] }; }
  async function state(cookie) { return (await fetch(`${base}/api/state`, { headers: { Cookie: cookie } })).json(); }
  async function action(cookie, type, payload, key = randomUUID()) { const response = await fetch(`${base}/api/action`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-Request-ID': key }, body: JSON.stringify({ type, payload }) }); return { status: response.status, body: await response.json() }; }
  await t.test('sin sesión, contraseña errónea y cuenta inactiva se rechazan', async () => {
    assert.equal((await fetch(`${base}/api/state`)).status, 401); assert.equal((await login('amanecer@demo.local', 'incorrecta')).response.status, 401);
    const store = openStore(dir);
    try { store.update(d => { d.users.find(u => u.email === 'manos@demo.local').active = false; }); }
    finally { store.close(); }
    assert.equal((await login('manos@demo.local')).response.status, 401);
  });
  const a = await login('amanecer@demo.local'), b = await login('puente@demo.local'), brigade = await login('brigada@demo.local'), commune = await login('catacaos@demo.local'), dc = await login('defensa@demo.local');
  await t.test('catálogo y capa histórica requieren credenciales; geografía pública no expone datos operativos de otros actores', async () => {
    for (const path of ['/api/geography/catalog', '/api/geography/flood-2017?bbox=-81,-6,-80,-5']) assert.equal((await fetch(base + path)).status, 401);
    for (const cookie of [a.cookie, brigade.cookie, commune.cookie, dc.cookie]) {
      const response = await fetch(base + '/api/geography/catalog', { headers: { Cookie: cookie } });
      assert.equal(response.status, 200);
      const data = await response.json(); assert.equal(data.localities.length, 36); assert.equal(data.flood.year, 2017);
      for (const key of ['users', 'requests', 'lots', 'stock', 'passwordHash']) assert.equal(data[key], undefined);
    }
    const invalid = await fetch(base + '/api/geography/flood-2017?bbox=0,0,0,0', { headers: { Cookie: dc.cookie } });
    assert.equal(invalid.status, 422);
    const response = await fetch(base + '/api/geography/flood-2017?bbox=-81.4,-6.4,-79.9,-4.4', { headers: { Cookie: dc.cookie } });
    const data = await response.json(); assert.equal(response.status, 200); assert.equal(data.metadata.visibleCount, 40457); assert.equal(data.metadata.needsZoom, true);
  });
  await t.test('ONG ajena y rol ajeno no aprueban; Defensa Civil no recibe inventario', async () => {
    assert.equal((await action(b.cookie, 'DECIDE_PROPOSAL', { id: candidates[0].id, lines: candidates[0].lines })).status, 404);
    assert.equal((await action(commune.cookie, 'DECIDE_PROPOSAL', { id: candidates[0].id, lines: candidates[0].lines })).status, 403);
    const result = await state(dc.cookie); assert.deepEqual(result.stock, []); assert.deepEqual(result.lots, []); assert.deepEqual(result.warehouses, []);
  });
  let assignment;
  await t.test('dos aprobaciones concurrentes de 80 sobre 100 no reservan 160', async () => {
    const results = await Promise.all(candidates.map(p => action(a.cookie, 'DECIDE_PROPOSAL', { id: p.id, lines: p.lines })));
    assert.equal(results.filter(r => r.status === 200).length, 1); assert.equal(results.filter(r => r.status === 409).length, 1);
    assignment = results.find(r => r.status === 200).body.id;
    const after = await state(a.cookie); assert.equal(after.stock.find(s => s.productId === 'kit-alimentario').reserved, 80);
  });
  let dispatchId, receiptKey, receiptInput;
  await t.test('preparación, aceptación, retiro y recepción son idempotentes', async () => {
    const key = randomUUID(), first = await action(a.cookie, 'PREPARE_DELIVERY', { id: assignment, confirmed: true, version: 0 }, key), second = await action(a.cookie, 'PREPARE_DELIVERY', { id: assignment, confirmed: true, version: 0 }, key);
    assert.deepEqual(first, second);
    const claimKey = randomUUID(), claimed = await action(brigade.cookie, 'CLAIM_DELIVERY', { id: assignment, version: 1, capacityConfirmed: true }, claimKey);
    assert.equal(claimed.status, 200); assert.deepEqual(await action(brigade.cookie, 'CLAIM_DELIVERY', { id: assignment, version: 1, capacityConfirmed: true }, claimKey), claimed); dispatchId = claimed.body.id;
    assert.equal((await fetch(`${base}/api/receipts/${dispatchId}/acta.pdf`, { headers: { Cookie: commune.cookie } })).status, 404);
    const withdrawalKey = randomUUID(); const withdrawal = await action(brigade.cookie, 'WITHDRAW', { id: dispatchId, complete: true }, withdrawalKey);
    assert.equal(withdrawal.status, 200); assert.deepEqual(await action(brigade.cookie, 'WITHDRAW', { id: dispatchId, complete: true }, withdrawalKey), withdrawal);
    assert.equal((await state(a.cookie)).stock.find(s => s.productId === 'kit-alimentario').physical, 20);
    assert.equal((await action(brigade.cookie, 'ARRIVE', { id: dispatchId })).status, 200);
    receiptKey = randomUUID(); receiptInput = { id: dispatchId, lines: [{ productId: 'kit-alimentario', conforming: 75, damaged: 3, missing: 2, wrong: 0, reason: 'Incidencia simulada' }] };
    const receipt = await action(commune.cookie, 'RECEIVE', receiptInput, receiptKey); assert.equal(receipt.status, 200); assert.deepEqual(await action(commune.cookie, 'RECEIVE', receiptInput, receiptKey), receipt);
    assert.equal((await state(commune.cookie)).receipts.length, 1);
  });
  await t.test('manifiesto XLSX conserva 80 enviados; acta PDF está disponible solo para su comuna', async () => {
    const response = await fetch(`${base}/api/receipts/${dispatchId}/manifest.xlsx`, { headers: { Cookie: commune.cookie } }); assert.equal(response.status, 200);
    const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(Buffer.from(await response.arrayBuffer())); assert.equal(workbook.getWorksheet('Manifiesto').getCell('C11').value, 80);
    const pdfResponse = await fetch(`${base}/api/receipts/${dispatchId}/acta.pdf`, { headers: { Cookie: commune.cookie } }); const pdf = Buffer.from(await pdfResponse.arrayBuffer()); assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
    assert.match(pdf.toString('latin1'), /\/Type \/Pages\s+\/Count 1\b/, 'el pie del acta breve debe permanecer en su única página');
    assert.equal((await fetch(`${base}/api/receipts/${dispatchId}/acta.pdf`, { headers: { Cookie: dc.cookie } })).status, 404);
    writeFileSync(join(dir, 'acta-verificada.pdf'), pdf);
  });
  await t.test('evento final se procesa una sola vez y el contenido permanece congelado', async () => {
    writeFileSync(join(dir, 'scenario-event.json'), JSON.stringify({ id: 'fin-api', type: 'EMERGENCIA_FINALIZADA', emergencyId: 'lluvias-2026' }));
    assert.equal((await state(dc.cookie)).reports.length, 0, 'GET no procesa el evento de archivo');
    const admin = openStore(dir);
    try {
      const event = { emergencyId: initial.activeEmergencyId, operator: 'operador-prueba', reason: 'Cierre de la prueba HTTP' };
      admin.update(d => administerEmergency(d, { ...event, action: 'close-assignments', eventId: 'cierre-http' }));
      assert.throws(() => admin.update(d => administerEmergency(d, { ...event, action: 'finalize', eventId: 'final-http' })), /Conciliación pendiente/);
      admin.update(d => execute(d, d.users.find(u => u.entityId === 'ong-amanecer'), 'RESOLVE_LOSS', { id: dispatchId, lines: [{ productId: 'kit-alimentario', quantity: 2 }], reason: 'Faltantes conciliados con brigada', location: 'Destino verificado de prueba' }));
      for (let i = 0; i < 2; i++) admin.update(d => administerEmergency(d, { ...event, action: 'finalize', eventId: 'final-http' }));
    } finally { admin.close(); }
    const before = await state(dc.cookie), after = await state(dc.cookie); assert.equal(after.reports.length, 1); assert.deepEqual(before.reports, after.reports);
    assert.ok(after.reports[0].audit.every(a => !a.type.includes('INVENTARIO')));
  });
  await t.test('reinicio y restauración de copia conservan registros y bitácora', async () => {
    const store = openStore(dir), persisted = store.read(); validateState(persisted);
    const backupPath = join(dir, 'backup-test.sqlite');
    try { await store.backup(backupPath); }
    finally { store.close(); }
    await stop();
    serverDir = mkdtempSync(join(tmpdir(), 'reto21-api-restored-'));
    copyFileSync(backupPath, join(serverDir, 'state.sqlite'));
    await start(); const session = await login('catacaos@demo.local'), restored = await state(session.cookie);
    const deliveredRequestId = restored.dispatches.find(x => x.id === dispatchId).requestId;
    assert.equal(restored.receipts.length, 1); assert.equal(restored.requests.find(r => r.id === deliveredRequestId).balance[0].received, 75);
    assert.ok(restored.requests.filter(r => r.id !== deliveredRequestId).every(r => r.balance[0].received === 0));
    const copy = openStore(serverDir);
    try { assert.deepEqual(copy.read(), persisted); }
    finally { copy.close(); }
    assert.equal((await action(session.cookie, 'RECEIVE', receiptInput, receiptKey)).status, 200);
    assert.equal((await state(session.cookie)).receipts.length, 1, 'el reintento tras restaurar no duplica la recepción');
  });
  console.log(`Artefactos de la prueba aislada: ${dir}`);
});
