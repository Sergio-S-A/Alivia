import { piuraArea } from './helpers/operation-inputs.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { cleanState } from '../apps/api/src/clean-start.mjs';

test('HTTP: primer uso, alta, sesión vigente, delegación, revocación e idempotencia sin emergencia', async (t) => {
  const { state, token } = cleanState('admin@example.test'),
    dir = mkdtempSync(join(tmpdir(), 'alivia-community-http-'));
  writeFileSync(join(dir, 'state.json'), JSON.stringify(state));
  const port = 5700 + Math.floor(Math.random() * 300),
    base = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ['apps/api/src/index.mjs'], {
    cwd: resolve('.'),
    env: { ...process.env, RETO21_MODE: 'operation', RETO21_DATA_DIR: dir, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((done, reject) => {
    const timeout = setTimeout(() => reject(Error('Servidor no inició')), 15000);
    server.stdout.on('data', (b) => {
      if (String(b).includes('Prototipo local:')) {
        clearTimeout(timeout);
        done();
      }
    });
    server.on('exit', () => {
      clearTimeout(timeout);
      reject(Error('Servidor terminó'));
    });
  });
  t.after(async () => {
    const stopped = new Promise((done) => server.once('exit', done));
    server.kill('SIGTERM');
    await stopped;
  });
  async function call(path, payload, cookie, key) {
    const response = await fetch(base + '/api' + path, {
      method: payload === undefined ? 'GET' : 'POST',
      headers: {
        ...(cookie ? { Cookie: cookie } : {}),
        'Content-Type': 'application/json',
        ...(key ? { 'X-Request-ID': key } : {}),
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
  const password = 'Credencial-personal-sintetica!';
  assert.equal((await call('/demo-accounts')).status, 404);
  assert.equal(
    (await call('/register', { email: 'early@example.test', name: 'Prueba', password })).status,
    409,
  );
  const admin = await call('/setup', { token, name: 'Admin de prueba', password });
  assert.equal(admin.status, 201);
  assert.equal((await call('/setup', { token, name: 'Otro', password })).status, 410);
  const rep = await call('/register', {
    name: 'Representante',
    email: 'rep@example.test',
    password,
  });
  assert.equal(rep.status, 201);
  const action = (cookie, type, payload, key = randomUUID()) =>
    call('/action', { type, payload }, cookie, key);
  const denied = await action(rep.cookie, 'INVITE_COMMUNITY', { email: 'otro@example.test' });
  assert.equal(denied.status, 403);
  const invalidPopulation = await action(rep.cookie, 'SUBMIT_COMMUNITY', {
    administrativeArea: piuraArea,
    name: 'Comunidad HTTP',
    zone: 'Localidad de prueba',
    population: -5,
    position: [-5, -80],
    reference: 'Referencia de prueba',
    locationConfirmed: true,
  });
  assert.equal(invalidPopulation.status, 422);
  assert.deepEqual(Object.keys(invalidPopulation.body.fields), ['population']);
  const admission = await action(rep.cookie, 'SUBMIT_COMMUNITY', {
    administrativeArea: piuraArea,
    name: 'Comunidad HTTP',
    zone: 'Localidad de prueba',
    population: null,
    position: [-5, -80],
    reference: 'Referencia de prueba',
    locationConfirmed: true,
  });
  const outcomes = await Promise.all(
    [1, 2].map(() =>
      action(admin.cookie, 'REVIEW_ADMISSION', { id: admission.body.id, approve: true }),
    ),
  );
  assert.deepEqual(outcomes.map((r) => r.status).sort(), [200, 409]);
  const dashboard = await call('/workspace?screen=%2Fcomuna%2Fdashboard', undefined, rep.cookie);
  assert.equal(dashboard.status, 200);
  assert.equal(dashboard.body.user.communityRole, 'REPRESENTATIVE');
  assert.equal(dashboard.body.communes.length, 1);
  assert.equal(dashboard.body.communes[0].population, null);
  assert.equal(dashboard.body.emergencies.length, 0);
  assert.equal(dashboard.body.demoMode, false);
  assert.deepEqual(dashboard.body.centerFunctions, ['Recepción', 'Distribución']);
  const centerPayload = {
    name: 'Centro HTTP',
    function: 'Función libre',
    position: [-5, -80],
    reference: 'Referencia de prueba',
    locationConfirmed: true,
  };
  const invalidCenter = await action(rep.cookie, 'SAVE_CENTER', centerPayload);
  assert.equal(invalidCenter.status, 422);
  assert.ok(invalidCenter.body.fields.function);
  assert.equal(
    (await action(rep.cookie, 'SAVE_CENTER', { ...centerPayload, function: 'Recepción' })).status,
    200,
  );
  const invitation = await action(rep.cookie, 'INVITE_MEMBER', {
    email: 'collab@example.test',
    permissions: ['requests'],
  });
  const member = await call('/register', {
    name: 'Colaborador',
    email: 'collab@example.test',
    password,
    invitationToken: invitation.body.invitationToken,
  });
  assert.equal(member.status, 201);
  const payload = {
      emergencyId: null,
      population: 2,
      situation: 'Prueba',
      justification: 'Necesidad de prueba',
      destinationConfirmed: true,
      destinationVersion: 1,
      lines: [{ productId: 'agua', quantity: 1 }],
    },
    key = randomUUID();
  const created = await action(member.cookie, 'CREATE_REQUEST', payload, key),
    repeated = await action(member.cookie, 'CREATE_REQUEST', payload, key);
  assert.equal(created.status, 200);
  assert.deepEqual(repeated.body, created.body);
  const detail = await call(
    `/workspace?screen=${encodeURIComponent('/comuna/solicitudes/' + created.body.id)}`,
    undefined,
    member.cookie,
  );
  assert.equal(detail.body.requests[0].submittedBy.id, member.body.user.id);
  assert.ok(!JSON.stringify(detail.body).includes('passwordHash'));
  assert.equal(detail.body.invitations.length, 0);
  const current = await call('/workspace?screen=%2Fcomuna%2Fequipo', undefined, rep.cookie);
  const membership = current.body.team.find((m) => m.userId === member.body.user.id);
  assert.equal(
    (
      await action(rep.cookie, 'UPDATE_MEMBER', {
        id: membership.id,
        version: membership.version,
        active: false,
        permissions: [],
      })
    ).status,
    200,
  );
  const response = await fetch(
    base + `/api/workspace?screen=${encodeURIComponent('/comuna/solicitudes/' + created.body.id)}`,
    { headers: { Cookie: member.cookie, 'If-None-Match': detail.etag } },
  );
  assert.equal(response.status, 401, 'la revocación precede incluso a una respuesta 304');
  const relogin = await call('/login', { email: 'collab@example.test', password });
  assert.equal(relogin.status, 200);
  assert.equal(relogin.body.user.role, 'PENDING');
  assert.equal(
    (await call('/workspace?screen=%2Fcomuna%2Fdashboard', undefined, relogin.cookie)).status,
    403,
  );
  const other = await call('/workspace?screen=%2Fcuenta%2Fdashboard', undefined, relogin.cookie);
  assert.equal(other.body.requests.length, 0);
  assert.equal(other.body.communes.length, 0);
});
