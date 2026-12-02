import { DatabaseSync, backup } from 'node:sqlite';
import {
  existsSync,
  mkdirSync,
  openSync,
  closeSync,
  chmodSync,
  readFileSync,
  readSync,
  writeFileSync,
} from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { readPersistedState } from './database.mjs';
import { validateState } from './model.mjs';

export function backupChecksum(path) {
  const hash = createHash('sha256');
  const block = Buffer.allocUnsafe(1024 * 1024);
  const file = openSync(path, 'r');
  try {
    for (let length; (length = readSync(file, block, 0, block.length, null)) > 0;) {
      hash.update(block.subarray(0, length));
    }
  } finally {
    closeSync(file);
  }
  return hash.digest('hex');
}

export function inspectDatabase(path) {
  const db = new DatabaseSync(resolve(path), { readOnly: true });
  try {
    db.exec('BEGIN DEFERRED');
    const version = db.prepare('PRAGMA user_version').get().user_version;
    if (
      ![1, 2, 3, 4, 5, 6, 7].includes(version) ||
      db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
      db.prepare('PRAGMA foreign_key_check').all().length
    )
      throw new Error('Base incompatible o con integridad inválida.');
    if (db.prepare("SELECT value FROM store_meta WHERE key = 'initialized'").get()?.value !== '1')
      throw new Error('Base incompleta.');
    validateState(readPersistedState((sql) => db.prepare(sql)));
    return {
      ok: true,
      schemaVersion: version,
      requests: db.prepare('SELECT count(*) AS n FROM requests').get().n,
      events: db.prepare('SELECT count(*) AS n FROM audit').get().n,
    };
  } finally {
    db.exec('ROLLBACK');
    db.close();
  }
}

export function writeBackupManifest(path) {
  const manifest = {
    createdAt: new Date().toISOString(),
    sha256: backupChecksum(path),
    ...inspectDatabase(path),
  };
  writeFileSync(`${path}.manifest.json`, JSON.stringify(manifest, null, 2), {
    flag: 'wx',
    mode: 0o600,
  });
  return manifest;
}

export async function createVerifiedBackup(source, destination) {
  source = resolve(source);
  destination = resolve(destination);
  inspectDatabase(source);
  mkdirSync(dirname(destination), { recursive: true, mode: 0o700 });
  closeSync(openSync(destination, 'wx', 0o600));
  const db = new DatabaseSync(source, { readOnly: true });
  try {
    await backup(db, destination);
  } finally {
    db.close();
  }
  chmodSync(destination, 0o600);
  writeBackupManifest(destination);
  return destination;
}

export async function restoreDatabase(source, targetDirectory) {
  source = resolve(source);
  const target = join(resolve(targetDirectory), 'state.sqlite');
  if (
    [target, `${target}-wal`, `${target}-shm`, join(dirname(target), 'state.json')].some(existsSync)
  )
    throw new Error('Restaura en una carpeta nueva; no se sobrescriben datos existentes.');
  inspectDatabase(source);
  if (existsSync(`${source}.manifest.json`)) {
    const manifest = JSON.parse(readFileSync(`${source}.manifest.json`, 'utf8'));
    if (manifest.sha256 !== backupChecksum(source))
      throw new Error('El respaldo no coincide con su suma de verificación.');
  }
  mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
  closeSync(openSync(target, 'wx', 0o600));
  const db = new DatabaseSync(source, { readOnly: true });
  try {
    await backup(db, target);
  } finally {
    db.close();
  }
  chmodSync(target, 0o600);
  inspectDatabase(target);
  return target;
}
