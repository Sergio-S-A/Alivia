import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeed } from '../apps/api/src/seed.mjs';
import { view, execute } from '../apps/api/src/model.mjs';
import { openStore } from '../apps/api/src/database.mjs';
import { projectWorkspace, workspaceLocation } from '../apps/api/src/workspace.mjs';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { acceptsGzip } from '../apps/api/src/static-assets.mjs';

const prefixes = { COM: 'comuna', ONG: 'ong', BRI: 'brigada' };
function fixture() {
  const d = createSeed(),
    community = d.users.find((u) => u.email === 'catacaos@demo.local');
  for (let n = 0; n < 24; n++)
    execute(d, community, 'CREATE_REQUEST', {
      population: 2,
      situation: `Caso ${n}`,
      justification: 'Prueba de paginación',
      duplicateReason: 'Registro de prueba independiente',
      lines: [{ productId: 'frazada', quantity: 1 }],
    });
  return d;
}

test('lecturas por rol preservan permisos, prioridad y balances de Etapa 1', () => {
  const d = fixture(),
    dir = mkdtempSync(join(tmpdir(), 'alivia-query-'));
  writeFileSync(join(dir, 'state.json'), JSON.stringify(d));
  const store = openStore(dir);
  try {
    for (const user of d.users.filter((u) => u.active && u.role !== 'DC')) {
      const legacy = view(store.read(), user),
        scoped = view(store.queryScope(user), user);
      for (const key of [
        'requests',
        'proposals',
        'assignments',
        'dispatches',
        'receipts',
        'communes',
        'stock',
        'warehouseStock',
        'lots',
        'movements',
      ])
        assert.deepEqual(scoped[key], legacy[key], `${user.id}: ${key}`);
      const url = workspaceLocation(`/${prefixes[user.role]}/dashboard`, user);
      const optimized = projectWorkspace(
        store.queryScope(user),
        user,
        url,
        store.revision(),
        store.geographyRevision(),
      );
      assert.ok(
        Buffer.byteLength(JSON.stringify(optimized)) < 100000,
        `${user.id}: dashboard bajo 100 KB`,
      );
      assert.equal(optimized.workspace.summary.requests, legacy.requests.length);
      assert.equal(
        optimized.dispatches.some(
          (x) => x.route?.points.length || x.routeAtWithdrawal?.points.length,
        ),
        false,
      );
      if (user.role !== 'ONG') assert.equal(optimized.lots.length, 0);
      if (user.role !== 'COM')
        assert.equal(
          optimized.receipts.some((r) => r.evidence),
          false,
        );
    }
  } finally {
    store.close();
  }
});

test('paginación no omite registros y filtra antes de dividir páginas', () => {
  const d = fixture(),
    user = d.users.find((u) => u.email === 'catacaos@demo.local'),
    legacy = view(d, user),
    ids = [];
  for (let page = 1; page <= Math.ceil(legacy.requests.length / 10); page++) {
    const data = projectWorkspace(
      d,
      user,
      workspaceLocation(`/comuna/solicitudes?requestsPage=${page}`, user),
      'test',
    );
    ids.push(...data.requests.map((r) => r.id));
    assert.ok(data.requests.length <= 10);
  }
  assert.equal(new Set(ids).size, legacy.requests.length);
  assert.deepEqual(
    ids,
    [...legacy.requests].reverse().map((r) => r.id),
  );
  const filtered = projectWorkspace(
    d,
    user,
    workspaceLocation('/comuna/solicitudes?status=ATENDIDA', user),
    'test',
  );
  assert.equal(
    filtered.workspace.pagination.requests.total,
    legacy.requests.filter((r) => r.state === 'ATENDIDA').length,
  );
  assert.throws(() =>
    projectWorkspace(
      d,
      user,
      workspaceLocation('/comuna/solicitudes?requestsPage=-1', user),
      'test',
    ),
  );
  assert.throws(() => workspaceLocation('/ong/dashboard', user));
});

test('API condicional: invalidación, geografía diferida íntegra y revocación antes de 304', async (t) => {
  const d = fixture(),
    dir = mkdtempSync(join(tmpdir(), 'alivia-workspace-http-'));
  writeFileSync(join(dir, 'state.json'), JSON.stringify(d));
  const { createServer } = await import('node:net');
  const probe = createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const server = spawn(process.execPath, ['apps/api/src/index.mjs'], {
    cwd: resolve('.'),
    env: { ...process.env, PORT: String(port), RETO21_DATA_DIR: dir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Servidor no arrancó')), 15000);
    server.stdout.on('data', (s) => {
      if (String(s).includes('Prototipo local:')) {
        clearTimeout(timer);
        resolve();
      }
    });
    server.on('exit', (code) => {
      if (code) reject(Error(`Servidor terminó ${code}`));
    });
  });
  t.after(async () => {
    const end = new Promise((resolve) => server.once('exit', resolve));
    server.kill('SIGTERM');
    await end;
  });
  const base = `http://127.0.0.1:${port}`;
  async function login(email) {
    const r = await fetch(base + '/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'Demo2026!' }),
    });
    assert.equal(r.status, 200);
    return r.headers.get('set-cookie').split(';')[0];
  }
  const cookie = await login('amanecer@demo.local');
  const headers = { Cookie: cookie, 'Accept-Encoding': 'identity' };
  const path = '/api/workspace?screen=' + encodeURIComponent('/ong/dashboard');
  assert.equal((await fetch(base + path)).status, 401);
  const first = await fetch(base + path, { headers }),
    etag = first.headers.get('etag'),
    before = await first.json();
  assert.equal(first.status, 200);
  const noChange = await fetch(base + path, { headers: { ...headers, 'If-None-Match': etag } });
  assert.equal(noChange.status, 304);
  assert.equal((await noChange.text()).length, 0);
  const foreign = await fetch(base + '/api/workspace?screen=/defensa-civil/dashboard', { headers });
  assert.equal(foreign.status, 403);
  const brigade = await login('brigada@demo.local'),
    bh = { Cookie: brigade };
  const original = await (await fetch(base + '/api/state', { headers: bh })).json();
  const compact = await (
    await fetch(base + '/api/workspace?screen=/brigada/despachos', { headers: bh })
  ).json();
  const dispatch = compact.dispatches.find((x) => x.route?.resource);
  assert.ok(dispatch);
  const geometry = await fetch(base + '/api' + dispatch.route.resource, { headers: bh });
  assert.equal(geometry.status, 200);
  assert.deepEqual(
    await geometry.json(),
    original.dispatches.find((x) => x.id === dispatch.id).route,
  );
  assert.equal((await fetch(base + '/api/geography/flood-2017', { headers: bh })).status, 404);
  assert.equal((await fetch(base + '/api/defensa/routes.xlsx', { headers: bh })).status, 404);
  const different = await login('manos@demo.local');
  assert.equal(
    (await fetch(base + '/api' + dispatch.route.resource, { headers: { Cookie: different } }))
      .status,
    404,
  );
  const response = await fetch(base + '/api/action', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json', 'X-Request-ID': randomUUID() },
    body: JSON.stringify({
      type: 'ADD_STOCK',
      payload: {
        productId: 'frazada',
        quantity: 1,
        warehouseId: before.warehouses[0].id,
        batch: 'Prueba Etapa 2',
      },
    }),
  });
  assert.equal(response.status, 200);
  const changed = await fetch(base + path, { headers: { ...headers, 'If-None-Match': etag } });
  assert.equal(changed.status, 200);
  assert.notEqual(changed.headers.get('etag'), etag);
  const db = openStore(dir);
  try {
    db.update((s) => {
      s.users.find((u) => u.email === 'amanecer@demo.local').active = false;
    });
  } finally {
    db.close();
  }
  assert.equal(
    (
      await fetch(base + path, {
        headers: { ...headers, 'If-None-Match': changed.headers.get('etag') },
      })
    ).status,
    401,
  );
});

test('negociación gzip respeta exclusiones', () => {
  assert.equal(acceptsGzip('gzip, deflate'), true);
  assert.equal(acceptsGzip('gzip;q=0'), false);
  assert.equal(acceptsGzip('br, gzip;q=0.5'), true);
  assert.equal(acceptsGzip('identity'), false);
});

test('filtro de fechas usa la fecha real de recepción en Piura', () => {
  const d = createSeed(),
    user = d.users.find((u) => u.entityId === d.receipts[0].communeId);
  d.receipts[0].confirmedAt = '2026-10-12T02:00:00.000Z';
  const visible = view(d, user);
  const localDay = (value) =>
    new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: 'America/Lima',
    }).format(new Date(value));
  const day = localDay(visible.receipts[0].confirmedAt);
  assert.notEqual(day, visible.receipts[0].confirmedAt.slice(0, 10));
  const result = projectWorkspace(
    d,
    user,
    workspaceLocation(`/comuna/recepciones?receiptSection=completed&from=${day}&to=${day}`, user),
    'test',
    'geo',
  );
  assert.equal(
    result.receipts.length,
    visible.receipts.filter((r) => localDay(r.confirmedAt) === day).length,
  );
  assert.ok(result.receipts.length > 0);
});

test('lotes paginados conservan todos los selectores autorizados del producto', () => {
  const d = createSeed(),
    user = d.users.find((u) => u.email === 'amanecer@demo.local');
  for (let i = 0; i < 25; i++)
    execute(d, user, 'ADD_STOCK', {
      productId: 'frazada',
      warehouseId: 'acopio-amanecer',
      quantity: 1,
    });
  const source = view(d, user).lots.filter((l) => l.productId === 'frazada');
  const first = projectWorkspace(
    d,
    user,
    workspaceLocation('/ong/inventario/productos/frazada', user),
    'test',
  );
  const second = projectWorkspace(
    d,
    user,
    workspaceLocation('/ong/inventario/productos/frazada?lotsPage=2', user),
    'test',
  );
  const third = projectWorkspace(
    d,
    user,
    workspaceLocation('/ong/inventario/productos/frazada?lotsPage=3', user),
    'test',
  );
  assert.equal(first.lots.length, 10);
  assert.equal(first.workspace.lotOptions.length, source.length);
  assert.deepEqual(
    new Set([...first.lots, ...second.lots, ...third.lots].map((l) => l.id)),
    new Set(source.map((l) => l.id)),
  );
  assert.equal(first.workspace.pagination.movements.pageSize, 10);
  const presented = first,
    original = view(d, user);
  assert.deepEqual(
    presented.workspace.lotOptions.map((l) => l.batch),
    original.lots.filter((l) => l.productId === 'frazada').map((l) => l.batch),
  );
});
