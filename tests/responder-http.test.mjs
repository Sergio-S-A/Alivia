import { piuraArea } from './helpers/operation-inputs.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { cleanUsernameState } from '../apps/api/src/clean-start.mjs';
import { administrativeMetadata } from '../apps/api/src/administrative-territory.mjs';

test('HTTP: inicio limpio, equipo de brigada, custodia y revocación con los usuarios actuales', async (t) => {
  const socket = createServer();
  await new Promise((done, reject) => {
    socket.once('error', reject);
    socket.listen(0, '127.0.0.1', done);
  });
  const port = socket.address().port;
  await new Promise((done) => socket.close(done));
  const dir = mkdtempSync(join(tmpdir(), 'alivia-responders-http-')),
    { state, token } = cleanUsernameState('admin_test');
  writeFileSync(join(dir, 'state.json'), JSON.stringify(state));
  const base = `http://127.0.0.1:${port}/api`,
    password = 'Cuenta-sintetica-HTTP-2026!';
  const server = spawn(process.execPath, ['apps/api/src/index.mjs'], {
    cwd: resolve('.'),
    env: {
      ...process.env,
      RETO21_MODE: 'operation',
      RETO21_DATA_DIR: dir,
      HOST: '127.0.0.1',
      PORT: String(port),
      PUBLIC_ORIGIN: `http://127.0.0.1:${port}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(async () => {
    if (server.exitCode !== null) return;
    const stopped = new Promise((done) => server.once('exit', done));
    server.kill('SIGTERM');
    await stopped;
  });
  await new Promise((done, reject) => {
    let errors = '';
    const timer = setTimeout(() => reject(Error('Servidor de prueba no disponible')), 15000);
    server.stderr.on('data', (b) => {
      errors += b;
    });
    server.stdout.on('data', (b) => {
      if (String(b).includes('Prototipo local:')) {
        clearTimeout(timer);
        done();
      }
    });
    server.once('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    server.once('exit', (code) => {
      clearTimeout(timer);
      reject(Error(`Servidor terminó (${code}): ${errors}`));
    });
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
  const action = (cookie, type, payload, headers = {}) =>
    call('/action', { type, payload }, cookie, { 'X-Request-ID': randomUUID(), ...headers });
  const register = (username, accessType, invitationToken) =>
    call('/register', {
      username,
      accessType,
      name: 'Persona sintética',
      password,
      ...(invitationToken ? { invitationToken } : {}),
    });
  const login = (username, accessType) => call('/login', { username, accessType, password });
  const screen = (cookie, path, headers) =>
    call('/workspace?screen=' + encodeURIComponent(path), undefined, cookie, headers);
  const ok = (response, expected = 200) => {
    assert.equal(response.status, expected, JSON.stringify(response.body));
    return response.body;
  };
  const admin = await call('/setup', { token, name: 'Administración sintética', password });
  ok(admin, 201);
  const community = await register('comunidad', 'COM'),
    ngo = await register('ong', 'ONG'),
    brigade = await register('brigada', 'BRI');
  [community, ngo, brigade].forEach((r) => ok(r, 201));
  assert.equal((await register('sin_invitacion', 'DC')).status, 403);
  const territory = {
    countryCode: 'PE',
    departmentCode: '20',
    provinceCode: '2001',
    districtCode: '200104',
    catalogVersion: administrativeMetadata.version,
  };
  const lima = { ...piuraArea, departmentCode: '15', provinceCode: '1501', districtCode: '150101' };
  const contact = { name: 'Organización fuera de cobertura', contact: '999888777' };
  assert.equal(
    (await action(ngo.cookie, 'SUBMIT_NGO', { ...contact, administrativeArea: lima })).status,
    422,
  );
  assert.equal((await action(brigade.cookie, 'SUBMIT_BRIGADE', { ...contact })).status, 422);
  assert.equal(
    (await action(brigade.cookie, 'SUBMIT_BRIGADE', { ...contact, administrativeArea: lima }))
      .status,
    422,
  );
  const misplaced = await action(community.cookie, 'SUBMIT_COMMUNITY', {
    name: 'Comunidad fuera de cobertura',
    population: null,
    administrativeArea: piuraArea,
    position: [-12.05, -77.04],
    reference: 'Punto de prueba',
    locationConfirmed: true,
  });
  assert.equal(misplaced.status, 422);
  assert.ok(misplaced.body.fields.position);
  const sechura = { ...piuraArea, provinceCode: '2008', districtCode: '200801' };
  const c = ok(
    await action(community.cookie, 'SUBMIT_COMMUNITY', {
      name: 'Comunidad sintética',
      zone: '',
      population: null,
      administrativeArea: territory,
      position: [-5.19, -80.63],
      reference: 'Referencia de prueba',
      locationConfirmed: true,
    }),
  );
  ok(await action(admin.cookie, 'REVIEW_ADMISSION', { id: c.id, approve: true }));
  const n = ok(
    await action(ngo.cookie, 'SUBMIT_NGO', {
      administrativeArea: piuraArea,
      name: 'ONG sintética',
      zone: 'Piura',
      contact: '999888777',
    }),
  );
  ok(await action(admin.cookie, 'REVIEW_NGO', { id: n.id, approve: true }));
  const b = ok(
    await action(brigade.cookie, 'SUBMIT_BRIGADE', {
      administrativeArea: sechura,
      name: 'Brigada sintética',
      zone: 'Piura',
      contact: '999888777',
    }),
  );
  const decisions = await Promise.all(
    [1, 2].map(() => action(admin.cookie, 'REVIEW_BRIGADE', { id: b.id, approve: true })),
  );
  assert.deepEqual(decisions.map((r) => r.status).sort(), [200, 409]);
  const brigadeId = decisions.find((r) => r.status === 200).body.id;
  const inviteOperator = ok(
    await action(brigade.cookie, 'INVITE_BRIGADE_MEMBER', {
      username: 'operador',
      permissions: ['transfers'],
    }),
  );
  const operator = await register('operador', 'BRI', inviteOperator.invitationToken);
  ok(operator, 201);
  const inviteReader = ok(
    await action(brigade.cookie, 'INVITE_BRIGADE_MEMBER', {
      username: 'consulta',
      permissions: [],
    }),
  );
  const reader = await register('consulta', 'BRI', inviteReader.invitationToken);
  ok(reader, 201);
  assert.equal(
    (
      await action(reader.cookie, 'INVITE_BRIGADE_MEMBER', {
        username: 'escalado',
        permissions: ['members'],
      })
    ).status,
    403,
  );
  const ownerData = ok(await screen(brigade.cookie, '/brigada/equipo'));
  assert.equal(ownerData.brigadeTeam.length, 3);
  assert.equal(ok(await screen(reader.cookie, '/brigada/dashboard')).brigadeTeam.length, 0);
  const warehouse = ok(
    await action(ngo.cookie, 'SAVE_WAREHOUSE', {
      name: 'Almacén sintético',
      position: [-5.19, -80.63],
      reference: 'Origen de prueba',
      locationConfirmed: true,
    }),
  );
  ok(
    await action(ngo.cookie, 'ADD_STOCK', {
      warehouseId: warehouse.id,
      productId: 'frazada',
      quantity: 5,
      batch: 'Lote de prueba',
    }),
  );
  const request = ok(
    await action(community.cookie, 'CREATE_REQUEST', {
      emergencyId: null,
      population: 3,
      situation: 'Caso sintético',
      justification: 'Prueba del recorrido',
      destinationConfirmed: true,
      destinationVersion: 1,
      lines: [{ productId: 'frazada', quantity: 3 }],
    }),
  );
  const need = ok(await screen(ngo.cookie, '/ong/solicitudes')).requests.find(
    (row) => row.id === request.id,
  );
  assert.ok(need);
  const assignment = ok(
    await action(ngo.cookie, 'COMMIT_SUPPORT', {
      id: need.id,
      version: need.version,
      warehouseId: warehouse.id,
      lines: need.lines,
    }),
  );
  assert.equal(
    (await action(ngo.cookie, 'AUTHORIZE', { id: assignment.id, brigadeId })).status,
    403,
  );
  ok(
    await action(ngo.cookie, 'PREPARE_DELIVERY', {
      id: assignment.id,
      confirmed: true,
      version: 0,
    }),
  );
  const dispatch = ok(
    await action(operator.cookie, 'CLAIM_DELIVERY', {
      id: assignment.id,
      version: 1,
      capacityConfirmed: true,
    }),
  );
  assert.equal(
    (await action(reader.cookie, 'WITHDRAW', { id: dispatch.id, complete: true })).status,
    403,
  );
  assert.equal(
    (
      await action(admin.cookie, 'SET_BRIGADE_ACTIVE', {
        id: brigadeId,
        version: 1,
        active: false,
        reason: 'Prueba',
      })
    ).status,
    409,
  );
  const previousOwner = await screen(brigade.cookie, '/brigada/dashboard');
  const successor = ownerData.brigadeTeam.find((m) => m.userId === reader.body.user.id);
  ok(
    await action(admin.cookie, 'TRANSFER_BRIGADE_RESPONSIBLE', {
      brigadeId,
      membershipId: successor.id,
      version: 1,
      reason: 'Relevo durante el traslado de prueba',
    }),
  );
  assert.equal(
    (await screen(brigade.cookie, '/brigada/dashboard', { 'If-None-Match': previousOwner.etag }))
      .status,
    401,
  );
  const afterHandoff = ok(await screen(operator.cookie, `/brigada/despachos/${dispatch.id}`));
  assert.equal(afterHandoff.dispatches[0].brigadeId, brigadeId);
  ok(
    await action(operator.cookie, 'VERIFY_ROUTE', {
      id: dispatch.id,
      available: true,
      source: 'Comprobación humana sintética',
      location: 'Origen de prueba',
    }),
  );
  const withdrawalKey = randomUUID(),
    first = await action(
      operator.cookie,
      'WITHDRAW',
      { id: dispatch.id, complete: true },
      { 'X-Request-ID': withdrawalKey },
    );
  ok(first);
  assert.deepEqual(
    ok(
      await action(
        operator.cookie,
        'WITHDRAW',
        { id: dispatch.id, complete: true },
        { 'X-Request-ID': withdrawalKey },
      ),
    ),
    first.body,
  );
  ok(await action(operator.cookie, 'ARRIVE', { id: dispatch.id, location: 'Destino de prueba' }));
  ok(
    await action(community.cookie, 'RECEIVE', {
      id: dispatch.id,
      final: true,
      lines: [
        { productId: 'frazada', conforming: 3, damaged: 0, missing: 0, wrong: 0, reason: '' },
      ],
      observation: '',
    }),
  );
  for (const command of [
    'CREATE_EMERGENCY',
    'FINALIZE_EMERGENCY',
    'INVITE_SUPERVISOR',
    'DECIDE_PROPOSAL',
    'RECONSIDER_PROPOSAL',
  ]) {
    assert.equal((await action(admin.cookie, command, {})).status, 404, command);
  }
  assert.equal((await call('/diagnostics', undefined, admin.cookie)).status, 200);
  assert.equal((await call('/diagnostics', undefined, operator.cookie)).status, 403);
  const reLogin = await login('operador', 'BRI');
  ok(reLogin);
  assert.equal(reLogin.body.user.role, 'BRI');
  assert.equal(
    ok(await screen(reLogin.cookie, '/brigada/despachos')).dispatches.find(
      (x) => x.id === dispatch.id,
    ).brigadeId,
    brigadeId,
  );
  const stock = ok(await screen(ngo.cookie, '/ong/inventario')).stock.find(
    (s) => s.productId === 'frazada',
  );
  assert.equal(stock.physical, 2);
  assert.equal(stock.reserved, 0);
  const completed = ok(
    await screen(community.cookie, `/comuna/solicitudes/${request.id}`),
  ).requests.find((r) => r.id === request.id);
  assert.equal(completed.balance[0].unsatisfied, 0);
  ok(
    await action(admin.cookie, 'SET_BRIGADE_ACTIVE', {
      id: brigadeId,
      version: 2,
      active: false,
      reason: 'Fin de prueba',
    }),
  );
  const historical = ok(await screen(ngo.cookie, '/ong/despachos'));
  assert.equal(historical.eligibleBrigadeIds.includes(brigadeId), false);
  assert.equal(
    historical.brigades.find((b) => b.id === brigadeId).name,
    'Brigada sintética',
    'la desactivación conserva el nombre de la brigada en entregas anteriores',
  );
});
