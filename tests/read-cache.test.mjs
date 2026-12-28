import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const compile = (source) =>
  'data:text/javascript;base64,' +
  Buffer.from(
    ts.transpile(source, { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }),
  ).toString('base64');
const api = compile(readFileSync(new URL('../apps/web/src/api.ts', import.meta.url), 'utf8'));
const { cachedRead, peekReadCache, clearReadCache, invalidateWorkspace } = await import(
  compile(
    readFileSync(new URL('../apps/web/src/read-cache.ts', import.meta.url), 'utf8').replace(
      "'./api'",
      JSON.stringify(api),
    ),
  )
);

test('cliente reutiliza 304, agrupa consultas y descarta caché de respuestas anteriores a una operación', async () => {
  const original = globalThis.fetch;
  let calls = 0,
    finish;
  try {
    clearReadCache();
    globalThis.fetch = async () => {
      calls++;
      return new Response('{"version":1}', { headers: { ETag: '"one"' } });
    };
    const first = await cachedRead('/api/workspace?screen=home');
    globalThis.fetch = async (_, options) => {
      calls++;
      assert.equal(options.headers['If-None-Match'], '"one"');
      return new Response(null, { status: 304 });
    };
    assert.equal(await cachedRead('/api/workspace?screen=home'), first);
    assert.equal(calls, 2);
    clearReadCache();
    globalThis.fetch = () => {
      calls++;
      return new Promise((resolve) => {
        finish = resolve;
      });
    };
    const old = cachedRead('/api/workspace?screen=home'),
      same = cachedRead('/api/workspace?screen=home');
    assert.equal(calls, 3);
    invalidateWorkspace();
    globalThis.fetch = async () => new Response('{"version":2}', { headers: { ETag: '"two"' } });
    const fresh = await cachedRead('/api/workspace?screen=home');
    assert.equal(fresh.version, 2);
    finish(new Response('{"version":1}', { headers: { ETag: '"one"' } }));
    assert.deepEqual(await old, await same);
    globalThis.fetch = async (_, options) => {
      assert.equal(options.headers['If-None-Match'], '"two"');
      return new Response(null, { status: 304 });
    };
    assert.equal(await cachedRead('/api/workspace?screen=home'), fresh);
    clearReadCache();
    globalThis.fetch = async (_, options) => {
      assert.equal(options.headers['If-None-Match'], undefined);
      return new Response('{"error":"Sesión vencida"}', { status: 401 });
    };
    await assert.rejects(cachedRead('/api/workspace?screen=home'), (error) => error.status === 401);
  } finally {
    clearReadCache();
    globalThis.fetch = original;
  }
});

test('mover el mapa cancela la consulta anterior sin bloquear la siguiente', async () => {
  const original = globalThis.fetch;
  const abort = new AbortController();
  let calls = 0;
  try {
    clearReadCache();
    globalThis.fetch = (_, options) => {
      calls++;
      return new Promise((resolve, reject) =>
        options.signal.addEventListener(
          'abort',
          () => reject(new DOMException('Aborted', 'AbortError')),
          { once: true },
        ),
      );
    };
    const old = cachedRead('/api/geography/flood-2017?bbox=test', 600000, abort.signal);
    abort.abort();
    globalThis.fetch = async () => {
      calls++;
      return new Response('{"viewport":"new"}');
    };
    const next = await cachedRead(
      '/api/geography/flood-2017?bbox=test',
      600000,
      new AbortController().signal,
    );
    await assert.rejects(old, (error) => error.name === 'AbortError');
    assert.equal(next.viewport, 'new');
    assert.equal(calls, 2);
  } finally {
    clearReadCache();
    globalThis.fetch = original;
  }
});

test('peekReadCache lee snapshot en memoria y cachedRead propaga priority low en segundo plano', async () => {
  const original = globalThis.fetch;
  let seenPriority;
  try {
    clearReadCache();
    assert.equal(peekReadCache('/api/workspace?screen=%2Fcomuna%2Fdashboard'), undefined);
    globalThis.fetch = async (_, options) => {
      seenPriority = options.priority;
      return new Response('{"ok":true}', { headers: { ETag: '"p1"' } });
    };
    const data = await cachedRead('/api/workspace?screen=%2Fcomuna%2Fdashboard', 0, undefined, {
      priority: 'low',
    });
    assert.equal(seenPriority, 'low');
    assert.deepEqual(peekReadCache('/api/workspace?screen=%2Fcomuna%2Fdashboard'), data);
    invalidateWorkspace();
    assert.equal(peekReadCache('/api/workspace?screen=%2Fcomuna%2Fdashboard'), undefined);
  } finally {
    clearReadCache();
    globalThis.fetch = original;
  }
});
