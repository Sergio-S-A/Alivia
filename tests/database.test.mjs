import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  statSync,
  copyFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { openStore } from '../apps/api/src/database.mjs';
import { createSeed } from '../apps/api/src/seed.mjs';
import { execute } from '../apps/api/src/model.mjs';
import { configuredUsers, passwordRecord, validPassword } from '../apps/api/src/auth.mjs';

const dirFor = () => mkdtempSync(join(tmpdir(), 'reto21-sqlite-'));
const stockInput = { productId: 'frazada', warehouseId: 'acopio-amanecer', quantity: 1, cap: null };

test('SQLite incorpora índices de consulta a bases v7 sin alterar sus registros', () => {
  const dir = dirFor();
  const original = openStore(dir);
  const expected = original.read();
  original.close();

  const raw = new DatabaseSync(join(dir, 'state.sqlite'));
  const indexes = ['assignments_request', 'dispatches_request', 'receipts_request'];
  try {
    for (const index of indexes) raw.exec(`DROP INDEX ${index}`);
    assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 7);
  } finally {
    raw.close();
  }

  const reopened = openStore(dir);
  try {
    assert.deepEqual(reopened.read(), expected);
    assert.deepEqual(reopened.integrity(), { ok: true, schemaVersion: 7 });
    const inspection = new DatabaseSync(reopened.path, { readOnly: true });
    try {
      const indexColumn = inspection.prepare('SELECT name FROM pragma_index_info(?)');
      for (const index of indexes) assert.equal(indexColumn.get(index)?.name, 'request_id');
    } finally {
      inspection.close();
    }
  } finally {
    reopened.close();
  }
});

test('SQLite conserva la versión geográfica entre consultas y detecta cambios de otra conexión', () => {
  const dir = dirFor(),
    first = openStore(dir),
    second = openStore(dir);
  try {
    const original = first.geographyRevision();
    first.update((state) => state.inventoryRevision++);
    assert.equal(first.geographyRevision(), original);

    second.update((state) => {
      state.geographyVersion = 'geografía de prueba';
    });
    const updated = first.geographyRevision();
    assert.notEqual(updated, original);
    assert.equal(first.geographyRevision(), updated);
    assert.equal(first.geographyRevision(), second.geographyRevision());
  } finally {
    second.close();
    first.close();
  }
});

test('SQLite importa el JSON una vez, preserva todos los registros y verifica el respaldo privado', () => {
  const dir = dirFor(),
    initial = createSeed(),
    legacy = JSON.stringify(initial);
  writeFileSync(join(dir, 'state.json'), legacy);
  const store = openStore(dir);
  try {
    assert.deepEqual(store.read(), initial);
    const copy = readdirSync(dir).find((name) => name.startsWith('before-sqlite-'));
    assert.equal(readFileSync(join(dir, copy), 'utf8'), legacy);
    assert.equal(statSync(join(dir, copy)).mode & 0o777, 0o600);
    assert.equal(statSync(store.path).mode & 0o777, 0o600);
    store.update((d) =>
      execute(
        d,
        d.users.find((u) => u.role === 'ONG'),
        'ADD_STOCK',
        stockInput,
      ),
    );
  } finally {
    store.close();
  }
  writeFileSync(join(dir, 'state.json'), legacy);
  const reopened = openStore(dir);
  try {
    assert.equal(reopened.read().lots.length, initial.lots.length + 1);
    assert.equal(readdirSync(dir).filter((name) => name.startsWith('before-sqlite-')).length, 1);
    assert.equal(readFileSync(join(dir, 'state.json'), 'utf8'), legacy);
    const raw = new DatabaseSync(reopened.path, { readOnly: true });
    try {
      assert.equal(raw.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
      assert.deepEqual(raw.prepare('PRAGMA foreign_key_check').all(), []);
      assert.equal(raw.prepare('SELECT count(*) AS n FROM lots').get().n, initial.lots.length + 1);
      assert.equal(
        raw.prepare("SELECT count(*) AS n FROM settings WHERE key = 'graph'").get().n,
        0,
        'las vías precargadas se leen del catálogo JSON',
      );
    } finally {
      raw.close();
    }
  } finally {
    reopened.close();
  }
});

test('SQLite no sustituye un archivo inválido por un escenario nuevo', () => {
  const dir = dirFor(),
    legacy = '{archivo incompleto';
  writeFileSync(join(dir, 'state.json'), legacy);
  assert.throws(() => openStore(dir));
  assert.equal(readFileSync(join(dir, 'state.json'), 'utf8'), legacy);
  const raw = new DatabaseSync(join(dir, 'state.sqlite'), { readOnly: true });
  try {
    assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 0);
  } finally {
    raw.close();
  }
});

test('SQLite revierte inventario, bitácora y reintentos juntos ante un fallo', () => {
  const store = openStore(dirFor());
  try {
    const initial = store.read();
    assert.throws(
      () =>
        store.update((d) => {
          execute(
            d,
            d.users.find((u) => u.role === 'ONG'),
            'ADD_STOCK',
            stockInput,
          );
          d.commands['fallo-simulado'] = { userId: d.users[0].id, signature: 'prueba', result: {} };
          throw new Error('Fallo antes de confirmar');
        }),
      /Fallo antes de confirmar/,
    );
    assert.deepEqual(store.read(), initial);
    assert.throws(
      () =>
        store.update((d) => {
          execute(
            d,
            d.users.find((u) => u.role === 'ONG'),
            'ADD_STOCK',
            stockInput,
          );
          d.lots.at(-1).warehouseId = 'almacen-inexistente';
        }),
      /Lote con producto, organización u origen inválido/,
    );
    assert.deepEqual(store.read(), initial, 'la validación de origen revierte todas las tablas');
    assert.throws(
      () =>
        store.update((d) => {
          execute(
            d,
            d.users.find((u) => u.role === 'ONG'),
            'ADD_STOCK',
            stockInput,
          );
          d.commands['referencia-invalida'] = {
            userId: 'usuario-inexistente',
            signature: 'prueba',
            result: {},
          };
        }),
      /FOREIGN KEY/,
    );
    assert.deepEqual(
      store.read(),
      initial,
      'un fallo SQL después de insertar revierte inventario, propuestas y auditoría',
    );
  } finally {
    store.close();
  }
});

test('SQLite impide cantidades negativas, reservas superiores al stock y referencias inexistentes', () => {
  const store = openStore(dirFor()),
    initial = store.read();
  const raw = new DatabaseSync(store.path);
  try {
    raw.exec('PRAGMA foreign_keys = ON');
    assert.throws(
      () =>
        raw
          .prepare("UPDATE lots SET data = json_set(data, '$.physical', -1) WHERE id = ?")
          .run(initial.lots[0].id),
      /CHECK/,
    );
    assert.throws(
      () =>
        raw
          .prepare("UPDATE lots SET data = json_set(data, '$.reserved', 999999) WHERE id = ?")
          .run(initial.lots[0].id),
      /CHECK/,
    );
    assert.throws(
      () =>
        raw
          .prepare("UPDATE lots SET data = json_set(data, '$.physical', 2.5) WHERE id = ?")
          .run(initial.lots[0].id),
      /CHECK|INTEGER/,
    );
    assert.throws(
      () =>
        raw
          .prepare(
            "UPDATE requests SET data = json_set(data, '$.communeId', 'inexistente') WHERE id = ?",
          )
          .run(initial.requests[0].id),
      /FOREIGN KEY/,
    );
    assert.deepEqual(store.read(), initial);
  } finally {
    raw.close();
    store.close();
  }
});

test('SQLite conserva cuentas propias y sus vínculos, impide correos duplicados y mantiene hashes', () => {
  const dir = dirFor(),
    store = openStore(dir);
  const user = store.read().users.find((u) => u.role === 'ONG');
  const record = {
    userId: user.id,
    email: 'responsable@prueba.test',
    active: true,
    ...passwordRecord('Credencial-de-prueba-2026!'),
  };
  store.configureAccount(record);
  assert.throws(
    () =>
      store.configureAccount({
        ...record,
        userId: store.read().users.find((u) => u.role === 'COM').id,
      }),
    /inválida/,
  );
  store.close();
  const reopened = openStore(dir);
  try {
    const users = configuredUsers(reopened.accounts(), reopened.read().users);
    assert.equal(users.filter((u) => u.active).length, 1);
    const own = users.find((u) => u.id === user.id);
    assert.equal(own.entityId, user.entityId);
    assert.equal(own.role, 'ONG');
    assert.equal(validPassword(own, 'Credencial-de-prueba-2026!'), true);
    assert.equal(validPassword(own, 'Demo2026!'), false);
  } finally {
    reopened.close();
  }
});

test('SQLite respalda una base activa con WAL y restaura datos y credenciales en otra carpeta', async () => {
  const dir = dirFor(),
    store = openStore(dir);
  try {
    store.update((d) =>
      execute(
        d,
        d.users.find((u) => u.role === 'ONG'),
        'ADD_STOCK',
        stockInput,
      ),
    );
    const account = {
      userId: store.read().users[0].id,
      email: 'comuna@prueba.test',
      active: true,
      ...passwordRecord('Credencial-de-prueba-2026!'),
    };
    store.configureAccount(account);
    const state = store.read(),
      path = join(dir, 'snapshot.sqlite');
    await store.backup(path);
    const bytes = readFileSync(path);
    await assert.rejects(store.backup(path), /EEXIST/);
    assert.deepEqual(readFileSync(path), bytes, 'no sobrescribe un respaldo existente');
    store.update((d) =>
      execute(
        d,
        d.users.find((u) => u.role === 'ONG'),
        'ADD_STOCK',
        stockInput,
      ),
    );
    const restoredDir = dirFor();
    copyFileSync(path, join(restoredDir, 'state.sqlite'));
    const restored = openStore(restoredDir);
    try {
      assert.deepEqual(restored.read(), state);
      assert.deepEqual(restored.accounts(), [account]);
    } finally {
      restored.close();
    }
  } finally {
    store.close();
  }
});

test('SQLite revierte una escritura interrumpida y conserva el último estado confirmado', async () => {
  const dir = dirFor(),
    store = openStore(dir),
    initial = store.read(),
    path = store.path;
  store.close();
  const program = `import {DatabaseSync} from 'node:sqlite'; const db=new DatabaseSync(process.argv[1]); db.exec('BEGIN IMMEDIATE'); db.prepare("UPDATE lots SET data=json_set(data, '$.physical', 999) WHERE id=?").run(process.argv[2]); process.exit(7);`;
  const child = spawn(
    process.execPath,
    ['--input-type=module', '-e', program, path, initial.lots[0].id],
    { stdio: 'ignore' },
  );
  const exit = await new Promise((resolve, reject) => {
    child.once('exit', resolve);
    child.once('error', reject);
  });
  assert.equal(exit, 7);
  const restored = openStore(dir);
  try {
    assert.deepEqual(restored.read(), initial);
  } finally {
    restored.close();
  }
});

test(
  'SQLite dos escritores no reservan 160 unidades cuando solo hay 100 disponibles',
  { timeout: 20000 },
  async () => {
    const dir = dirFor(),
      store = openStore(dir);
    store.update((d) => {
      d.lots.forEach((l) => {
        l.physical = 0;
        l.reserved = 0;
      });
      for (const key of [
        'requests',
        'proposals',
        'assignments',
        'dispatches',
        'receipts',
        'reports',
        'audit',
        'processedEvents',
      ])
        d[key] = [];
      d.responses = {};
      d.commands = {};
      d.inventoryRevision = 0;
      const ngo = d.users.find((u) => u.role === 'ONG'),
        com = d.users.find((u) => u.entityId === 'catacaos');
      d.lots.find((l) => l.ngoId === ngo.entityId && l.productId === 'kit-alimentario').physical =
        100;
      for (let i = 0; i < 2; i++)
        execute(d, com, 'CREATE_REQUEST', {
          population: 100,
          situation: 'Prueba aislada',
          justification: 'Concurrencia',
          duplicateReason: 'Segundo caso independiente de concurrencia',
          lines: [{ productId: 'kit-alimentario', quantity: 80 }],
        });
    });
    const requests = store.read().requests;
    assert.equal(requests.length, 2);
    const databaseModule = new URL('../apps/api/src/database.mjs', import.meta.url).href;
    const modelModule = new URL('../apps/api/src/model.mjs', import.meta.url).href;
    const program = `import {openStore} from ${JSON.stringify(databaseModule)}; import {execute} from ${JSON.stringify(modelModule)};
        const s=openStore(process.argv[1]); process.send('ready');
        process.once('message', () => { let status=200; try { s.update(d => { const request=d.requests.find(r=>r.id===process.argv[2]); const user=d.users.find(u=>u.entityId==='ong-amanecer'); return execute(d,user,'COMMIT_SUPPORT',{id:request.id,version:request.version,warehouseId:'acopio-amanecer',lines:request.lines}); }); } catch(e) { status=e.status??500; } s.close(); process.send({status}); process.disconnect(); });`;
    const children = requests.map((r) =>
      spawn(process.execPath, ['--input-type=module', '-e', program, dir, r.id], {
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      }),
    );
    try {
      await Promise.all(
        children.map(
          (child) =>
            new Promise((resolve, reject) => {
              child.once('message', resolve);
              child.once('error', reject);
              child.once('exit', (code) => reject(new Error(`Escritor terminó: ${code}`)));
            }),
        ),
      );
      const results = children.map(
        (child) =>
          new Promise((resolve, reject) => {
            child.once('message', resolve);
            child.once('error', reject);
            child.once('exit', (code) =>
              reject(new Error(`Escritor terminó sin resultado: ${code}`)),
            );
          }),
      );
      children.forEach((child) => child.send('reserve'));
      const statuses = (await Promise.all(results)).map((r) => r.status).sort();
      assert.deepEqual(statuses, [200, 409]);
      assert.equal(
        store.read().lots.reduce((sum, lot) => sum + lot.reserved, 0),
        80,
      );
      assert.equal(store.read().assignments.length, 1);
    } finally {
      for (const child of children) if (child.exitCode === null) child.kill('SIGTERM');
      store.close();
    }
  },
);

test(
  'SQLite dos ONG concurrentes no comprometen 160 para una necesidad de 100',
  { timeout: 20000 },
  async () => {
    const dir = dirFor(),
      store = openStore(dir);
    store.update((d) => {
      d.lots.forEach((l) => {
        l.physical = 0;
        l.reserved = 0;
      });
      for (const key of [
        'requests',
        'proposals',
        'assignments',
        'dispatches',
        'receipts',
        'reports',
        'audit',
        'processedEvents',
      ])
        d[key] = [];
      d.responses = {};
      d.commands = {};
      d.caps = {};
      d.inventoryRevision = 0;
      for (const ngo of ['ong-amanecer', 'ong-puente'])
        d.lots.find((l) => l.ngoId === ngo && l.productId === 'kit-alimentario').physical = 100;
      execute(
        d,
        d.users.find((u) => u.entityId === 'catacaos'),
        'CREATE_REQUEST',
        {
          population: 100,
          situation: 'Prueba aislada entre ONG',
          justification: 'Concurrencia sobre una misma necesidad',
          lines: [{ productId: 'kit-alimentario', quantity: 100 }],
        },
      );
    });
    const [request] = store.read().requests;
    assert.ok(request);
    const program = `import {openStore} from ${JSON.stringify(new URL('../apps/api/src/database.mjs', import.meta.url).href)};
      import {execute} from ${JSON.stringify(new URL('../apps/api/src/model.mjs', import.meta.url).href)};
      const store=openStore(process.argv[1]); process.send('ready');
      process.once('message',()=>{let status=200;try{store.update(d=>{const request=d.requests.find(r=>r.id===process.argv[2]); const user=d.users.find(u=>u.entityId===process.argv[3]);
        return execute(d,user,'COMMIT_SUPPORT',{id:request.id,version:request.version,warehouseId:d.warehouses.find(w=>w.ngoId===user.entityId).id,lines:[{productId:'kit-alimentario',quantity:80}]});});}
        catch(e){status=e.status??500;}store.close();process.send({status});process.disconnect();});`;
    const children = ['ong-amanecer', 'ong-puente'].map((ngoId) =>
      spawn(process.execPath, ['--input-type=module', '-e', program, dir, request.id, ngoId], {
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      }),
    );
    try {
      await Promise.all(
        children.map(
          (child) =>
            new Promise((resolve, reject) => {
              child.once('message', resolve);
              child.once('error', reject);
              child.once('exit', (code) => reject(new Error(`Escritor terminó ${code}`)));
            }),
        ),
      );
      const results = children.map(
        (child) =>
          new Promise((resolve, reject) => {
            child.once('message', resolve);
            child.once('error', reject);
          }),
      );
      children.forEach((child) => child.send('approve'));
      assert.deepEqual((await Promise.all(results)).map((r) => r.status).sort(), [200, 409]);
      assert.equal(store.read().assignments.length, 1);
      assert.equal(
        store.read().lots.reduce((total, l) => total + l.reserved, 0),
        80,
      );
    } finally {
      for (const child of children) if (child.exitCode === null) child.kill('SIGTERM');
      store.close();
    }
  },
);
