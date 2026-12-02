import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer, request as httpRequest } from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import ts from 'typescript';
import { openStore } from '../apps/api/src/database.mjs';
import {
  inspectDatabase,
  restoreDatabase,
  writeBackupManifest,
} from '../apps/api/src/recovery.mjs';
import { execute } from '../apps/api/src/model.mjs';
import { passwordRecord } from '../apps/api/src/auth.mjs';
import { operationState } from '../apps/api/src/provision.mjs';
import { createSeed } from '../apps/api/src/seed.mjs';
import { startMaintenance } from '../apps/api/src/maintenance.mjs';

const temporary = () => mkdtempSync(join(tmpdir(), 'alivia-stage1-'));
const stockInput = { productId: 'frazada', quantity: 1, warehouseId: 'acopio-amanecer' };

test('respaldo con manifiesto, restauración verificada y protección de destino existente', async () => {
  const dir = temporary(),
    store = openStore(dir);
  try {
    store.update((d) =>
      execute(
        d,
        d.users.find((u) => u.entityId === 'ong-amanecer'),
        'ADD_STOCK',
        stockInput,
      ),
    );
    const snapshot = join(dir, 'snapshot.sqlite');
    await store.backup(snapshot);
    writeBackupManifest(snapshot);
    const restoredDir = temporary(),
      target = await restoreDatabase(snapshot, restoredDir);
    assert.equal(inspectDatabase(target).ok, true);
    const restored = openStore(restoredDir);
    try {
      assert.deepEqual(restored.read(), store.read());
    } finally {
      restored.close();
    }
    const bytes = readFileSync(target);
    await assert.rejects(restoreDatabase(snapshot, restoredDir), /no se sobrescriben/);
    assert.deepEqual(readFileSync(target), bytes);
    const manifest = JSON.parse(readFileSync(`${snapshot}.manifest.json`));
    manifest.sha256 = 'alterado';
    writeFileSync(`${snapshot}.manifest.json`, JSON.stringify(manifest));
    await assert.rejects(restoreDatabase(snapshot, temporary()), /suma de verificación/);
  } finally {
    store.close();
  }
});

test('migración conserva identidades, respalda v1 y permite relevo con historia', () => {
  const dir = temporary(),
    initial = openStore(dir),
    before = initial.read();
  initial.close();
  const raw = new DatabaseSync(join(dir, 'state.sqlite'));
  raw.exec(`PRAGMA foreign_keys = OFF; BEGIN IMMEDIATE;
    CREATE TABLE original_users (id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')), ordinal INTEGER NOT NULL,
      data TEXT NOT NULL CHECK(json_valid(data)), role TEXT GENERATED ALWAYS AS (json_extract(data, '$.role')) VIRTUAL NOT NULL,
      entity_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.entityId')) VIRTUAL,
      email TEXT GENERATED ALWAYS AS (json_extract(data, '$.email')) VIRTUAL NOT NULL UNIQUE, UNIQUE(role, entity_id)) STRICT;
    INSERT INTO original_users(id, ordinal, data) SELECT id, ordinal, data FROM users;
    DROP TABLE users; ALTER TABLE original_users RENAME TO users;
    DROP TABLE responderInvitations; DROP TABLE brigadeAdmissions; DROP TABLE brigadeMemberships; DROP TABLE supervisionAccesses; DROP TABLE loginAliases; DROP TABLE ngoMemberships; DROP TABLE ngoAdmissions; DROP TABLE ngoInvitations; DROP TABLE memberships; DROP TABLE admissions; DROP TABLE invitations; DROP TABLE centers;
    PRAGMA user_version = 1; COMMIT;`);
  raw.close();
  const originalBytes = readFileSync(join(dir, 'state.sqlite'));
  const manualBackup = join(dir, 'operator-v1.sqlite');
  const command = spawnSync(process.execPath, ['scripts/database-backup.mjs', manualBackup], {
    cwd: resolve('.'),
    env: { ...process.env, RETO21_DATA_DIR: dir },
  });
  assert.equal(command.status, 0, 'el comando de respaldo funciona sobre v1 sin migrarla');
  assert.deepEqual(readFileSync(join(dir, 'state.sqlite')), originalBytes);
  assert.equal(inspectDatabase(manualBackup).schemaVersion, 1);
  const migrated = openStore(dir);
  try {
    assert.deepEqual(migrated.read(), before);
    assert.equal(migrated.integrity().schemaVersion, 7);
    assert.ok(readdirSync(dir).some((f) => f.startsWith('before-schema-2-')));
    const user = before.users.find((u) => u.role === 'ONG');
    const replacement = migrated.replaceResponsible(
      user.id,
      {
        name: 'Persona de prueba',
        email: 'relevo@example.test',
        ...passwordRecord('Prueba-de-relevo-2026!'),
      },
      'operador-prueba',
      'Cambio de responsable',
    );
    const state = migrated.read();
    assert.equal(state.users.find((u) => u.id === user.id).active, false);
    assert.equal(state.users.find((u) => u.id === replacement.id).entityId, user.entityId);
    assert.deepEqual(state.audit.slice(0, before.audit.length), before.audit);
    assert.equal(state.users.filter((u) => u.active && u.entityId === user.entityId).length, 1);
  } finally {
    migrated.close();
  }
});

test('mantenimiento registra fallos de almacenamiento y vuelve a estado sano', async () => {
  let failing = true,
    changed = 0;
  const service = startMaintenance(
    {
      integrity() {
        if (failing) {
          const e = new Error('fallo de prueba');
          e.code = 'SQLITE_FULL';
          throw e;
        }
      },
    },
    {
      intervalMs: 999999,
      onMaintenance() {
        changed++;
      },
    },
  );
  try {
    await service.tick();
    assert.equal(service.status.failure.code, 'SQLITE_FULL');
    assert.equal(changed, 0);
    failing = false;
    await service.tick();
    assert.equal(service.status.failure, null);
    assert.equal(changed, 1);
  } finally {
    service.stop();
  }
});

test('identidad del comando persiste entre instancias de cliente y no permite sustituirlo', async () => {
  const source = readFileSync(
    new URL('../apps/web/src/command-recovery.ts', import.meta.url),
    'utf8',
  );
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const recovery = await import(
    `data:text/javascript;base64,${Buffer.from(js).toString('base64')}`
  );
  const entries = new Map(),
    storage = {
      getItem: (k) => entries.get(k) ?? null,
      setItem: (k, v) => entries.set(k, v),
      removeItem: (k) => entries.delete(k),
    };
  const first = await recovery.prepareCommand(storage, 'usuario-prueba', 'ADD_STOCK', stockInput);
  const afterReload = recovery.readPending(storage, 'usuario-prueba');
  assert.equal(afterReload.key, first.key);
  assert.equal(
    (await recovery.prepareCommand(storage, 'usuario-prueba', 'ADD_STOCK', stockInput)).key,
    first.key,
  );
  assert.equal(afterReload.payload, undefined);
  assert.match(afterReload.fingerprint, /^[a-f0-9]{64}$/);
  await assert.rejects(
    recovery.prepareCommand(storage, 'usuario-prueba', 'ADD_STOCK', { ...stockInput, quantity: 2 }),
    /pendiente/,
  );
  assert.equal(recovery.readPending(storage, 'otro-usuario'), null);
  recovery.clearPending(storage, 'usuario-prueba');
  assert.equal(recovery.readPending(storage, 'usuario-prueba'), null);
  const old = await recovery.prepareCommand(
    storage,
    'usuario-prueba',
    'ADD_STOCK',
    stockInput,
    [],
    'base-anterior',
  );
  assert.equal(recovery.readPending(storage, 'usuario-prueba', 'base-nueva'), null);
  const draft = 'alivia:draft:usuario-prueba:inventario',
    unrelated = 'alivia:draft:otra-persona:inventario';
  storage.setItem(draft, JSON.stringify({ value: 'borrador', savedAt: new Date(0).toISOString() }));
  storage.setItem(unrelated, 'otro borrador');
  const fresh = await recovery.prepareCommand(
    storage,
    'usuario-prueba',
    'ADD_STOCK',
    stockInput,
    [draft, unrelated],
    'base-nueva',
  );
  assert.notEqual(fresh.key, old.key);
  recovery.completePending(storage, 'usuario-prueba', fresh, 'base-nueva');
  assert.equal(recovery.readPending(storage, 'usuario-prueba', 'base-nueva'), null);
  assert.equal(recovery.readPending(storage, 'usuario-prueba', 'base-anterior').key, old.key);
  assert.equal(storage.getItem(draft), null);
  assert.equal(storage.getItem(unrelated), 'otro borrador');
});

test('la recuperación conserva el contexto y permite enviar en memoria si falla el almacenamiento', async () => {
  const source = readFileSync(
    new URL('../apps/web/src/command-recovery.ts', import.meta.url),
    'utf8',
  );
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const recovery = await import(
    `data:text/javascript;base64,${Buffer.from(js).toString('base64')}`
  );
  const denied = {
    getItem() {
      throw new Error('Acceso local bloqueado');
    },
    setItem() {
      throw new Error('Cuota agotada');
    },
    removeItem() {
      throw new Error('Acceso local bloqueado');
    },
  };
  const context = {
    workspace: 'COM:comunidad-a',
    emergency: 'sismo-1',
    screen: '/comuna/solicitudes/nueva?emergency=sismo-1',
  };
  const payload = { situation: 'Borrador de prueba' };
  const pending = await recovery.prepareCommand(
    denied,
    'persona',
    'CREATE_REQUEST',
    payload,
    [],
    'base',
    context,
  );
  assert.equal(pending.stored, false);
  assert.deepEqual(pending.context, context);
  assert.equal(
    (
      await recovery.prepareCommand(
        null,
        'persona',
        'CREATE_REQUEST',
        payload,
        [],
        'base',
        context,
        pending,
      )
    ).key,
    pending.key,
  );
  await assert.rejects(
    recovery.prepareCommand(
      null,
      'persona',
      'CREATE_REQUEST',
      payload,
      [],
      'base',
      { ...context, emergency: 'otra' },
      pending,
    ),
    /originales/,
  );
  assert.doesNotThrow(() => recovery.completePending(denied, 'persona', pending, 'base'));
});

test(
  'HTTP: respuesta perdida, nueva sesión, permisos, GET puro y revocación inmediata',
  { timeout: 30000 },
  async (t) => {
    const dir = temporary(),
      store = openStore(dir),
      pass = 'Prueba-personal-2026!';
    for (const user of store.read().users)
      store.configureAccount({
        userId: user.id,
        email: user.email.replace('@demo.local', '@example.test'),
        active: true,
        ...passwordRecord(pass),
      });
    store.close();
    const portServer = createServer();
    await new Promise((resolve) => portServer.listen(0, '127.0.0.1', resolve));
    const port = portServer.address().port;
    await new Promise((resolve) => portServer.close(resolve));
    const base = `http://127.0.0.1:${port}`;
    const child = spawn(process.execPath, ['apps/api/src/index.mjs'], {
      cwd: resolve('.'),
      env: {
        ...process.env,
        RETO21_DATA_DIR: dir,
        RETO21_MODE: 'operation',
        PORT: String(port),
        PUBLIC_ORIGIN: base,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    t.after(async () => {
      if (child.exitCode === null) {
        const exited = new Promise((resolve) => child.once('exit', resolve));
        child.kill('SIGTERM');
        await exited;
      }
    });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Arranque excedido')), 10000);
      child.stdout.on('data', (data) => {
        if (String(data).includes('Prototipo local:')) {
          clearTimeout(timer);
          resolve();
        }
      });
      child.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`Servidor terminó ${code}`));
      });
    });
    const login = async (email) => {
      const res = await fetch(`${base}/api/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: pass }),
      });
      assert.equal(res.status, 200);
      return res.headers.get('set-cookie').split(';')[0];
    };
    const cookie = await login('amanecer@example.test'),
      key = randomUUID();
    const command = { type: 'ADD_STOCK', payload: stockInput };
    const headers = { Cookie: cookie, 'Content-Type': 'application/json', 'X-Request-ID': key };
    const inspector = openStore(dir),
      before = inspector.read();
    // The proxy discards only the response after the upstream has committed.
    const proxy = createServer((incoming, outgoing) => {
      const upstream = httpRequest(`${base}/api/action`, { method: 'POST', headers }, (result) => {
        result.resume();
        result.on('end', () => outgoing.destroy());
      });
      upstream.on('error', () => outgoing.destroy());
      incoming.pipe(upstream);
    });
    await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve));
    try {
      await assert.rejects(
        fetch(`http://127.0.0.1:${proxy.address().port}`, {
          method: 'POST',
          headers,
          body: JSON.stringify(command),
        }),
      );
      const reloadedCookie = await login('amanecer@example.test');
      const recovered = await fetch(`${base}/api/commands/${key}`, {
        headers: { Cookie: reloadedCookie },
      });
      assert.equal(recovered.status, 200);
      const saved = await recovered.json();
      assert.ok(saved.result.id);
      assert.ok(saved.committedAt);
      const replay = await fetch(`${base}/api/action`, {
        method: 'POST',
        headers: { ...headers, Cookie: reloadedCookie },
        body: JSON.stringify(command),
      });
      assert.equal(replay.status, 200);
      assert.equal(inspector.read().lots.length, before.lots.length + 1);
      assert.match(inspector.read().commands[key].signature, /^sha256:[a-f0-9]{64}$/);
      const legacyKey = randomUUID();
      inspector.update((d) => {
        d.commands[legacyKey] = { ...d.commands[key], signature: JSON.stringify(command) };
      });
      const legacyReplay = await fetch(`${base}/api/action`, {
        method: 'POST',
        headers: { ...headers, Cookie: reloadedCookie, 'X-Request-ID': legacyKey },
        body: JSON.stringify(command),
      });
      assert.equal(legacyReplay.status, 200);
      assert.deepEqual(await legacyReplay.json(), saved.result);
      assert.equal(inspector.read().lots.length, before.lots.length + 1);
      const other = await login('puente@example.test');
      assert.equal(
        (await fetch(`${base}/api/commands/${key}`, { headers: { Cookie: other } })).status,
        404,
      );
      for (const payload of [
        {},
        { type: 'ADD_STOCK', payload: { ...stockInput, quantity: 'uno' } },
        { type: 'CREATE_REQUEST', payload: null },
      ]) {
        const response = await fetch(`${base}/api/action`, {
          method: 'POST',
          headers: { ...headers, 'X-Request-ID': randomUUID() },
          body: JSON.stringify(payload),
        });
        assert.ok([400, 403, 404, 422].includes(response.status));
      }
      writeFileSync(
        join(dir, 'scenario-event.json'),
        JSON.stringify({
          id: 'no-aplicar-en-get',
          type: 'EMERGENCIA_FINALIZADA',
          emergencyId: before.activeEmergencyId,
        }),
      );
      const snapshot = inspector.read();
      await fetch(`${base}/api/health`);
      await fetch(`${base}/api/state`, { headers: { Cookie: reloadedCookie } });
      assert.deepEqual(inspector.read(), snapshot);
      const user = snapshot.users.find((u) => u.entityId === 'ong-amanecer');
      inspector.revokeSessions(user.id, 'operador-prueba', 'Dispositivo extraviado');
      assert.equal(
        (await fetch(`${base}/api/state`, { headers: { Cookie: reloadedCookie } })).status,
        401,
      );
      const newCookie = await login('amanecer@example.test');
      inspector.replaceResponsible(
        user.id,
        { name: 'Nueva persona de prueba', email: 'nueva@example.test', ...passwordRecord(pass) },
        'operador-prueba',
        'Relevo institucional',
      );
      assert.equal(
        (await fetch(`${base}/api/state`, { headers: { Cookie: newCookie } })).status,
        401,
      );
      const replacement = await login('nueva@example.test');
      assert.equal(
        (await fetch(`${base}/api/state`, { headers: { Cookie: replacement } })).status,
        200,
      );
    } finally {
      inspector.close();
      await new Promise((resolve) => proxy.close(resolve));
    }
  },
);

test('aprovisionamiento operativo exige datos aportados y no copia escenarios o credenciales demo', () => {
  const syntheticCatalog = createSeed();
  syntheticCatalog.users[0].password = 'valor-ficticio-que-no-debe-importarse';
  const state = operationState(
    syntheticCatalog,
    'operador-de-prueba',
    'Datos sintéticos para prueba; nunca uso real',
  );
  assert.equal(state.simulatedOperations, false);
  assert.equal(state.requests.length, 0);
  assert.equal(state.lots.length, 0);
  assert.equal(state.emergencies.length, 0);
  assert.equal(state.graph.edges.length, 0);
  assert.ok(state.users.every((u) => !u.passwordHash && !u.salt && !u.password));
  assert.throws(() => operationState({}, 'operador', 'fuente'), /Catálogo requerido/);
  assert.throws(
    () =>
      operationState(
        { ...syntheticCatalog, communes: [{ ...syntheticCatalog.communes[0], position: null }] },
        'operador',
        'fuente',
      ),
    /coordenadas/,
  );
  const dir = temporary();
  writeFileSync(join(dir, 'state.json'), JSON.stringify(state));
  const store = openStore(dir, { allowCreate: false });
  try {
    assert.deepEqual(store.read(), state);
    assert.deepEqual(store.accounts(), []);
  } finally {
    store.close();
  }
  assert.throws(
    () => openStore(join(temporary(), 'no-provisionada'), { allowCreate: false }),
    /base provisionada/,
  );
});
