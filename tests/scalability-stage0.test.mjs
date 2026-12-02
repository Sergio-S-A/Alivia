import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { clientIp, normalizeIp, shouldTrustProxy } from '../apps/api/src/client-ip.mjs';
import { AttemptLimits } from '../apps/api/src/attempt-limits.mjs';
import { passwordRecordAsync, validPasswordAsync } from '../apps/api/src/auth.mjs';
import { openSessionStore } from '../apps/api/src/session-store.mjs';
import { openStore } from '../apps/api/src/database.mjs';
import { preparePublicDemo } from '../apps/api/src/public-demo.mjs';

async function unusedPort() {
  const socket = createServer();
  await new Promise((done, reject) => {
    socket.once('error', reject);
    socket.listen(0, '127.0.0.1', done);
  });
  const port = socket.address().port;
  await new Promise((done) => socket.close(done));
  return port;
}

async function startServer(dir, port, extraEnv = {}) {
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['apps/api/src/index.mjs'], {
    cwd: resolve('.'),
    env: {
      ...process.env,
      NODE_ENV: 'production',
      RETO21_MODE: 'operation',
      RETO21_PUBLIC_DEMO: 'true',
      HOST: '127.0.0.1',
      PORT: String(port),
      PUBLIC_ORIGIN: base,
      RETO21_DATA_DIR: dir,
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });
  await new Promise((done, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timeout al iniciar servidor: ${stderr}`)),
      15000,
    );
    child.stdout.on('data', (chunk) => {
      if (String(chunk).includes('Prototipo local:')) {
        clearTimeout(timer);
        done();
      }
    });
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Servidor terminó (${code}): ${stderr}`));
    });
  });
  const stop = async () => {
    if (child.exitCode !== null) return;
    const done = new Promise((r) => child.once('exit', r));
    child.kill('SIGTERM');
    await done;
  };
  return { base, stop };
}

test('clientIp respeta TRUST_PROXY, Cloudflare y rechaza cabeceras falsificadas sin proxy confiable', () => {
  assert.equal(shouldTrustProxy({}), false);
  assert.equal(shouldTrustProxy({ RENDER: 'true' }), true);
  assert.equal(shouldTrustProxy({ RENDER_EXTERNAL_URL: 'https://alivia.onrender.com' }), true);
  assert.equal(shouldTrustProxy({ RENDER: 'true', TRUST_PROXY: 'false' }), false);
  assert.equal(shouldTrustProxy({ TRUST_PROXY: '1' }), true);

  assert.equal(normalizeIp('::ffff:198.51.100.7'), '198.51.100.7');
  assert.equal(normalizeIp('[2001:db8::1]'), '2001:db8::1');
  assert.equal(normalizeIp('not-an-ip; drop table'), null);

  const req = {
    headers: { 'cf-connecting-ip': '203.0.113.42', 'x-forwarded-for': '198.51.100.1, 10.0.0.1' },
    socket: { remoteAddress: '::ffff:127.0.0.1' },
  };
  assert.equal(clientIp(req, { trustProxy: false }), '127.0.0.1');
  assert.equal(clientIp(req, { trustProxy: true }), '203.0.113.42');
  assert.equal(
    clientIp(
      {
        headers: { 'cf-connecting-ip': 'invalid', 'x-forwarded-for': '198.51.100.9, 10.0.0.2' },
        socket: { remoteAddress: '10.0.0.1' },
      },
      { trustProxy: true },
    ),
    '198.51.100.9',
  );
});

test('AttemptLimits acota memoria bajo miles de claves distintas y expira registros', () => {
  const limits = new AttemptLimits(25);
  for (let i = 0; i < 80; i++) limits.record(`ip:${i}`, 1000 + i, 500);
  assert.equal(limits.current('ip:0', 1100), undefined);
  assert.equal(limits.current('ip:79', 1100)?.count, 1);
  limits.record('ip:fresh', 2000, 500);
  assert.equal(limits.current('ip:79', 2000), undefined);
  assert.equal(limits.current('ip:fresh', 2000)?.count, 1);
});

test('autenticación asíncrona valida contraseñas en paralelo sin errores', async () => {
  const record = await passwordRecordAsync('Emergencia-Piura-2026!');
  const user = { active: true, ...record };
  const results = await Promise.all([
    validPasswordAsync(user, 'Emergencia-Piura-2026!'),
    validPasswordAsync(user, 'Incorrecta-2026!'),
    validPasswordAsync(null, 'Emergencia-Piura-2026!'),
    validPasswordAsync({ ...user, active: false }, 'Emergencia-Piura-2026!'),
  ]);
  assert.deepEqual(results, [true, false, false, false]);
});

test('SessionStore persiste sesiones en SQLite con hash de token y sobrevive reinicios', () => {
  const dir = mkdtempSync(join(tmpdir(), 'alivia-sessions-'));
  const storeA = openSessionStore(dir, { maxCacheEntries: 4 });
  const token = storeA.create(
    { id: 'u1', authVersion: 2 },
    { passwordHash: 'h'.repeat(128) },
    60_000,
    1000,
  );
  assert.equal(storeA.get(token, 1500)?.userId, 'u1');
  storeA.close();

  const raw = new DatabaseSync(join(dir, 'sessions.sqlite'), { readOnly: true });
  try {
    const row = raw.prepare('SELECT token_hash, user_id FROM sessions').get();
    assert.equal(row.user_id, 'u1');
    assert.notEqual(row.token_hash, token);
    assert.equal(row.token_hash.length, 64);
  } finally {
    raw.close();
  }

  const storeB = openSessionStore(dir);
  try {
    assert.deepEqual(storeB.get(token, 2000), {
      userId: 'u1',
      authVersion: 2,
      credential: 'h'.repeat(128),
      expires: 61_000,
    });
    assert.equal(storeB.get(token, 62_000), null);
    const t2 = storeB.create(
      { id: 'u2', authVersion: 0 },
      { passwordHash: 'x'.repeat(128) },
      60_000,
      2000,
    );
    storeB.deleteByUser('u2');
    assert.equal(storeB.get(t2, 2500), null);
  } finally {
    storeB.close();
  }
});

test('pruneExpiredCommands elimina claves antiguas preservando recientes', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'alivia-prune-')), 'data');
  preparePublicDemo(dir);
  const store = openStore(dir, { allowCreate: false });
  try {
    const userId = store.read().users[0].id;
    const oldAt = new Date(Date.now() - 14 * 86400_000).toISOString();
    const recentAt = new Date().toISOString();
    store.update((state) => {
      for (let i = 0; i < 10; i++)
        state.commands[`old-key-${i}`] = {
          committedAt: oldAt,
          userId,
          signature: 's',
          result: { ok: true },
        };
      for (let i = 0; i < 4; i++)
        state.commands[`new-key-${i}`] = {
          committedAt: recentAt,
          userId,
          signature: 's',
          result: { ok: true },
        };
    });
    const removed = store.pruneExpiredCommands(7 * 86400_000, 5);
    assert.equal(removed, 9);
    assert.equal(store.commandRecord('new-key-0')?.result.ok, true);
    assert.equal(Object.keys(store.read().commands).length, 5);
  } finally {
    store.close();
  }
});

test('HTTP Etapa 0: HEAD health, aislamiento de rate limit por IP Cloudflare, login sin escritura innecesaria y sesiones persistentes tras reinicio', async (t) => {
  const dir = join(mkdtempSync(join(tmpdir(), 'alivia-stage0-http-')), 'data');
  preparePublicDemo(dir);
  const port = await unusedPort();
  let server = await startServer(dir, port, { TRUST_PROXY: 'true' });
  t.after(async () => {
    await server.stop();
  });

  const headHealth = await fetch(`${server.base}/api/health`, { method: 'HEAD' });
  assert.equal(headHealth.status, 200);
  assert.equal(await headHealth.text(), '');
  const headStatus = await fetch(`${server.base}/api/public-status`, { method: 'HEAD' });
  assert.equal(headStatus.status, 200);
  assert.equal(await headStatus.text(), '');

  // Un atacante/usuario desde IP A agota los 8 intentos de cuenta sin bloquear al usuario legítimo en IP B.
  for (let i = 0; i < 8; i++) {
    const failed = await fetch(`${server.base}/api/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: server.base,
        'CF-Connecting-IP': '203.0.113.10',
      },
      body: JSON.stringify({ accessType: 'COM', username: 'jose.ramos', password: 'wrong' }),
    });
    assert.equal(failed.status, 401);
  }
  const blocked = await fetch(`${server.base}/api/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: server.base,
      'CF-Connecting-IP': '203.0.113.10',
    },
    body: JSON.stringify({ accessType: 'COM', username: 'jose.ramos', password: '123' }),
  });
  assert.equal(blocked.status, 429);

  const okOtherIp = await fetch(`${server.base}/api/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: server.base,
      'CF-Connecting-IP': '203.0.113.20',
    },
    body: JSON.stringify({ accessType: 'COM', username: 'jose.ramos', password: '123' }),
  });
  assert.equal(okOtherIp.status, 200);
  const cookie = okOtherIp.headers.get('set-cookie').split(';')[0];

  // La sesión sigue vigente tras reiniciar el servidor.
  await server.stop();
  server = await startServer(dir, port, { TRUST_PROXY: 'true' });

  const sessionAfterRestart = await fetch(`${server.base}/api/session`, {
    headers: { Cookie: cookie },
  });
  assert.equal(sessionAfterRestart.status, 200);
  assert.equal((await sessionAfterRestart.json()).user.role, 'COM');

  const workspaceAfterRestart = await fetch(
    `${server.base}/api/workspace?screen=%2Fcomuna%2Fdashboard`,
    { headers: { Cookie: cookie } },
  );
  assert.equal(workspaceAfterRestart.status, 200);

  // Cerrar sesión elimina la sesión también en SQLite.
  const logout = await fetch(`${server.base}/api/logout`, {
    method: 'POST',
    headers: { Cookie: cookie, Origin: server.base },
  });
  assert.equal(logout.status, 200);
  await server.stop();
  server = await startServer(dir, port, { TRUST_PROXY: 'true' });
  assert.equal(
    (await fetch(`${server.base}/api/session`, { headers: { Cookie: cookie } })).status,
    401,
  );
});
