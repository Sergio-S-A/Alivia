import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { cleanUsernameState } from './clean-start.mjs';
import { openStore, readPersistedState } from './database.mjs';
import { createVerifiedBackup, restoreDatabase, inspectDatabase } from './recovery.mjs';
import { normalizeUsername, validUsername } from './identity-access.mjs';

const emptyOperationalKeys = [
  'communes',
  'centers',
  'memberships',
  'admissions',
  'invitations',
  'ngos',
  'warehouses',
  'ngoMemberships',
  'ngoAdmissions',
  'ngoInvitations',
  'brigades',
  'brigadeMemberships',
  'brigadeAdmissions',
  'responderInvitations',
  'supervisionAccesses',
  'emergencies',
  'lots',
  'requests',
  'proposals',
  'assignments',
  'dispatches',
  'receipts',
  'reports',
];
const credentialDigest = (credential) =>
  createHash('sha256')
    .update(JSON.stringify({ salt: credential.salt, passwordHash: credential.passwordHash }))
    .digest('hex');

function sourceData(directory, filename = 'state.sqlite') {
  const path = join(resolve(directory), filename);
  if (!existsSync(path))
    throw new Error('La base de origen no existe. No se creó ni sobrescribió nada.');
  inspectDatabase(path);
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec('BEGIN DEFERRED');
    const state = readPersistedState((sql) => db.prepare(sql));
    const admins = state.users.filter((user) => user.role === 'ADMIN' && user.active);
    if (admins.length !== 1)
      throw new Error(
        'El reinicio requiere exactamente un superadmin activo para conservarlo sin ambigüedad.',
      );
    const admin = admins[0],
      credential = db
        .prepare(
          'SELECT salt,password_hash AS passwordHash,active FROM credentials WHERE user_id=?',
        )
        .get(admin.id);
    if (!credential?.active)
      throw new Error('El superadmin necesita una credencial activa antes del reinicio.');
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all();
    const fingerprint = Object.fromEntries(
      tables.map(({ name }) => {
        const rows = db
          .prepare(`SELECT * FROM "${name}"`)
          .all()
          .map((row) => JSON.stringify(row))
          .sort();
        return [
          name,
          {
            count: rows.length,
            sha256: createHash('sha256').update(JSON.stringify(rows)).digest('hex'),
          },
        ];
      }),
    );
    return { state, admin, credential, fingerprint };
  } finally {
    db.exec('ROLLBACK');
    db.close();
  }
}

export function inspectReset(directory, username) {
  if (!validUsername(normalizeUsername(username)))
    throw new Error('Indica un usuario válido para el superadmin.');
  const { state, admin } = sourceData(directory);
  return {
    directory: resolve(directory),
    preserve: {
      id: admin.id,
      name: admin.name,
      accessType: 'ADMIN',
      username: normalizeUsername(username),
      password: 'Se conserva la credencial existente',
    },
    current: {
      users: state.users.length,
      ...Object.fromEntries(emptyOperationalKeys.map((key) => [key, state[key].length])),
    },
    next: {
      users: 1,
      credentials: 1,
      loginAliases: 1,
      ...Object.fromEntries(emptyOperationalKeys.map((key) => [key, 0])),
    },
  };
}

export async function prepareReset(directory, username, operator, packageDirectory) {
  directory = resolve(directory);
  packageDirectory = resolve(packageDirectory);
  if (
    !operator?.trim() ||
    packageDirectory === directory ||
    packageDirectory.startsWith(directory + '/')
  )
    throw new Error('Operador y carpeta de preparación independiente obligatorios.');
  if (existsSync(packageDirectory))
    throw new Error('La carpeta de preparación ya existe. Usa una nueva.');
  const preview = inspectReset(directory, username);
  mkdirSync(packageDirectory, { recursive: true, mode: 0o700 });
  const backup = await createVerifiedBackup(
    join(directory, 'state.sqlite'),
    join(packageDirectory, 'before.sqlite'),
  );
  const source = sourceData(packageDirectory, 'before.sqlite');
  // Verify a full isolated restore, including tables and the private credential.
  const restoreDirectory = join(packageDirectory, 'restore-check');
  await restoreDatabase(backup, restoreDirectory);
  const restored = sourceData(restoreDirectory);
  if (JSON.stringify(source.fingerprint) !== JSON.stringify(restored.fingerprint))
    throw new Error('La restauración no conserva los registros originales.');
  const nextDirectory = join(packageDirectory, 'next');
  mkdirSync(nextDirectory, { mode: 0o700 });
  const { state } = cleanUsernameState(username, {
      trainingWorkspace: source.state.trainingWorkspace === true,
    }),
    reserved = state.users[0];
  state.users[0] = {
    ...reserved,
    id: source.admin.id,
    name: source.admin.name,
    active: true,
    accountState: 'ACTIVE',
    accountVersion: (source.admin.accountVersion ?? 0) + 1,
    authVersion: (source.admin.authVersion ?? 0) + 1,
  };
  state.loginAliases[0].userId = source.admin.id;
  state.loginAliases[0].createdBy = source.admin.id;
  state.products = structuredClone(source.state.products);
  delete state.bootstrap;
  writeFileSync(join(nextDirectory, 'state.json'), JSON.stringify(state), {
    flag: 'wx',
    mode: 0o600,
  });
  const next = openStore(nextDirectory, { allowCreate: false });
  try {
    next.configureAccount(
      {
        userId: source.admin.id,
        salt: source.credential.salt,
        passwordHash: source.credential.passwordHash,
        active: true,
      },
      {
        operator: operator.trim(),
        reason:
          'Reinicio autorizado conservando únicamente al superadmin y los catálogos de referencia',
      },
    );
    const data = next.read();
    if (
      data.users.length !== 1 ||
      next.accounts().length !== 1 ||
      data.loginAliases.length !== 1 ||
      emptyOperationalKeys.some((key) => data[key].length !== 0)
    )
      throw new Error('La base preparada no cumple el inicio limpio.');
    if (credentialDigest(next.credential(source.admin.id)) !== credentialDigest(source.credential))
      throw new Error('La credencial del superadmin no se conservó.');
    next.integrity();
  } finally {
    next.close();
  }
  const result = {
    id: randomUUID(),
    sourceDirectory: directory,
    packageDirectory,
    nextDirectory,
    backup,
    preview,
    sourceFingerprint: source.fingerprint,
    credentialPreserved: true,
    isolatedRestoreVerified: true,
    schemaVersion: 7,
  };
  writeFileSync(join(packageDirectory, 'prepared.json'), JSON.stringify(result, null, 2), {
    flag: 'wx',
    mode: 0o600,
  });
  return result;
}

export function applyReset(prepared, archiveDirectory) {
  archiveDirectory = resolve(archiveDirectory);
  if (
    !prepared?.sourceDirectory ||
    !existsSync(prepared.nextDirectory) ||
    existsSync(archiveDirectory)
  )
    throw new Error('Preparación o carpeta de archivo no disponible.');
  const current = sourceData(prepared.sourceDirectory);
  if (JSON.stringify(current.fingerprint) !== JSON.stringify(prepared.sourceFingerprint))
    throw new Error('La base cambió después del respaldo. Prepara de nuevo antes de reiniciar.');
  if (archiveDirectory.startsWith(prepared.sourceDirectory + '/'))
    throw new Error('El archivo debe estar fuera de la base activa.');
  renameSync(prepared.sourceDirectory, archiveDirectory);
  try {
    renameSync(prepared.nextDirectory, prepared.sourceDirectory);
  } catch (error) {
    renameSync(archiveDirectory, prepared.sourceDirectory);
    throw error;
  }
  writeFileSync(
    join(archiveDirectory, 'ARCHIVADA.txt'),
    'Base archivada durante un reinicio autorizado. Para recuperar registros, restaura un respaldo en otra carpeta.\n',
    { flag: 'wx', mode: 0o600 },
  );
  const result = {
    directory: prepared.sourceDirectory,
    archiveDirectory,
    backup: prepared.backup,
    users: 1,
    schemaVersion: 7,
    credentialPreserved: true,
  };
  writeFileSync(join(prepared.packageDirectory, 'applied.json'), JSON.stringify(result, null, 2), {
    flag: 'wx',
    mode: 0o600,
  });
  return result;
}
