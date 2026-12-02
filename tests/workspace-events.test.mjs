import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

async function waitFor(predicate, timeout = 8000) {
  const deadline = Date.now() + timeout;
  do {
    if (predicate()) return;
    await delay(25);
  } while (Date.now() < deadline);
  assert.fail('La actualización esperada no llegó.');
}

test('SSE sólo notifica cambios proyectados y cierra el flujo al terminar la sesión', async (t) => {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port,
    base = `http://127.0.0.1:${port}`;
  await new Promise((resolve) => probe.close(resolve));
  const directory = mkdtempSync(join(tmpdir(), 'alivia-events-'));
  const server = spawn(process.execPath, ['apps/api/src/index.mjs'], {
    env: {
      ...process.env,
      RETO21_MODE: 'demo',
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: String(port),
      PUBLIC_ORIGIN: base,
      RETO21_DATA_DIR: directory,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const exited = once(server, 'exit');
  const controllers = [];
  t.after(async () => {
    for (const controller of controllers) controller.abort();
    if (server.exitCode === null && server.signalCode === null) server.kill('SIGTERM');
    await exited;
  });
  let started = false;
  server.stdout.on('data', (chunk) => {
    if (chunk.toString().includes('Prototipo local:')) started = true;
  });
  await waitFor(() => started);
  const call = (path, cookie, body, key) =>
    fetch(base + '/api' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Origin: base,
        ...(cookie ? { Cookie: cookie } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(key ? { 'X-Request-ID': key } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const login = async (email) => {
    const res = await call('/login', null, { email, password: 'Demo2026!' });
    assert.equal(res.status, 200);
    await res.json();
    return res.headers.get('set-cookie').split(';')[0];
  };
  const operator = await login('catacaos@demo.local');
  const sameCommunity = await login('catacaos@demo.local');
  const otherCommunity = await login('piura@demo.local');
  assert.notEqual(operator, sameCommunity);
  const screen = encodeURIComponent('/comuna/solicitudes');
  const endpoint = `/workspace-events?screen=${screen}`;
  assert.equal((await call(endpoint)).status, 401);
  assert.equal(
    (await call('/workspace-events?screen=%2Fong%2Fdashboard', sameCommunity)).status,
    403,
  );

  async function listen(cookie) {
    const controller = new AbortController();
    controllers.push(controller);
    const response = await fetch(base + '/api' + endpoint, {
      headers: { Origin: base, Cookie: cookie },
      signal: controller.signal,
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^text\/event-stream/);
    assert.match(response.headers.get('cache-control'), /no-store/);
    const state = { frames: [], closed: false };
    void (async () => {
      let buffer = '';
      for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
        buffer += chunk;
        const frames = buffer.split('\n\n');
        buffer = frames.pop();
        state.frames.push(...frames);
      }
    })()
      .catch((error) => {
        if (error.name !== 'AbortError') state.error = error;
      })
      .finally(() => {
        state.closed = true;
      });
    await waitFor(() => state.frames.includes(': connected'));
    return state;
  }

  const watcher = await listen(sameCommunity);
  const unrelated = await listen(otherCommunity);
  const changedAt = performance.now();
  const written = await call(
    '/action',
    operator,
    {
      type: 'CREATE_REQUEST',
      payload: {
        population: 2,
        situation: 'Caso de ensayo de actualizaciones',
        justification: 'Necesidad de prueba independiente',
        duplicateReason: 'Ensayo de notificación entre dos sesiones',
        lines: [{ productId: 'agua', quantity: 1 }],
      },
    },
    randomUUID(),
  );
  const result = await written.json();
  assert.equal(written.status, 200, result.message ?? result.error);
  await waitFor(() => watcher.frames.includes('event: workspace\ndata: {}'));
  t.diagnostic(
    `Aviso observado ${Math.round(performance.now() - changedAt)} ms desde el inicio del envío.`,
  );
  const visible = await call(`/workspace?screen=${screen}`, sameCommunity);
  assert.equal(visible.status, 200);
  assert.ok((await visible.json()).requests.some((row) => row.id === result.id));

  const logout = await call('/logout', sameCommunity, {});
  assert.equal(logout.status, 200);
  await logout.json();
  await waitFor(() => watcher.closed);
  assert.equal(watcher.error, undefined);
  assert.equal(unrelated.error, undefined);
  assert.equal(unrelated.closed, false);
  assert.ok(
    unrelated.frames.every((frame) => frame.startsWith(':')),
    'La comunidad ajena sólo recibió comentarios de conexión.',
  );
});
