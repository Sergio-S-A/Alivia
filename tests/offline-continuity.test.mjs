import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import {
  draftStorageKey,
  draftRetentionMs,
  hasPendingDraft,
  readStoredDraft,
  retireStoredDraft,
} from '../apps/web/src/draft-storage.ts';

function stored() {
  const entries = new Map();
  return {
    get length() {
      return entries.size;
    },
    key: (index) => [...entries.keys()][index] ?? null,
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: (key) => entries.delete(key),
  };
}
const draft = draftStorageKey('persona:request:origen');
const migrated = draftStorageKey('persona:request:base:evento');
const at = Date.parse('2026-12-01T12:00:00.000Z');
const rawDraft = JSON.stringify({ value: { qty: 2 }, savedAt: new Date(at).toISOString() });

test('la caducidad protege los borradores asociados con un envío incierto', () => {
  const storage = stored();
  storage.setItem(draft, rawDraft);
  const expiredAt = at + draftRetentionMs;
  assert.equal(readStoredDraft(storage, 'persona', draft, expiredAt).status, 'expired');
  storage.setItem('alivia:pending-command:otra:base', JSON.stringify({ draftKeys: [draft] }));
  assert.equal(hasPendingDraft(storage, 'persona', draft), false);
  storage.setItem('alivia:pending-command:persona:base', JSON.stringify({ draftKeys: [draft] }));
  assert.equal(readStoredDraft(storage, 'persona', draft, expiredAt).status, 'ready');
  retireStoredDraft(storage, 'persona', draft, rawDraft);
  assert.equal(storage.getItem(draft), rawDraft);
  storage.removeItem('alivia:pending-command:persona:base');
  retireStoredDraft(storage, 'persona', draft, rawDraft);
  assert.equal(storage.getItem(draft), null);
});

test('migrar un borrador conserva el original ante almacenamiento lleno o cambios concurrentes', () => {
  const storage = stored();
  storage.setItem(draft, rawDraft);
  const reload = {
    ...storage,
    key: storage.key,
    setItem: () => {
      throw new Error('storage quota');
    },
  };
  assert.throws(() => retireStoredDraft(reload, 'persona', draft, rawDraft, migrated), /quota/);
  assert.equal(storage.getItem(draft), rawDraft);
  storage.setItem(migrated, 'borrador nuevo');
  retireStoredDraft(storage, 'persona', draft, rawDraft, migrated);
  assert.equal(storage.getItem(draft), rawDraft);
  assert.equal(storage.getItem(migrated), 'borrador nuevo');
  storage.removeItem(migrated);
  retireStoredDraft(storage, 'persona', draft, rawDraft, migrated);
  assert.equal(storage.getItem(draft), null);
  assert.equal(storage.getItem(migrated), rawDraft);
});

test('el worker conserva un único documento público y deja fuera API, mapas y mutaciones', async () => {
  const registered = new Map(),
    precached = [],
    removed = [];
  const origin = 'https://alivia.test';
  const publicFallback = 'Documento público de continuidad';
  let connected = true;
  const worker = readFileSync(
    new URL('../apps/web/public/alivia-offline-worker.js', import.meta.url),
    'utf8',
  );
  runInNewContext(worker, {
    self: {
      location: { origin },
      addEventListener: (event, fn) => registered.set(event, fn),
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
    },
    caches: {
      open: async () => ({
        add: async (request) => precached.push([request.url, request.credentials]),
        match: async (path) =>
          path === origin + '/alivia-sin-conexion.html' ? new Response(publicFallback) : undefined,
      }),
      keys: async () => ['alivia-continuidad-v1', 'alivia-continuidad-anterior', 'otro-cache'],
      delete: async (name) => removed.push(name),
    },
    Response,
    Request,
    URL,
    fetch: async () => {
      if (!connected) throw new TypeError('Sin conexión');
      return new Response('Respuesta de red', { status: 503 });
    },
  });
  async function lifecycle(name) {
    let pending;
    registered.get(name)({
      waitUntil: (value) => {
        pending = value;
      },
    });
    await pending;
  }
  await lifecycle('install');
  await lifecycle('activate');
  assert.deepEqual(precached, [[origin + '/alivia-sin-conexion.html', 'omit']]);
  assert.deepEqual(removed, ['alivia-continuidad-anterior']);

  function emit(path, method = 'GET', mode = 'navigate') {
    let response;
    registered.get('fetch')({
      request: { url: new URL(path, origin).href, method, mode },
      respondWith: (value) => {
        response = value;
      },
    });
    return response;
  }
  const navigation = '/comuna/solicitudes/una?n=1';
  assert.equal((await emit(navigation)).status, 503);
  connected = false;
  assert.equal(await (await emit(navigation)).text(), publicFallback);
  assert.equal(emit('/api/workspace'), undefined);
  assert.equal(emit('/api/action', 'POST'), undefined);
  assert.equal(emit('/piura-districts.geojson', 'GET', 'cors'), undefined);
  assert.equal(emit('https://mapa.test/tesela.png'), undefined);
});
