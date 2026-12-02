import { piuraArea } from './helpers/operation-inputs.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { cleanUsernameState } from '../apps/api/src/clean-start.mjs';
import { administrativeMetadata } from '../apps/api/src/administrative-territory.mjs';

test('HTTP: acceso por perfil, usuarios concurrentes, altas e invitaciones, baja y territorio condicional', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'alivia-identity-http-')),
    { state, token } = cleanUsernameState('super_admin');
  writeFileSync(join(dir, 'state.json'), JSON.stringify(state));
  const port = 7200 + Math.floor(Math.random() * 500),
    base = `http://127.0.0.1:${port}/api`,
    password = 'Acceso-sintetico-HTTP-2026!';
  const server = spawn(process.execPath, ['apps/api/src/index.mjs'], {
    cwd: resolve('.'),
    env: { ...process.env, RETO21_MODE: 'operation', RETO21_DATA_DIR: dir, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((done, reject) => {
    const timer = setTimeout(() => reject(Error('Servidor no disponible')), 15000);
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
      bytes: Number(response.headers.get('content-length')),
    };
  }
  const action = (cookie, type, payload) =>
    call('/action', { type, payload }, cookie, { 'X-Request-ID': randomUUID() });
  const register = (username, accessType, invitationToken) =>
    call('/register', {
      name: 'Persona de prueba HTTP',
      username,
      accessType,
      password,
      ...(invitationToken ? { invitationToken } : {}),
    });
  const login = (username, accessType) => call('/login', { username, accessType, password });
  const screen = (cookie, path, headers) =>
    call('/workspace?screen=' + encodeURIComponent(path), undefined, cookie, headers);
  assert.equal((await call('/public-status')).body.usernameAccess, true);
  const admin = await call('/setup', { token, name: 'Superadmin sintético', password });
  assert.equal(admin.status, 201);
  assert.equal(admin.body.user.username, 'super_admin');
  const concurrent = await Promise.all([register('PePe', 'COM'), register('pepe', 'COM')]);
  assert.deepEqual(concurrent.map((r) => r.status).sort(), [201, 409]);
  const community = concurrent.find((r) => r.status === 201),
    ngo = await register('pepe', 'ONG');
  assert.equal(ngo.status, 201);
  assert.notEqual(ngo.body.user.id, community.body.user.id);
  assert.equal((await register('otro_admin', 'ADMIN')).status, 403);
  assert.equal((await call('/login', { email: 'super_admin@test.com', password })).status, 422);
  assert.equal((await login('pepe', 'ADMIN')).status, 401);
  assert.equal((await login('pepe', 'COM')).body.user.id, community.body.user.id);
  assert.equal((await login('pepe', 'ONG')).body.user.id, ngo.body.user.id);
  const departments = await call('/territory/departments');
  assert.equal(departments.body.items.length, 25);
  assert.ok(departments.bytes < 100 * 1024);
  assert.equal(
    (
      await call('/territory/departments', undefined, undefined, {
        'If-None-Match': departments.etag,
      })
    ).status,
    304,
  );
  const provinces = await call('/territory/provinces?parent=20');
  assert.equal(provinces.body.items.length, 8);
  assert.equal(
    (await call('/territory/districts?parent=2001')).body.items.some((d) => d.code === '200104'),
    true,
  );
  const geometry = await call('/territory/district/200104');
  assert.equal(geometry.status, 200);
  assert.equal(geometry.body.features[0].properties.name, 'CASTILLA');
  assert.equal((await call('/territory/district/000000')).status, 404);
  const administrativeArea = {
    countryCode: 'PE',
    departmentCode: '20',
    provinceCode: '2001',
    districtCode: '200104',
    catalogVersion: administrativeMetadata.version,
  };
  const admission = await action(community.cookie, 'SUBMIT_COMMUNITY', {
    name: 'Comunidad HTTP por usuario',
    zone: '',
    population: null,
    position: [-5.2, -80.61],
    reference: 'Punto sintético',
    locationConfirmed: true,
    administrativeArea,
  });
  assert.equal(admission.status, 200);
  assert.equal(
    (await action(admin.cookie, 'REVIEW_ADMISSION', { id: admission.body.id, approve: true }))
      .status,
    200,
  );
  const ngoAdmission = await action(ngo.cookie, 'SUBMIT_NGO', {
    administrativeArea: piuraArea,
    name: 'ONG HTTP por usuario',
    zone: 'Localidad sintética',
    contact: '+51912345678',
  });
  const registeredNgo = await action(admin.cookie, 'REVIEW_NGO', {
    id: ngoAdmission.body.id,
    approve: true,
  });
  assert.equal(registeredNgo.status, 200);
  assert.equal(
    (await action(ngo.cookie, 'ADD_LOGIN_ACCESS', { accessType: 'COM', username: 'pepe' })).status,
    409,
  );
  const operationId = (await screen(ngo.cookie, '/ong/dashboard')).body.operationId;
  assert.equal(typeof operationId, 'string');
  const cachedKey = randomUUID(),
    cachedInput = {
      type: 'ADD_LOGIN_ACCESS',
      payload: { accessType: 'COM', username: 'pepe_comunal' },
    },
    originalWorkspace = `ONG:${registeredNgo.body.id}`;
  assert.equal(
    (
      await call('/action', cachedInput, ngo.cookie, {
        'X-Request-ID': cachedKey,
        'X-Workspace': originalWorkspace,
        'X-Operation': operationId,
      })
    ).status,
    200,
  );
  const secondAccess = await login('pepe_comunal', 'COM');
  assert.equal(secondAccess.body.user.id, ngo.body.user.id);
  assert.equal(secondAccess.body.user.accessType, 'COM');
  assert.equal(
    (
      await call(
        '/action',
        { type: 'INVITE_NGO_MEMBER', payload: { username: 'contexto_anterior', permissions: [] } },
        ngo.cookie,
        { 'X-Request-ID': randomUUID(), 'X-Workspace': originalWorkspace },
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await call('/action', cachedInput, ngo.cookie, {
        'X-Request-ID': cachedKey,
        'X-Workspace': originalWorkspace,
        'X-Operation': operationId,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await call('/action', cachedInput, ngo.cookie, {
        'X-Request-ID': cachedKey,
        'X-Operation': randomUUID(),
      })
    ).status,
    409,
  );
  await login('pepe', 'ONG');
  const invite = await action(ngo.cookie, 'INVITE_NGO_MEMBER', {
    username: 'inventario',
    permissions: ['inventory'],
  });
  assert.equal(invite.status, 200);
  const preview = await call('/invitations/preview', { token: invite.body.invitationToken });
  assert.equal(preview.body.username, 'inventario');
  assert.equal(preview.body.accessType, 'ONG');
  const member = await register('inventario', 'ONG', invite.body.invitationToken);
  assert.equal(member.status, 201);
  assert.equal((await action(member.cookie, 'AUTHORIZE', { id: 'forged' })).status, 403);
  const before = await screen(member.cookie, '/ong/dashboard');
  assert.deepEqual(before.body.accounts, []);
  const directory = await screen(admin.cookie, '/admin/usuarios');
  assert.ok(!JSON.stringify(directory.body).includes('passwordHash'));
  assert.equal(directory.body.accounts.length, 4);
  const row = directory.body.accounts.find((u) => u.id === member.body.user.id);
  assert.equal(
    (
      await action(admin.cookie, 'SET_ACCOUNT_STATE', {
        id: row.id,
        version: row.accountVersion,
        state: 'SUSPENDED',
        reason: 'Suspensión sintética',
      })
    ).status,
    200,
  );
  assert.equal(
    (await screen(member.cookie, '/ong/dashboard', { 'If-None-Match': before.etag })).status,
    401,
  );
  assert.equal((await login('inventario', 'ONG')).status, 401);
  assert.equal((await register('inventario', 'ONG')).status, 409);
  const account = (await screen(admin.cookie, '/admin/usuarios')).body.accounts.find(
    (u) => u.id === row.id,
  );
  assert.equal(account.accountReason, 'Suspensión sintética');
  assert.ok(account.accountChangedAt);
  assert.equal(
    (
      await action(admin.cookie, 'SET_ACCOUNT_STATE', {
        id: row.id,
        version: account.accountVersion,
        state: 'ACTIVE',
        reason: 'Restauración sintética',
      })
    ).status,
    200,
  );
  assert.equal((await login('inventario', 'ONG')).status, 200);
});
