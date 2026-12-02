import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { operationalFixture, fixturePassword } from './helpers/operational-fixture.mjs';

test('HTTP vial: permisos, destinos, consulta sin escrituras y archivo del recorrido al retirar', async (t) => {
  const f = operationalFixture();
  let child,
    providerCalls = 0;
  const provider = createServer((req, res) => {
    providerCalls++;
    const coordinates = req.url
      .split('/')
      .at(-1)
      .split('?')[0]
      .split(';')
      .map((point) => point.split(',').map(Number));
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        code: 'Ok',
        routes: [
          { distance: 345, duration: 120, geometry: { type: 'LineString', coordinates }, legs: [] },
        ],
      }),
    );
  });
  await new Promise((resolve) => provider.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    if (child && child.exitCode === null) {
      const stopped = new Promise((resolve) => child.once('exit', resolve));
      child.kill('SIGTERM');
      await stopped;
    }
    await new Promise((resolve) => provider.close(resolve));
    f.store.close();
  });
  const event = f.create(),
    id = f.authorize(f.accept(f.request(event, 8))),
    cancelled = f.authorize(f.accept(f.request(event, 2)));
  f.run(f.brigade, 'WITHDRAW', {
    id: cancelled,
    lines: [{ productId: 'frazada', quantity: 0 }],
    reason: 'Cancelación de prueba',
  });
  const invitation = f.run(f.brigade, 'INVITE_BRIGADE_MEMBER', {
    username: 'brigada_lectura',
    permissions: [],
  });
  f.person('brigada_lectura', 'BRI', 'Consulta de ensayo', invitation.invitationToken);
  const allocator = createServer();
  await new Promise((resolve) => allocator.listen(0, '127.0.0.1', resolve));
  const port = allocator.address().port;
  await new Promise((resolve) => allocator.close(resolve));
  const base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['apps/api/src/index.mjs'], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      RETO21_MODE: 'operation',
      RETO21_DATA_DIR: f.directory,
      RETO21_ACCOUNTS_FILE: '',
      RETO21_ROUTING_URL: `http://127.0.0.1:${provider.address().port}/route/v1/driving`,
      RETO21_BACKUP_DIR: '',
      HOST: '127.0.0.1',
      PORT: String(port),
      PUBLIC_ORIGIN: base,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve, reject) => {
    let errors = '';
    const timer = setTimeout(() => reject(Error('Servidor de prueba no disponible')), 15000);
    child.stderr.on('data', (value) => {
      errors += value;
    });
    child.once('exit', () => {
      clearTimeout(timer);
      reject(Error(errors));
    });
    child.stdout.on('data', (value) => {
      if (String(value).includes('Prototipo local:')) {
        clearTimeout(timer);
        resolve();
      }
    });
  });
  async function call(path, input, cookie) {
    const response = await fetch(base + '/api' + path, {
      method: input === undefined ? 'GET' : 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: base,
        ...(cookie ? { Cookie: cookie } : {}),
        'X-Request-ID': randomUUID(),
      },
      ...(input === undefined ? {} : { body: JSON.stringify(input) }),
    });
    return {
      status: response.status,
      body: await response.json(),
      cookie: response.headers.get('set-cookie')?.split(';')[0],
    };
  }
  const login = (username, accessType) =>
    call('/login', { username, accessType, password: fixturePassword });
  const brigade = await login('brigada_f1', 'BRI'),
    community = await login('comunidad_f1', 'COM'),
    observer = await login('brigada_lectura', 'BRI');
  assert.equal(brigade.status, 200);
  assert.equal(observer.status, 200);
  const payload = { dispatchId: id, leg: 'delivery' };
  assert.equal((await call('/geography/route', payload)).status, 401);
  assert.equal((await call('/geography/route', payload, community.cookie)).status, 403);
  assert.equal((await call('/geography/route', payload, observer.cookie)).status, 403);
  assert.equal(
    (await call('/geography/route', { dispatchId: 'ajeno', leg: 'delivery' }, brigade.cookie))
      .status,
    404,
  );
  assert.equal(
    (await call('/geography/route', { dispatchId: cancelled, leg: 'delivery' }, brigade.cookie))
      .status,
    409,
  );
  assert.equal(
    (await call('/geography/route', { ...payload, origin: [-5.2, -80.6] }, brigade.cookie)).status,
    422,
  );
  assert.equal(providerCalls, 0);
  const before = f.store.read(),
    route = await call('/geography/route', payload, brigade.cookie);
  assert.equal(route.status, 200);
  assert.equal(route.body.available, true);
  assert.equal(route.body.duration, 120);
  assert.deepEqual(f.store.read(), before);
  assert.equal(providerCalls, 1);
  await call('/geography/route', payload, brigade.cookie);
  assert.equal(providerCalls, 1);
  assert.equal(
    (
      await call(
        '/action',
        {
          type: 'VERIFY_ROUTE',
          payload: { id, available: true, source: 'Comprobación de ensayo', location: 'Almacén' },
        },
        brigade.cookie,
      )
    ).status,
    200,
  );
  assert.equal(
    (await call('/action', { type: 'WITHDRAW', payload: { id, complete: true } }, brigade.cookie))
      .status,
    200,
  );
  const dispatch = f.store.read().dispatches.find((row) => row.id === id);
  assert.equal(dispatch.routeAtWithdrawal.available, true);
  assert.equal(dispatch.routeAtWithdrawal.distance, 345);
  assert.equal(dispatch.routeAtWithdrawal.duration, 120);
  assert.ok(dispatch.originAtWithdrawal.position);
  const archived = await call(
    `/geography/route?dispatchId=${id}&at=withdrawal`,
    undefined,
    brigade.cookie,
  );
  assert.equal(archived.status, 200);
  assert.deepEqual(archived.body.points, route.body.points);
  assert.equal(
    (
      await call(
        '/geography/route',
        { dispatchId: id, leg: 'pickup', origin: [-5.2, -80.6] },
        brigade.cookie,
      )
    ).status,
    409,
  );
});
