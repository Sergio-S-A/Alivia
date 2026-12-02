import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { readPersistedState } from '../../src/database.mjs';
import { DomainError, validateState } from '../../src/model.mjs';
import { backupChecksum } from '../../src/recovery.mjs';

export class ImportError extends Error {}
export const byId = (rows) => new Map(rows.map((row) => [row.id, row]));
export const by = (rows, field) => Map.groupBy(rows, (row) => row[field]);

export function readSnapshot(path) {
  const manifest = JSON.parse(readFileSync(path + '.manifest.json', 'utf8'));
  const sha256 = backupChecksum(path);
  if (manifest.sha256 !== sha256)
    throw new ImportError('La huella del respaldo no coincide con su manifiesto.');
  if ((statSync(path + '-wal', { throwIfNoEntry: false })?.size ?? 0) > 0)
    throw new ImportError(
      'Usa un respaldo SQLite independiente, sin cambios pendientes en el WAL.',
    );
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec('PRAGMA query_only = ON; BEGIN;');
    const schema = db.prepare('PRAGMA user_version').get().user_version;
    if (schema !== 7)
      throw new ImportError(
        'Se requiere un respaldo SQLite de esquema 7. Actualiza una copia con Alivía y vuelve a respaldarla.',
      );
    if (
      db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
      db.prepare('PRAGMA foreign_key_check').all().length ||
      db.prepare("SELECT value FROM store_meta WHERE key='initialized'").get()?.value !== '1'
    )
      throw new ImportError('El respaldo SQLite no supera el control de integridad.');
    const state = readPersistedState((sql) => db.prepare(sql));
    if (state.accessRetiredAt)
      throw new ImportError('El respaldo pertenece a una instalación con los accesos retirados.');
    try {
      validateState(state);
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      throw new ImportError(
        'El respaldo no cumple las reglas de integridad de la aplicación SQLite.',
      );
    }
    const credentials = db
      .prepare('SELECT user_id,salt,password_hash,active FROM credentials ORDER BY user_id')
      .all();
    if (backupChecksum(path) !== sha256)
      throw new ImportError('El respaldo cambió mientras se leía.');
    return { sha256, state, credentials };
  } finally {
    db.close();
  }
}

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function mappedId(collection, id) {
  if (typeof id !== 'string' || !id)
    throw new ImportError('Falta una referencia en ' + collection + '.');
  if (uuid.test(id)) return id.toLowerCase();
  const hash = createHash('sha256')
    .update(JSON.stringify(['alivia-sqlite', collection, id]))
    .digest('hex');
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    '5' + hash.slice(13, 16),
    'a' + hash.slice(17, 20),
    hash.slice(20, 32),
  ].join('-');
}

export function invalid(collection, id, reason) {
  throw new ImportError(collection + ' ' + mappedId(collection, id) + ' · ' + reason);
}

const protectedField =
  /^(?:password(?:Hash)?|salt|token(?:Hash)?|invitationToken|shareToken|secret|cookie|dataUrl|sessionToken|recoveryCode)$/i;

export function archiveData(value) {
  if (Array.isArray(value)) return value.map(archiveData);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(
          ([key, item]) =>
            !protectedField.test(key) &&
            !(typeof item === 'string' && /^data:[^,]+;base64,/i.test(item)),
        )
        .map(([key, item]) => [key, archiveData(item)]),
    );
  }
  return value;
}
