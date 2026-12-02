import { piuraArea } from './helpers/operation-inputs.mjs';
import { initializeResponderAccess } from '../apps/api/src/responder-access.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { cleanState } from '../apps/api/src/clean-start.mjs';
import { openStore } from '../apps/api/src/database.mjs';
import { registerIdentity } from '../apps/api/src/communities.mjs';

test('HTTP ONG: alta, roles delegados, aprobación concurrente, flujo completo y revocación antes de 304', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'alivia-ngo-http-')),
    { state, token } = cleanState('admin@example.test');
  writeFileSync(join(dir, 'state.json'), JSON.stringify(state));
  const probe = createServer();
  await new Promise((done, reject) => {
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', done);
  });
  const port = probe.address().port;
  await new Promise((done) => probe.close(done));
  const base = `http://127.0.0.1:${port}/api`,
    password = 'Credencial-sintetica-ONG-2026!';
  const server = spawn(process.execPath, ['apps/api/src/index.mjs'], {
    cwd: resolve('.'),
    env: { ...process.env, RETO21_MODE: 'operation', RETO21_DATA_DIR: dir, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((done, reject) => {
    const timer = setTimeout(() => reject(Error('El servidor no inició')), 15000);
    server.stdout.on('data', (b) => {
      if (String(b).includes('Prototipo local:')) {
        clearTimeout(timer);
        done();
      }
    });
    server.on('exit', () => {
      clearTimeout(timer);
      reject(Error('El servidor terminó'));
    });
  });
  t.after(async () => {
    if (server.exitCode !== null) return;
    const stopped = new Promise((done) => server.once('exit', done));
    server.kill('SIGTERM');
    await stopped;
  });
  async function call(path, payload, cookie, headers = {}) {
    const response = await fetch(base + path, {
      method: payload === undefined ? 'GET' : 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(cookie ? { Cookie: cookie } : {}),
        ...headers,
      },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    });
    return {
      status: response.status,
      body: response.status === 304 ? null : await response.json(),
      cookie: response.headers.get('set-cookie')?.split(';')[0],
      etag: response.headers.get('etag'),
    };
  }
  const action = (cookie, type, payload, key = randomUUID()) =>
    call('/action', { type, payload }, cookie, { 'X-Request-ID': key });
  const signup = (email, invitationToken) =>
    call('/register', {
      name: email.split('@')[0],
      email,
      password,
      ...(invitationToken ? { invitationToken } : {}),
    });
  const screen = (cookie, path, headers) =>
    call('/workspace?screen=' + encodeURIComponent(path), undefined, cookie, headers);
  const admin = await call('/setup', { token, name: 'Administración', password });
  assert.equal(admin.status, 201);
  const owner = await signup('owner@example.test');
  const admission = await action(owner.cookie, 'SUBMIT_NGO', {
    administrativeArea: piuraArea,
    name: 'ONG HTTP',
    zone: 'Localidad de prueba',
    contact: 'contacto@example.test',
  });
  assert.equal(admission.status, 200);
  assert.equal(
    (await action(owner.cookie, 'REVIEW_NGO', { id: admission.body.id, approve: true })).status,
    403,
  );
  assert.equal(
    (await action(admin.cookie, 'REVIEW_NGO', { id: admission.body.id, approve: true })).status,
    200,
  );
  const initialized = await screen(owner.cookie, '/ong/dashboard');
  assert.equal(initialized.status, 200);
  assert.deepEqual(initialized.body.warehouses, []);
  const warehouse = await action(owner.cookie, 'SAVE_WAREHOUSE', {
    name: 'Almacén HTTP',
    position: [-5.19, -80.63],
    reference: 'Referencia sintética',
    locationConfirmed: true,
  });
  assert.equal(warehouse.status, 200);
  const invite = await action(owner.cookie, 'INVITE_NGO_MEMBER', {
    email: 'inventory@example.test',
    permissions: ['inventory'],
  });
  assert.equal(
    (await call('/invitations/preview', { token: invite.body.invitationToken })).body.kind,
    'NGO_MEMBER',
  );
  const inventory = await signup('inventory@example.test', invite.body.invitationToken);
  assert.equal(inventory.status, 201);
  const stock = await action(inventory.cookie, 'ADD_STOCK', {
    productId: 'frazada',
    warehouseId: warehouse.body.id,
    quantity: 10,
  });
  assert.equal(stock.status, 200);
  const view = await screen(inventory.cookie, '/ong/equipo');
  assert.deepEqual(view.body.ngoTeam, []);
  assert.deepEqual(view.body.ngoInvitations, []);
  assert.ok(!JSON.stringify(view.body).includes('passwordHash'));
  const community = await signup('community@example.test');
  const communityAdmission = await action(community.cookie, 'SUBMIT_COMMUNITY', {
    administrativeArea: piuraArea,
    name: 'Comunidad HTTP',
    zone: 'Localidad',
    population: null,
    position: [-5.19, -80.63],
    reference: 'Destino sintético',
    locationConfirmed: true,
  });
  const registered = await action(admin.cookie, 'REVIEW_ADMISSION', {
    id: communityAdmission.body.id,
    approve: true,
  });
  assert.equal(registered.status, 200);
  const request = await action(community.cookie, 'CREATE_REQUEST', {
    emergencyId: null,
    population: 2,
    situation: 'Escenario sintético de permisos',
    justification: 'Prueba del flujo existente',
    destinationConfirmed: true,
    destinationVersion: 1,
    lines: [{ productId: 'frazada', quantity: 4 }],
  });
  assert.equal(request.status, 200);
  const need = (await screen(owner.cookie, '/ong/solicitudes')).body.requests.find(
    (row) => row.id === request.body.id,
  );
  assert.ok(need);
  const memberInvite = await action(owner.cookie, 'INVITE_NGO_MEMBER', {
    email: 'contributions@example.test',
    permissions: ['contributions'],
  });
  const contributions = await signup(
    'contributions@example.test',
    memberInvite.body.invitationToken,
  );
  const payload = {
    id: need.id,
    version: need.version,
    warehouseId: warehouse.body.id,
    lines: need.lines,
  };
  assert.equal((await action(inventory.cookie, 'COMMIT_SUPPORT', payload)).status, 403);
  const decisions = await Promise.all(
    [owner.cookie, contributions.cookie].map((cookie) => action(cookie, 'COMMIT_SUPPORT', payload)),
  );
  assert.deepEqual(decisions.map((r) => r.status).sort(), [200, 409]);
  const confirmed = decisions.find((r) => r.status === 200).body;
  assert.match(confirmed.message, /reservad/);
  const assignmentId = confirmed.id;
  assert.equal((await action(contributions.cookie, 'AUTHORIZE', { id: assignmentId })).status, 403);
  const store = openStore(dir, { allowCreate: false });
  let brigadeId;
  try {
    brigadeId = store.enroll((d) =>
      registerIdentity(d, { name: 'Brigada sintética', email: 'brigade@example.test', password }),
    ).user.id;
    store.update((d) => {
      d.brigades.push({ id: 'brigade-test', name: 'Brigada de prueba' });
      Object.assign(
        d.users.find((u) => u.id === brigadeId),
        { role: 'BRI', entityId: 'brigade-test' },
      );
      initializeResponderAccess(d);
      d.graph = {
        nodes: [
          { id: warehouse.body.id, position: [-5.19, -80.63] },
          { id: registered.body.id, position: [-5.19, -80.63] },
        ],
        edges: [{ id: 'test-road', from: warehouse.body.id, to: registered.body.id, distance: 1 }],
        endpoints: {},
        source: 'Red sintética de prueba',
      };
    });
  } finally {
    store.close();
  }
  assert.equal(
    (await action(owner.cookie, 'AUTHORIZE', { id: assignmentId, brigadeId: 'brigade-test' }))
      .status,
    403,
  );
  assert.equal(
    (
      await action(owner.cookie, 'PREPARE_DELIVERY', {
        id: assignmentId,
        confirmed: true,
        version: 0,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await action(owner.cookie, 'SAVE_WAREHOUSE', {
        id: warehouse.body.id,
        version: 1,
        name: 'Origen cambiado',
        position: [-5.18, -80.62],
        reference: 'Punto distinto sintético',
        locationConfirmed: true,
      })
    ).status,
    409,
  );
  const brigade = await call('/login', { email: 'brigade@example.test', password });
  assert.equal(brigade.status, 200);
  const dispatch = await action(brigade.cookie, 'CLAIM_DELIVERY', {
    id: assignmentId,
    version: 1,
    capacityConfirmed: true,
  });
  assert.equal(dispatch.status, 200);
  assert.equal(
    (
      await action(brigade.cookie, 'VERIFY_ROUTE', {
        id: dispatch.body.id,
        available: true,
        source: 'Comprobación sintética',
        location: 'Origen de prueba',
      })
    ).status,
    200,
  );
  assert.equal(
    (await action(brigade.cookie, 'WITHDRAW', { id: dispatch.body.id, complete: true })).status,
    200,
  );
  assert.equal((await action(brigade.cookie, 'ARRIVE', { id: dispatch.body.id })).status, 200);
  assert.equal(
    (
      await action(community.cookie, 'RECEIVE', {
        id: dispatch.body.id,
        lines: [{ productId: 'frazada', conforming: 4, damaged: 0, wrong: 0, missing: 0 }],
      })
    ).status,
    200,
  );
  const complete = await screen(community.cookie, '/comuna/solicitudes/' + request.body.id);
  assert.equal(complete.body.requests[0].state, 'ATENDIDA');
  const before = await screen(inventory.cookie, '/ong/dashboard');
  assert.equal(
    (await screen(inventory.cookie, '/ong/dashboard', { 'If-None-Match': before.etag })).status,
    304,
  );
  const membership = (await screen(owner.cookie, '/ong/equipo')).body.ngoTeam.find(
    (m) => m.userId === inventory.body.user.id,
  );
  assert.equal(
    (
      await action(owner.cookie, 'UPDATE_NGO_MEMBER', {
        id: membership.id,
        version: membership.version,
        active: false,
        permissions: [],
      })
    ).status,
    200,
  );
  assert.equal(
    (await screen(inventory.cookie, '/ong/dashboard', { 'If-None-Match': before.etag })).status,
    401,
  );
  assert.equal(
    (
      await action(inventory.cookie, 'ADD_STOCK', {
        productId: 'frazada',
        warehouseId: warehouse.body.id,
        quantity: 1,
      })
    ).status,
    401,
  );
});
