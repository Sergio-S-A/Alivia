import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { emergencyFixture, fixturePassword, countryScope } from './helpers/emergency-fixture.mjs';

async function unusedPort() {
  const server = createServer(); await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const port = server.address().port; await new Promise(resolve => server.close(resolve)); return port;
}

test('F1 HTTP: simulacro aislado, consulta DC, eventos simultáneos, contexto, conciliación y revocación', async t => {
  const f = emergencyFixture(), port = await unusedPort(), base = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ['server/index.mjs'], { cwd: resolve('.'), env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), RETO21_DATA_DIR: f.directory, RETO21_MODE: 'operation', PUBLIC_ORIGIN: base }, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => { server.kill('SIGTERM'); f.store.close(); });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Servidor F1 no disponible.')), 10000);
    server.stdout.on('data', value => { if (String(value).includes('Prototipo local:')) { clearTimeout(timer); resolve(); } });
    server.once('error', reject); server.once('exit', code => { if (code) { clearTimeout(timer); reject(new Error(`Servidor F1 terminó: ${code}`)); } });
  });
  const login = async (username, accessType) => {
    const response = await fetch(`${base}/api/login`, { method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json' }, body: JSON.stringify({ username, accessType, password: fixturePassword }) });
    assert.equal(response.status, 200); const { user } = await response.json();
    return { Cookie: response.headers.get('set-cookie').split(';')[0], Origin: base, 'X-Workspace': `${user.role}:${user.entityId}` };
  };
  const act = async (headers, type, payload, { key = randomUUID(), context, status = 200 } = {}) => {
    const response = await fetch(`${base}/api/action`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', 'X-Request-ID': key, ...(context ? { 'X-Emergency': context } : {}) }, body: JSON.stringify({ type, payload }) });
    const body = await response.json(); assert.equal(response.status, status, `${type}: ${body.message ?? body.error ?? ''}`); return body;
  };
  const workspace = async (headers, screen) => { const response = await fetch(`${base}/api/workspace?screen=${encodeURIComponent(screen)}`, { headers }); assert.equal(response.status, 200); return response.json(); };
  const admin = await login('admin_f1', 'ADMIN'), dc1 = await login('coord_f1', 'DC'), originalDc2 = await login('relevo_f1', 'DC'), community = await login('comunidad_f1', 'COM'), ngo = await login('ong_f1', 'ONG'), brigade = await login('brigada_f1', 'BRI');
  let a, b, requestA, dc2, finalResult, finalPayload, finalKey;
  const requestBody = (emergencyId, quantity) => ({ emergencyId, population: 10, situation: 'Validación sintética HTTP F1.', justification: 'Ensayo controlado.', duplicateReason: 'Caso independiente del ensayo.', destinationConfirmed: true, destinationVersion: 1, lines: [{ productId: 'frazada', quantity }] });

  assert.equal((await (await fetch(`${base}/api/public-status`)).json()).trainingWorkspace, true);
  await t.test('roles y doble envío de creación conservan una única emergencia', async () => {
    await act(community, 'CREATE_EMERGENCY', f.profile(), { status: 403 }); await act(originalDc2, 'CREATE_EMERGENCY', f.profile(), { status: 403 });
    const key = randomUUID(), payload = f.profile({ name: 'Sismo sintético por HTTP' });
    a = (await act(admin, 'CREATE_EMERGENCY', payload, { key })).id;
    assert.equal((await act(admin, 'CREATE_EMERGENCY', payload, { key })).id, a);
    b = (await act(admin, 'CREATE_EMERGENCY', f.profile({ name: 'Incendio sintético por HTTP', hazardType: 'INCENDIO' }))).id;
    assert.equal(f.store.read().emergencies.length, 2);
    const data = await workspace(admin, '/admin/emergencias'); assert.equal(data.emergencies.length, 2); assert.equal(data.emergencies[0].canCoordinate, false);
    assert.equal(data.lots.length, 0); assert.equal(data.requests.length, 0);
  });

  await t.test('la API rechaza contexto cruzado y filtra consultas sin mutarlas', async () => {
    await act(community, 'CREATE_REQUEST', requestBody(a, 10), { context: b, status: 409 });
    requestA = (await act(community, 'CREATE_REQUEST', requestBody(a, 10), { context: a })).id;
    const none = (await act(community, 'CREATE_REQUEST', requestBody(null, 3), { context: 'none' })).id;
    const before = f.store.read();
    const data = await workspace(dc1, `/defensa-civil/informes?emergency=${a}`); assert.deepEqual(data.requests.map(r => r.id), [requestA]); assert.equal(data.workspace.summary.totals[0].requested, 10);
    const unlinked = await workspace(community, '/comuna/solicitudes?emergency=none'); assert.deepEqual(unlinked.requests.map(r => r.id), [none]);
    const forbidden = await fetch(`${base}/api/workspace?screen=${encodeURIComponent(`/comuna/solicitudes/${requestA}?emergency=${b}`)}`, { headers: community }); assert.equal(forbidden.status, 409);
    assert.deepEqual(f.store.read(), before);
  });

  await t.test('DC no escribe y el superadmin conserva control de versiones del ejercicio', async () => {
    await act(dc1, 'UPDATE_EMERGENCY', { ...f.profile(), id: a, version: 1, reason: 'No autorizado' }, { status: 403 });
    await act(admin, 'SET_COORDINATION_ACCESS', { userId: f.dc2, version: 0, active: true, scope: countryScope, reason: 'No permitido' }, { status: 403 });
    await act(admin, 'UPDATE_EMERGENCY', { ...f.profile({ name: 'Escenario corregido' }), id: a, version: 1, reason: 'Corrección del ejercicio.' });
    await act(admin, 'UPDATE_EMERGENCY', { ...f.profile(), id: a, version: 1, reason: 'Versión anterior' }, { status: 409 });
    assert.ok((await workspace(dc1, '/defensa-civil/emergencias')).emergencies.every(e => !e.canManageSimulation));
  });

  await t.test('reservas y custodia impiden finalizar sin impedir la conciliación por roles', async () => {
    const data = await workspace(ngo, '/ong/propuestas'); const proposal = data.proposals.find(p => p.requestId === requestA);
    const assignment = (await act(ngo, 'DECIDE_PROPOSAL', { id: proposal.id, lines: proposal.lines }, { context: a })).id;
    await act(admin, 'CLOSE_EMERGENCY_ASSIGNMENTS', { id: a, version: 2, reason: 'Cierre de nuevas asignaciones de ensayo.' }, { context: a });
    await act(admin, 'FINALIZE_EMERGENCY', { id: a, version: 3, reason: 'Aún existen reservas.' }, { context: a, status: 409 });
    await act(ngo, 'PREPARE_DELIVERY', { id: assignment, confirmed: true, version: 0 }, { context: a });
    const dispatch = (await act(brigade, 'CLAIM_DELIVERY', { id: assignment, version: 1, capacityConfirmed: true }, { context: a })).id;
    await act(brigade, 'VERIFY_ROUTE', { id: dispatch, available: true, source: 'Comprobación sintética del ensayo HTTP', location: 'Origen de ensayo' }, { context: a });
    await act(brigade, 'WITHDRAW', { id: dispatch, complete: true }, { context: a });
    await act(admin, 'FINALIZE_EMERGENCY', { id: a, version: 3, reason: 'Aún existe custodia.' }, { context: a, status: 409 });
    await act(brigade, 'ARRIVE', { id: dispatch, location: 'Destino de ensayo' }, { context: a });
    await act(community, 'RECEIVE', { id: dispatch, final: true, observation: '', lines: [{ productId: 'frazada', conforming: 10, damaged: 0, missing: 0, wrong: 0, reason: '' }] }, { context: a });
    finalKey = randomUUID(); finalPayload = { id: a, version: 3, reason: 'Cierre completo del ensayo HTTP.' };
    finalResult = await act(admin, 'FINALIZE_EMERGENCY', finalPayload, { key: finalKey, context: a });
    assert.deepEqual(await act(admin, 'FINALIZE_EMERGENCY', finalPayload, { key: finalKey, context: a }), finalResult);
    assert.equal(f.store.read().reports.filter(r => r.emergency.id === a).length, 1);
  });

  await t.test('otro evento sigue activo y el informe cerrado no cambia', async () => {
    const report = f.store.read().reports.find(r => r.emergency.id === a);
    assert.equal(report.emergency.state, 'FINALIZADA'); assert.deepEqual(report.requests.map(r => r.id), [requestA]);
    await act(community, 'CREATE_REQUEST', requestBody(a, 1), { context: a, status: 409 });
    await act(community, 'CREATE_REQUEST', requestBody(b, 7), { context: b });
    assert.equal(f.store.read().emergencies.find(e => e.id === b).state, 'ACTIVA');
    assert.deepEqual(f.store.read().reports.find(r => r.id === report.id), report);
    const pdf = await fetch(`${base}/api/defensa/reports/final/${report.id}.pdf`, { headers: dc1 }); assert.equal(pdf.status, 200); assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 4).toString(), '%PDF');
    const dashboard = await workspace(dc1, '/defensa-civil/dashboard'); assert.equal(dashboard.workspace.summary.requests, 3);
    const active = await workspace(dc1, '/defensa-civil/dashboard?emergency=active');
    assert.equal(active.workspace.summary.requests, 1); assert.ok(active.requests.every(r => r.emergencyId === b));
    const legacy = await workspace(dc1, '/defensa-civil/dashboard?emergency=open');
    assert.equal(legacy.workspace.emergencyContext, 'all'); assert.equal(legacy.workspace.summary.requests, 3);
    const rejectedDetail = await fetch(`${base}/api/workspace?screen=${encodeURIComponent(`/comuna/solicitudes/${requestA}?emergency=active`)}`, { headers: community });
    assert.equal(rejectedDetail.status, 409);
    const exported = await fetch(`${base}/api/defensa/routes.xlsx?context=active`, { headers: dc1 });
    assert.equal(exported.status, 404); assert.match((await exported.json()).error, /No hay rutas/);
  });

  await t.test('retirar acceso DC revoca sesión antes de 304 sin exigir relevo de coordinación', async () => {
    const previous = await fetch(`${base}/api/workspace?screen=${encodeURIComponent('/defensa-civil/emergencias')}`, { headers: originalDc2 });
    assert.equal(previous.status, 200);
    const access = f.store.read().supervisionAccesses.find(a => a.userId === f.dc2);
    await act(admin, 'REVOKE_SUPERVISION_ACCESS', { id: access.id, version: access.version, reason: 'Fin del acceso de prueba.' });
    const stale = await fetch(`${base}/api/workspace?screen=${encodeURIComponent('/defensa-civil/emergencias')}`, { headers: { ...originalDc2, 'If-None-Match': previous.headers.get('etag') } });
    assert.equal(stale.status, 401);
  });

  await t.test('aportes concurrentes de eventos distintos no exceden el inventario compartido', async () => {
    const c = (await act(admin, 'CREATE_EMERGENCY', f.profile({ name: 'Sismo concurrente sintético' }))).id;
    const d = (await act(admin, 'CREATE_EMERGENCY', f.profile({ name: 'Incendio concurrente sintético', hazardType: 'INCENDIO' }))).id;
    const requestC = (await act(community, 'CREATE_REQUEST', requestBody(c, 60), { context: c })).id;
    const requestD = (await act(community, 'CREATE_REQUEST', requestBody(d, 60), { context: d })).id;
    const data = await workspace(ngo, '/ong/propuestas');
    const proposals = [requestC, requestD].map(id => data.proposals.find(p => p.requestId === id && p.state === 'PENDIENTE'));
    assert.ok(proposals.every(Boolean));
    const offered = proposals.reduce((n, p) => n + p.lines.reduce((n, l) => n + l.quantity, 0), 0);
    assert.ok(offered > 0 && offered <= 90 && offered < 120, 'el matching existente reparte disponibilidad sin prometer las 120 unidades');
    const responses = await Promise.all(proposals.map((p, i) => fetch(`${base}/api/action`, { method: 'POST', headers: { ...ngo, 'Content-Type': 'application/json', 'X-Request-ID': randomUUID(), 'X-Emergency': [c, d][i] }, body: JSON.stringify({ type: 'DECIDE_PROPOSAL', payload: { id: p.id, lines: p.lines } }) })));
    assert.deepEqual(responses.map(r => r.status).sort(), [200, 200]);
    await Promise.all(responses.map(r => r.arrayBuffer()));
    const state = f.store.read(), physical = state.lots.reduce((n, l) => n + l.physical, 0), reserved = state.lots.reduce((n, l) => n + l.reserved, 0);
    assert.equal(physical, 90); assert.equal(reserved, offered); assert.ok(reserved <= physical);
    assert.equal(state.assignments.filter(a => [requestC, requestD].includes(a.requestId)).length, 2);
    assert.equal(state.requests.find(r => r.id === requestC).emergencyId, c); assert.equal(state.requests.find(r => r.id === requestD).emergencyId, d);

    const assignment = state.assignments.find(a => a.requestId === requestC);
    const dispatchId = f.authorize(assignment.id);
    await act(brigade, 'VERIFY_ROUTE', { id: dispatchId, available: true, source: 'Verificación sintética', location: 'Acopio de prueba' }, { context: c });
    const send = async (headers, type, payload, key) => {
      const response = await fetch(`${base}/api/action`, {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', 'X-Emergency': c, 'X-Request-ID': key },
        body: JSON.stringify({ type, payload }),
      });
      await response.arrayBuffer();
      return response.status;
    };
    const withdrawal = { id: dispatchId, complete: true };
    const keys = [randomUUID(), randomUUID()];
    const withdrawals = await Promise.all(keys.map(key => send(brigade, 'WITHDRAW', withdrawal, key)));
    assert.deepEqual([...withdrawals].sort(), [200, 409]);
    assert.equal(await send(brigade, 'WITHDRAW', withdrawal, keys[withdrawals.indexOf(200)]), 200);
    await act(brigade, 'ARRIVE', { id: dispatchId, location: 'Destino de prueba' }, { context: c });

    const dispatched = f.store.read().dispatches.find(row => row.id === dispatchId);
    const receipt = { id: dispatchId, final: true, version: 0, lines: dispatched.lines.map(line => ({
      productId: line.productId, conforming: line.quantity, damaged: 0, missing: 0, wrong: 0, reason: '',
    })) };
    const receiptKey = randomUUID();
    assert.deepEqual(await Promise.all([receiptKey, receiptKey].map(key => send(community, 'RECEIVE', receipt, key))), [200, 200]);
    assert.equal(await send(community, 'RECEIVE', receipt, randomUUID()), 409);
    const committed = f.store.read();
    assert.equal(committed.receipts.filter(r => r.dispatchId === dispatchId).length, 1);
    assert.equal(committed.audit.filter(row => row.objectId === dispatchId && row.type === 'RETIRO_COMPLETO_CONFIRMADO').length, 1);
    assert.equal(committed.lots.reduce((n, l) => n + l.physical, 0), physical - dispatched.lines.reduce((n, l) => n + l.quantity, 0));
    assert.equal(f.store.integrity().ok, true);
  });

  await t.test('dos ONG no pueden reservar a la vez el mismo saldo de una solicitud', async () => {
    const second = f.person('ong_fase2_extra', 'ONG', 'Segunda ONG de prueba');
    const admission = f.run(second, 'SUBMIT_NGO', { name: 'Segunda ONG de prueba', zone: 'Piura', contact: '999000003' });
    f.run(f.admin, 'REVIEW_NGO', { id: admission.id, approve: true });
    const warehouse = f.run(second, 'SAVE_WAREHOUSE', {
      name: 'Segundo almacén de prueba', position: [-5.19, -80.63], reference: 'Origen sintético', locationConfirmed: true,
    }).id;
    for (const [owner, warehouseId] of [[f.ngo, f.warehouseId], [second, warehouse]])
      f.run(owner, 'ADD_STOCK', { warehouseId, productId: 'frazada', quantity: 8 });

    const secondNgo = await login('ong_fase2_extra', 'ONG');
    const requestId = (await act(community, 'CREATE_REQUEST', requestBody(null, 8), { context: 'none' })).id;
    const before = f.store.read();
    const request = before.requests.find(row => row.id === requestId);
    const approvals = await Promise.all([[ngo, f.warehouseId], [secondNgo, warehouse]].map(async ([headers, warehouseId]) => {
      const response = await fetch(`${base}/api/action`, {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', 'X-Request-ID': randomUUID(), 'X-Emergency': 'none' },
        body: JSON.stringify({ type: 'COMMIT_SUPPORT', payload: { id: requestId, version: request.version, warehouseId, lines: [{ productId: 'frazada', quantity: 8 }] } }),
      });
      await response.arrayBuffer();
      return response.status;
    }));
    assert.deepEqual(approvals.sort(), [200, 409]);
    const after = f.store.read();
    const assignments = after.assignments.filter(row => row.requestId === requestId);
    assert.equal(assignments.length, 1);
    assert.equal(assignments[0].lines[0].quantity, 8);
    const reserved = state => state.lots.reduce((sum, lot) => sum + lot.reserved, 0);
    assert.equal(reserved(after) - reserved(before), 8);
    assert.equal(f.store.integrity().ok, true);
  });
});
