import { DatabaseSync, backup } from 'node:sqlite';
import {
  mkdirSync,
  readFileSync,
  existsSync,
  openSync,
  closeSync,
  writeFileSync,
  fsyncSync,
  chmodSync,
} from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { createSeed } from './seed.mjs';
import { validateState, audit } from './model.mjs';
import { roadGraph } from './config.mjs';
import { readQueryScope } from './query-scope.mjs';
import { configuredUsers, readAccounts } from './auth.mjs';
import { initializeNgoAccess } from './ngo-access.mjs';
import { initializeResponderAccess, responderTables } from './responder-access.mjs';
import { initializeEmergencyAccess, coordinationTables } from './emergency-access.mjs';
import {
  publicIdentity,
  resolvePrimaryAccessType,
  selectLoginContext,
} from './identity-access.mjs';

const schemaVersion = 7;
const communityTables = ['memberships', 'admissions', 'invitations', 'centers'];
const ngoTables = ['ngoMemberships', 'ngoAdmissions', 'ngoInvitations'];
const identityTables = ['loginAliases'];
const entityTables = [
  'products',
  'communes',
  'brigades',
  'emergencies',
  'ngos',
  'warehouses',
  'users',
  'lots',
  'requests',
  'proposals',
  'assignments',
  'dispatches',
  'receipts',
  'audit',
  'reports',
  ...communityTables,
  ...ngoTables,
  ...identityTables,
  ...responderTables,
  ...coordinationTables,
];
const mapTables = ['caps', 'responses', 'commands'];
const collectionKeys = new Set([...entityTables, ...mapTables, 'processedEvents']);

function privateCopy(path, contents) {
  const fd = openSync(path, 'wx', 0o600);
  try {
    writeFileSync(fd, contents);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

export function openStore(dataDir, options = {}) {
  return new StateStore(resolve(dataDir), options);
}

class StateStore {
  #db;
  #queries = new Map();
  #queryScopes = new Map();
  #scopeRevision = null;
  #geoReadRevision = null;
  #geoSignature = null;
  #geoVersion = null;
  #cachedRaw = null;
  #cachedDataVersion = null;
  #publicSnapshot = null;
  #publicSnapshotRevision = null;

  constructor(dataDir, { allowCreate = true } = {}) {
    if (
      !allowCreate &&
      !existsSync(join(dataDir, 'state.sqlite')) &&
      !existsSync(join(dataDir, 'state.json'))
    )
      throw new Error(
        'Operación requiere una base provisionada; no se crean datos de demostración automáticamente.',
      );
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    this.path = join(dataDir, 'state.sqlite');
    if (!existsSync(this.path)) {
      try {
        privateCopy(this.path, '');
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
    }
    this.#db = new DatabaseSync(this.path, { timeout: 5000 });
    try {
      chmodSync(this.path, 0o600);
      this.#db.exec(
        'PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;',
      );
      const version = this.#query('PRAGMA user_version').get().user_version;
      if (version > schemaVersion)
        throw new Error(
          'La base requiere una versión más reciente de la aplicación. No se modificaron sus registros.',
        );
      if (version === 0) {
        this.#transaction('IMMEDIATE', () => {
          if (this.#query('PRAGMA user_version').get().user_version === 0) {
            this.#db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
            this.#db.exec(readFileSync(new URL('./community-schema.sql', import.meta.url), 'utf8'));
            this.#db.exec(readFileSync(new URL('./ngo-schema.sql', import.meta.url), 'utf8'));
            this.#db.exec(readFileSync(new URL('./identity-schema.sql', import.meta.url), 'utf8'));
            this.#db.exec('DROP INDEX IF EXISTS users_single_operational_responsible');
            this.#db.exec(readFileSync(new URL('./responder-schema.sql', import.meta.url), 'utf8'));
            this.#db.exec(readFileSync(new URL('./emergency-schema.sql', import.meta.url), 'utf8'));
            this.#initialize(dataDir);
            this.#db.exec(`PRAGMA user_version = ${schemaVersion}`);
          }
        });
      }
      if (version === 1) this.#upgradeResponsibleHistory(dataDir);
      if (this.#query('PRAGMA user_version').get().user_version < 3)
        this.#upgradeCommunityAccess(dataDir);
      if (this.#query('PRAGMA user_version').get().user_version < 4)
        this.#upgradeNgoAccess(dataDir);
      if (this.#query('PRAGMA user_version').get().user_version < 5)
        this.#upgradeIdentitySchema(dataDir);
      if (this.#query('PRAGMA user_version').get().user_version < 6)
        this.#upgradeResponderAccess(dataDir);
      if (this.#query('PRAGMA user_version').get().user_version < 7)
        this.#upgradeEmergencyAccess(dataDir);
      if (
        this.#query("SELECT value FROM store_meta WHERE key = 'initialized'").get()?.value !== '1'
      )
        throw new Error(
          'Base incompleta. Conserva los archivos y restaura un respaldo verificado.',
        );
      validateState(this.read());
      this.#ensureQueryIndexes();
      this.#migrateAccounts(dataDir);
    } catch (error) {
      this.#db.close();
      throw error;
    }
  }

  #upgradeResponsibleHistory(dataDir) {
    const snapshot = join(dataDir, `before-schema-2-${randomUUID()}.sqlite`);
    privateCopy(snapshot, '');
    this.#db.prepare('VACUUM INTO ?').run(snapshot);
    chmodSync(snapshot, 0o600);
    this.#db.exec('PRAGMA foreign_keys = OFF');
    try {
      this.#transaction('IMMEDIATE', () => {
        this.#db.exec(`CREATE TABLE users_stage2 (
                    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
                    ordinal INTEGER NOT NULL, data TEXT NOT NULL CHECK(json_valid(data)),
                    role TEXT GENERATED ALWAYS AS (json_extract(data, '$.role')) VIRTUAL NOT NULL CHECK(role IN ('COM','ONG','BRI','DC')),
                    entity_id TEXT GENERATED ALWAYS AS (CASE WHEN json_extract(data, '$.active') = 1 THEN json_extract(data, '$.entityId') ELSE NULL END) VIRTUAL,
                    email TEXT GENERATED ALWAYS AS (json_extract(data, '$.email')) VIRTUAL NOT NULL UNIQUE,
                    UNIQUE(role, entity_id)
                ) STRICT;
                INSERT INTO users_stage2(id, ordinal, data) SELECT id, ordinal, data FROM users;
                DROP TABLE users;
                ALTER TABLE users_stage2 RENAME TO users;
                PRAGMA user_version = 2;`);
        if (this.#db.prepare('PRAGMA foreign_key_check').all().length)
          throw new Error('Migración con referencias inválidas.');
      });
    } finally {
      this.#db.exec('PRAGMA foreign_keys = ON');
      this.#queries.clear();
    }
  }

  #upgradeNgoAccess(dataDir) {
    const snapshot = join(dataDir, `before-schema-4-${randomUUID()}.sqlite`);
    privateCopy(snapshot, '');
    this.#db.prepare('VACUUM INTO ?').run(snapshot);
    const copy = new DatabaseSync(snapshot, { readOnly: true });
    try {
      if (
        copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
        copy.prepare('PRAGMA foreign_key_check').all().length
      )
        throw new Error('Respaldo de migración inválido.');
    } finally {
      copy.close();
    }
    this.#db.exec('PRAGMA foreign_keys = OFF');
    try {
      this.#transaction('IMMEDIATE', () => {
        const definition = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8').match(
          /CREATE TABLE ngos \([\s\S]*?\) STRICT;/,
        )[0];
        this.#db.exec(definition.replace('CREATE TABLE ngos', 'CREATE TABLE ngos_v4'));
        this.#db.exec(
          'INSERT INTO ngos_v4(id, ordinal, data) SELECT id, ordinal, data FROM ngos; DROP TABLE ngos; ALTER TABLE ngos_v4 RENAME TO ngos;',
        );
        this.#db.exec(readFileSync(new URL('./ngo-schema.sql', import.meta.url), 'utf8'));
        this.#db.exec(
          "DROP INDEX users_single_operational_responsible; CREATE UNIQUE INDEX users_single_operational_responsible ON users(role, entity_id) WHERE role = 'BRI';",
        );
        const state = this.#read();
        initializeNgoAccess(state);
        validateState(state);
        this.#persist(
          state,
          entityTables.filter(
            (table) =>
              !identityTables.includes(table) &&
              !responderTables.includes(table) &&
              !coordinationTables.includes(table),
          ),
        );
        if (this.#db.prepare('PRAGMA foreign_key_check').all().length)
          throw new Error('Migración con referencias inválidas.');
        this.#db.exec('PRAGMA user_version = 4');
      });
    } finally {
      this.#db.exec('PRAGMA foreign_keys = ON');
      this.#queries.clear();
    }
  }

  #upgradeCommunityAccess(dataDir) {
    const snapshot = join(dataDir, `before-schema-3-${randomUUID()}.sqlite`);
    privateCopy(snapshot, '');
    this.#db.prepare('VACUUM INTO ?').run(snapshot);
    const copy = new DatabaseSync(snapshot, { readOnly: true });
    try {
      if (copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok')
        throw new Error('Respaldo de migración inválido.');
    } finally {
      copy.close();
    }
    this.#db.exec('PRAGMA foreign_keys = OFF');
    try {
      this.#transaction('IMMEDIATE', () => {
        const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
        for (const table of ['users', 'requests']) {
          const definition = schema.match(
            new RegExp(`CREATE TABLE ${table} \\([\\s\\S]*?\\) STRICT;`),
          )[0];
          this.#db.exec(definition.replace(`CREATE TABLE ${table}`, `CREATE TABLE ${table}_v3`));
          this.#db.exec(
            `INSERT INTO ${table}_v3(id, ordinal, data) SELECT id, ordinal, data FROM ${table}; DROP TABLE ${table}; ALTER TABLE ${table}_v3 RENAME TO ${table};`,
          );
        }
        this.#db.exec(
          "CREATE UNIQUE INDEX users_single_operational_responsible ON users(role, entity_id) WHERE role IN ('ONG', 'BRI'); CREATE INDEX requests_community_emergency ON requests(commune_id, emergency_id);",
        );
        this.#db.exec(readFileSync(new URL('./community-schema.sql', import.meta.url), 'utf8'));
        if (this.#db.prepare('PRAGMA foreign_key_check').all().length)
          throw new Error('Migración con referencias inválidas.');
        this.#db.exec('PRAGMA user_version = 3');
      });
    } finally {
      this.#db.exec('PRAGMA foreign_keys = ON');
      this.#queries.clear();
    }
  }

  #upgradeIdentitySchema(dataDir) {
    const snapshot = join(dataDir, `before-schema-5-${randomUUID()}.sqlite`);
    privateCopy(snapshot, '');
    this.#db.prepare('VACUUM INTO ?').run(snapshot);
    const copy = new DatabaseSync(snapshot, { readOnly: true });
    try {
      if (
        copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
        copy.prepare('PRAGMA foreign_key_check').all().length
      )
        throw new Error('Respaldo de migración inválido.');
    } finally {
      copy.close();
    }
    this.#db.exec('PRAGMA foreign_keys = OFF');
    try {
      this.#transaction('IMMEDIATE', () => {
        const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
        for (const table of ['users', 'credentials']) {
          const definition = schema.match(
            new RegExp(`CREATE TABLE ${table} \\([\\s\\S]*?\\) STRICT;`),
          )[0];
          this.#db.exec(definition.replace(`CREATE TABLE ${table}`, `CREATE TABLE ${table}_v5`));
          const columns =
            table === 'users' ? 'id, ordinal, data' : 'user_id, email, salt, password_hash, active';
          this.#db.exec(
            `INSERT INTO ${table}_v5(${columns}) SELECT ${columns} FROM ${table}; DROP TABLE ${table}; ALTER TABLE ${table}_v5 RENAME TO ${table};`,
          );
        }
        this.#db.exec(
          "CREATE UNIQUE INDEX users_single_operational_responsible ON users(role, entity_id) WHERE role = 'BRI';",
        );
        this.#db.exec(readFileSync(new URL('./identity-schema.sql', import.meta.url), 'utf8'));
        if (this.#db.prepare('PRAGMA foreign_key_check').all().length)
          throw new Error('Migración con referencias inválidas.');
        this.#db.exec('PRAGMA user_version = 5');
      });
    } finally {
      this.#db.exec('PRAGMA foreign_keys = ON');
      this.#queries.clear();
    }
  }

  #upgradeResponderAccess(dataDir) {
    const snapshot = join(dataDir, `before-schema-6-${randomUUID()}.sqlite`);
    privateCopy(snapshot, '');
    this.#db.prepare('VACUUM INTO ?').run(snapshot);
    const copy = new DatabaseSync(snapshot, { readOnly: true });
    try {
      if (
        copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
        copy.prepare('PRAGMA foreign_key_check').all().length
      )
        throw new Error('Respaldo de migración inválido.');
    } finally {
      copy.close();
    }
    this.#transaction('IMMEDIATE', () => {
      this.#db.exec('DROP INDEX IF EXISTS users_single_operational_responsible');
      this.#db.exec(readFileSync(new URL('./responder-schema.sql', import.meta.url), 'utf8'));
      const state = this.#read();
      initializeResponderAccess(state);
      validateState(state);
      this.#persist(
        state,
        entityTables.filter((table) => !coordinationTables.includes(table)),
      );
      if (this.#db.prepare('PRAGMA foreign_key_check').all().length)
        throw new Error('Migración con referencias inválidas.');
      this.#db.exec('PRAGMA user_version = 6');
    });
    this.#queries.clear();
  }

  #upgradeEmergencyAccess(dataDir) {
    const snapshot = join(dataDir, `before-schema-7-${randomUUID()}.sqlite`);
    privateCopy(snapshot, '');
    this.#db.prepare('VACUUM INTO ?').run(snapshot);
    const copy = new DatabaseSync(snapshot, { readOnly: true });
    try {
      if (
        copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
        copy.prepare('PRAGMA foreign_key_check').all().length
      )
        throw new Error('Respaldo de migración inválido.');
    } finally {
      copy.close();
    }
    this.#transaction('IMMEDIATE', () => {
      this.#db.exec(readFileSync(new URL('./emergency-schema.sql', import.meta.url), 'utf8'));
      const state = this.#read();
      initializeEmergencyAccess(state);
      validateState(state);
      this.#persist(state);
      if (this.#db.prepare('PRAGMA foreign_key_check').all().length)
        throw new Error('Migración con referencias inválidas.');
      this.#db.exec('PRAGMA user_version = 7');
    });
    this.#queries.clear();
  }

  #query(sql) {
    if (!this.#queries.has(sql)) this.#queries.set(sql, this.#db.prepare(sql));
    return this.#queries.get(sql);
  }

  #ensureQueryIndexes() {
    const { count } = this.#query(
      `SELECT count(*) AS count FROM sqlite_schema WHERE type = 'index'
            AND name IN ('assignments_request', 'dispatches_request', 'receipts_request')`,
    ).get();
    if (count === 3) return;
    // These indexes only change query plans. The v7 rows remain readable by earlier builds.
    this.#transaction('IMMEDIATE', () =>
      this.#db.exec(`
            CREATE INDEX IF NOT EXISTS assignments_request ON assignments(request_id);
            CREATE INDEX IF NOT EXISTS dispatches_request ON dispatches(request_id);
            CREATE INDEX IF NOT EXISTS receipts_request ON receipts(request_id);
        `),
    );
  }

  #transaction(mode, operation) {
    this.#db.exec(`BEGIN ${mode}`);
    try {
      const result = operation();
      if (result && typeof result.then === 'function')
        throw new Error('Las transacciones de estado deben ser síncronas.');
      this.#db.exec('COMMIT');
      return result;
    } catch (error) {
      this.#cachedRaw = null;
      this.#cachedDataVersion = null;
      this.#db.exec('ROLLBACK');
      throw error;
    }
  }

  #initialize(dataDir) {
    const legacy = join(dataDir, 'state.json');
    let state;
    if (existsSync(legacy)) {
      const contents = readFileSync(legacy);
      state = JSON.parse(contents);
      validateState(state);
      const copy = join(dataDir, `before-sqlite-${randomUUID()}.json`);
      privateCopy(copy, contents);
      if (!readFileSync(copy).equals(contents))
        throw new Error('No se pudo verificar el respaldo anterior a SQLite.');
      this.#query('INSERT INTO store_meta(key, value) VALUES (?, ?)').run(
        'legacy_sha256',
        createHash('sha256').update(contents).digest('hex'),
      );
      this.#query('INSERT INTO store_meta(key, value) VALUES (?, ?)').run('legacy_backup', copy);
    } else {
      state = createSeed();
    }
    for (const key of communityTables) state[key] ??= [];
    state.loginAliases ??= [];
    initializeNgoAccess(state);
    initializeResponderAccess(state);
    initializeEmergencyAccess(state);
    validateState(state);
    this.#persist(state);
    if (!isDeepStrictEqual(this.#read(), state))
      throw new Error('La importación no conservó todos los registros. Se canceló la migración.');
    this.#query('INSERT INTO store_meta(key, value) VALUES (?, ?)').run('initialized', '1');
  }

  #migrateAccounts(dataDir) {
    this.#transaction('IMMEDIATE', () => {
      if (this.#query("SELECT value FROM store_meta WHERE key = 'legacy_accounts_imported'").get())
        return;
      const path = join(dataDir, 'accounts.json');
      if (existsSync(path)) {
        const state = this.#read();
        readAccounts(path, state.users);
        for (const account of JSON.parse(readFileSync(path, 'utf8'))) this.#writeAccount(account);
      }
      this.#query('INSERT INTO store_meta(key, value) VALUES (?, ?)').run(
        'legacy_accounts_imported',
        '1',
      );
    });
  }

  #read() {
    return readPersistedState((sql) => this.#query(sql));
  }

  read() {
    return this.#transaction('DEFERRED', () => this.#read());
  }

  revision() {
    return `${this.#query('PRAGMA data_version').get().data_version}:${this.#query('SELECT total_changes() AS n').get().n}:${new Date().toISOString().slice(0, 10)}`;
  }

  geographyRevision(revision = this.revision()) {
    if (this.#geoReadRevision === revision) return this.#geoVersion;
    const signature = this.#transaction('DEFERRED', () =>
      JSON.stringify([
        this.#query(
          "SELECT key, value FROM settings WHERE key IN ('graph', 'geographyVersion') ORDER BY key",
        ).all(),
        this.#query('SELECT data FROM warehouses ORDER BY id').all(),
        this.#query(
          "SELECT id, json_extract(data, '$.position') AS position, json_extract(data, '$.geography') AS geography FROM communes ORDER BY id",
        ).all(),
      ]),
    );
    if (signature !== this.#geoSignature) {
      this.#geoSignature = signature;
      this.#geoVersion = createHash('sha256').update(signature).digest('hex').slice(0, 20);
    }
    this.#geoReadRevision = revision;
    return this.#geoVersion;
  }

  publicStatusSettings() {
    const rows = this.#query(
      `SELECT key, CASE WHEN key = 'bootstrap' AND json_type(value) = 'object'
            THEN json_object('username', json_extract(value, '$.username')) ELSE value END AS value
            FROM settings WHERE key IN ('bootstrap', 'communityAccessVersion', 'identityAccessVersion', 'publicDemoVersion', 'trainingWorkspace')`,
    ).all();
    return Object.fromEntries(rows.map((row) => [row.key, JSON.parse(row.value)]));
  }

  user(id) {
    const row = this.#query('SELECT data FROM users WHERE id = ?').get(id);
    return row ? JSON.parse(row.data) : null;
  }

  credential(id) {
    const row = this.#query(
      'SELECT email, salt, password_hash AS passwordHash, active FROM credentials WHERE user_id = ?',
    ).get(id);
    return row ? { ...row, active: Boolean(row.active) } : null;
  }

  commandRecord(key) {
    const row = this.#query('SELECT value FROM commands WHERE key = ?').get(key);
    return row ? JSON.parse(row.value) : null;
  }

  simulatedOperations() {
    const row = this.#query("SELECT value FROM settings WHERE key = 'simulatedOperations'").get();
    return row ? JSON.parse(row.value) !== false : true;
  }

  publicLedgerSnapshot() {
    const revision = this.revision();
    if (this.#publicSnapshot && this.#publicSnapshotRevision === revision)
      return this.#publicSnapshot;
    const snapshot = this.#transaction('DEFERRED', () => {
      const read = (table) =>
        this.#query(`SELECT data FROM ${table} ORDER BY ordinal`)
          .all()
          .map((row) => JSON.parse(row.data));
      const receipts = read('receipts').map(({ evidence, ...rest }) => ({
        ...rest,
        evidenceName: evidence?.name ?? rest.evidenceName ?? null,
      }));
      return {
        products: read('products'),
        emergencies: read('emergencies'),
        communes: read('communes').map(({ id, name, zone }) => ({ id, name, zone })),
        ngos: read('ngos').map(({ id, name, short }) => ({ id, name, short })),
        warehouses: read('warehouses').map(({ id, ngoId }) => ({ id, ngoId })),
        brigades: read('brigades').map(({ id, name }) => ({ id, name })),
        lots: read('lots').map(
          ({ id, ngoId, warehouseId, productId, physical, reserved, condition }) => ({
            id,
            ngoId,
            warehouseId,
            productId,
            physical,
            reserved,
            condition,
          }),
        ),
        requests: read('requests').map(
          ({ id, code, communeId, emergencyId, lines, createdAt }) => ({
            id,
            code,
            communeId,
            emergencyId,
            lines,
            createdAt,
          }),
        ),
        assignments: read('assignments'),
        dispatches: read('dispatches'),
        receipts,
        audit: read('audit').map(({ id, at, type, objectId, entityId, detail }) => ({
          id,
          at,
          type,
          objectId,
          entityId,
          detail,
        })),
      };
    });
    this.#publicSnapshot = snapshot;
    this.#publicSnapshotRevision = revision;
    return snapshot;
  }

  lookupLoginUser({ usernameMode, accessType, username, email, operationalMode }) {
    return this.#transaction('DEFERRED', () => {
      if (usernameMode) {
        const aliasRow = this.#query(
          'SELECT data FROM loginAliases WHERE access_type = ? AND username = ?',
        ).get(accessType, username);
        if (!aliasRow) return null;
        const userId = JSON.parse(aliasRow.data).userId;
        const user = this.user(userId);
        if (!user) return null;
        if (!operationalMode) return user;
        const cred = this.credential(userId);
        if (!cred) return null;
        return {
          ...user,
          email: cred.email,
          salt: cred.salt,
          passwordHash: cred.passwordHash,
          active: Boolean(user.active && cred.active),
        };
      }
      if (operationalMode) {
        const credRow = this.#query(
          'SELECT user_id AS userId, email, salt, password_hash AS passwordHash, active FROM credentials WHERE lower(email) = ?',
        ).get(email);
        if (!credRow) return null;
        const user = this.user(credRow.userId);
        if (!user) return null;
        return {
          ...user,
          email: credRow.email,
          salt: credRow.salt,
          passwordHash: credRow.passwordHash,
          active: Boolean(user.active && credRow.active),
        };
      }
      const userRow = this.#query('SELECT data FROM users WHERE lower(email) = ?').get(email);
      return userRow ? JSON.parse(userRow.data) : null;
    });
  }

  lookupLoginCandidates({ username, operationalMode }) {
    return this.#transaction('DEFERRED', () => {
      const rows = this.#query(
        "SELECT data FROM loginAliases WHERE username = ? AND access_type IN ('COM', 'ONG', 'BRI') ORDER BY ordinal",
      ).all(username);
      const seen = new Set();
      const candidates = [];
      for (const row of rows) {
        const userId = JSON.parse(row.data).userId;
        if (seen.has(userId)) continue;
        seen.add(userId);
        const user = this.user(userId);
        if (!user) continue;
        if (!operationalMode) {
          candidates.push(user);
          continue;
        }
        const cred = this.credential(userId);
        if (!cred) continue;
        candidates.push({
          ...user,
          email: cred.email,
          salt: cred.salt,
          passwordHash: cred.passwordHash,
          active: Boolean(user.active && cred.active),
        });
      }
      return candidates;
    });
  }

  selectPrimaryLoginContext(userId) {
    return this.#transaction('IMMEDIATE', () => {
      const settingsRows = this.#query(
        "SELECT key, value FROM settings WHERE key IN ('identityAccessVersion', 'responderAccessVersion')",
      ).all();
      const scope = Object.fromEntries(settingsRows.map((row) => [row.key, JSON.parse(row.value)]));
      const userRow = this.#query('SELECT data FROM users WHERE id = ?').get(userId);
      if (!userRow) return null;
      const user = JSON.parse(userRow.data);
      scope.loginAliases = this.#query(
        'SELECT data FROM loginAliases WHERE user_id = ? ORDER BY ordinal',
      )
        .all(userId)
        .map((row) => JSON.parse(row.data));
      scope.memberships = this.#query(
        'SELECT data FROM memberships WHERE user_id = ? ORDER BY ordinal',
      )
        .all(userId)
        .map((row) => JSON.parse(row.data));
      scope.ngoMemberships = this.#query(
        'SELECT data FROM ngoMemberships WHERE user_id = ? ORDER BY ordinal',
      )
        .all(userId)
        .map((row) => JSON.parse(row.data));
      if (scope.responderAccessVersion) {
        scope.brigadeMemberships = this.#query(
          'SELECT data FROM brigadeMemberships WHERE user_id = ? ORDER BY ordinal',
        )
          .all(userId)
          .map((row) => JSON.parse(row.data));
        scope.brigades = this.#query('SELECT data FROM brigades ORDER BY ordinal')
          .all()
          .map((row) => JSON.parse(row.data));
        scope.supervisionAccesses = this.#query(
          'SELECT data FROM supervisionAccesses WHERE user_id = ? ORDER BY ordinal',
        )
          .all(userId)
          .map((row) => JSON.parse(row.data));
      }
      const accessType = resolvePrimaryAccessType(scope, user);
      if (!accessType) return null;
      selectLoginContext(scope, user, accessType);
      const nextData = JSON.stringify(user);
      if (nextData !== userRow.data) {
        this.#query('UPDATE users SET data = ? WHERE id = ?').run(nextData, userId);
        this.#cachedRaw = null;
        this.#cachedDataVersion = null;
      }
      return { user, identity: publicIdentity(scope, user) };
    });
  }

  selectUserLoginContext(userId, accessType) {
    return this.#transaction('IMMEDIATE', () => {
      const settingsRows = this.#query(
        "SELECT key, value FROM settings WHERE key IN ('identityAccessVersion', 'responderAccessVersion')",
      ).all();
      const scope = Object.fromEntries(settingsRows.map((row) => [row.key, JSON.parse(row.value)]));
      const userRow = this.#query('SELECT data FROM users WHERE id = ?').get(userId);
      if (!userRow) return null;
      const user = JSON.parse(userRow.data);
      scope.loginAliases = this.#query(
        'SELECT data FROM loginAliases WHERE user_id = ? ORDER BY ordinal',
      )
        .all(userId)
        .map((row) => JSON.parse(row.data));
      if (accessType === 'COM')
        scope.memberships = this.#query(
          'SELECT data FROM memberships WHERE user_id = ? ORDER BY ordinal',
        )
          .all(userId)
          .map((row) => JSON.parse(row.data));
      else if (accessType === 'ONG')
        scope.ngoMemberships = this.#query(
          'SELECT data FROM ngoMemberships WHERE user_id = ? ORDER BY ordinal',
        )
          .all(userId)
          .map((row) => JSON.parse(row.data));
      else if (accessType === 'BRI' && scope.responderAccessVersion) {
        scope.brigadeMemberships = this.#query(
          'SELECT data FROM brigadeMemberships WHERE user_id = ? ORDER BY ordinal',
        )
          .all(userId)
          .map((row) => JSON.parse(row.data));
        scope.brigades = this.#query('SELECT data FROM brigades ORDER BY ordinal')
          .all()
          .map((row) => JSON.parse(row.data));
      } else if (accessType === 'DC' && scope.responderAccessVersion) {
        scope.supervisionAccesses = this.#query(
          'SELECT data FROM supervisionAccesses WHERE user_id = ? ORDER BY ordinal',
        )
          .all(userId)
          .map((row) => JSON.parse(row.data));
      }
      selectLoginContext(scope, user, accessType);
      const nextData = JSON.stringify(user);
      if (nextData !== userRow.data) {
        this.#query('UPDATE users SET data = ? WHERE id = ?').run(nextData, userId);
        this.#cachedRaw = null;
        this.#cachedDataVersion = null;
      }
      return { user, identity: publicIdentity(scope, user) };
    });
  }

  pruneExpiredCommands(maxAgeMs = 7 * 24 * 3600_000, keepRecent = 200) {
    const { count } = this.#query('SELECT count(*) AS count FROM commands').get();
    if (count <= keepRecent) return 0;
    const cutoff = new Date(Date.now() - maxAgeMs).toISOString();
    const deleted = this.#transaction(
      'IMMEDIATE',
      () =>
        this.#query(
          `DELETE FROM commands
            WHERE json_type(value, '$.committedAt') = 'text'
              AND json_extract(value, '$.committedAt') < ?
              AND key NOT IN (
                SELECT key FROM commands
                ORDER BY COALESCE(json_extract(value, '$.committedAt'), '') DESC
                LIMIT ?
              )`,
        ).run(cutoff, keepRecent).changes,
    );
    if (deleted > 0) {
      this.#cachedRaw = null;
      this.#cachedDataVersion = null;
    }
    return deleted;
  }

  #readRaw() {
    const settings = new Map(
      this.#query('SELECT key, value FROM settings')
        .all()
        .map((row) => [row.key, row.value]),
    );
    const entityRows = new Map();
    for (const table of entityTables) {
      entityRows.set(
        table,
        new Map(
          this.#query(`SELECT id, ordinal, data FROM ${table} ORDER BY ordinal`)
            .all()
            .map((row) => [row.id, { ordinal: row.ordinal, data: row.data }]),
        ),
      );
    }
    const mapRows = new Map();
    for (const table of mapTables) {
      mapRows.set(
        table,
        new Map(
          this.#query(`SELECT key, value FROM ${table}`)
            .all()
            .map((row) => [row.key, row.value]),
        ),
      );
    }
    const processedEvents = new Map(
      this.#query('SELECT id, ordinal FROM processed_events ORDER BY ordinal')
        .all()
        .map((row) => [row.id, row.ordinal]),
    );
    return { settings, entityRows, mapRows, processedEvents };
  }

  #hydrateState(raw) {
    const state = {};
    for (const [key, value] of raw.settings) state[key] = JSON.parse(value);
    for (const table of entityTables) {
      const list = [];
      for (const row of raw.entityRows.get(table).values()) list.push(JSON.parse(row.data));
      state[table] = list;
    }
    for (const table of mapTables) {
      const obj = {};
      for (const [key, value] of raw.mapRows.get(table)) obj[key] = JSON.parse(value);
      state[table] = obj;
    }
    state.processedEvents = [...raw.processedEvents.keys()];
    state.graph ??= structuredClone(roadGraph);
    return state;
  }

  queryScope(user, reportId) {
    const revision = this.revision();
    if (revision !== this.#scopeRevision) {
      this.#queryScopes.clear();
      this.#scopeRevision = revision;
    }
    const key = `${user.id}:${reportId ?? ''}`;
    if (!this.#queryScopes.has(key)) {
      if (this.#queryScopes.size >= 24)
        this.#queryScopes.delete(this.#queryScopes.keys().next().value);
      this.#queryScopes.set(
        key,
        this.#transaction('DEFERRED', () =>
          readQueryScope((sql) => this.#query(sql), user, reportId),
        ),
      );
    }
    return this.#queryScopes.get(key);
  }

  #persist(state, tables = entityTables, baseline = null) {
    const nextEntityRows = baseline ? new Map() : null;
    for (const table of tables) {
      const existing = baseline
        ? baseline.entityRows.get(table)
        : new Map(
            this.#query(`SELECT id, ordinal, data FROM ${table}`)
              .all()
              .map((row) => [row.id, row]),
          );
      const ids = new Set();
      const originalRows = [...(state[table] ?? []).entries()];
      const serialized = new Map();
      for (const [ordinal, entity] of originalRows) {
        if (ids.has(entity.id)) throw new Error(`Identificador duplicado en ${table}.`);
        ids.add(entity.id);
        const data = JSON.stringify(entity);
        serialized.set(entity.id, { ordinal, data });
      }
      const writeRows = [...originalRows];
      // Release the previous responsibility before promoting an earlier row.
      if (['memberships', 'ngoMemberships', 'brigadeMemberships'].includes(table)) {
        const responsible = (entity) =>
          Number(entity.active && ['REPRESENTATIVE', 'RESPONSIBLE'].includes(entity.role));
        writeRows.sort(([, a], [, b]) => responsible(a) - responsible(b));
      }
      for (const [ordinal, entity] of writeRows) {
        const { data } = serialized.get(entity.id);
        const previous = existing.get(entity.id);
        if (previous?.data !== data || previous?.ordinal !== ordinal)
          this.#query(
            `INSERT INTO ${table}(id, ordinal, data) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET ordinal = excluded.ordinal, data = excluded.data`,
          ).run(entity.id, ordinal, data);
      }
      for (const id of existing.keys())
        if (!ids.has(id)) this.#query(`DELETE FROM ${table} WHERE id = ?`).run(id);
      if (nextEntityRows) nextEntityRows.set(table, serialized);
    }
    const nextMapRows = baseline ? new Map() : null;
    for (const table of mapTables) {
      const nextMap = this.#persistMap(
        table,
        state[table],
        baseline ? baseline.mapRows.get(table) : null,
      );
      if (nextMapRows) nextMapRows.set(table, nextMap);
    }
    const settings = Object.fromEntries(
      Object.entries(state).filter(([key]) => !collectionKeys.has(key)),
    );
    if (isDeepStrictEqual(settings.graph, roadGraph)) delete settings.graph;
    const nextSettings = this.#persistMap(
      'settings',
      settings,
      baseline ? baseline.settings : null,
    );
    const existingEvents = baseline
      ? baseline.processedEvents
      : new Map(
          this.#query('SELECT id, ordinal FROM processed_events')
            .all()
            .map((row) => [row.id, row.ordinal]),
        );
    if (new Set(state.processedEvents).size !== state.processedEvents.length)
      throw new Error('Evento procesado duplicado.');
    const nextProcessedEvents = new Map();
    for (const [ordinal, id] of state.processedEvents.entries()) {
      nextProcessedEvents.set(id, ordinal);
      if (existingEvents.get(id) !== ordinal)
        this.#query(
          'INSERT INTO processed_events(id, ordinal) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET ordinal = excluded.ordinal',
        ).run(id, ordinal);
    }
    for (const id of existingEvents.keys())
      if (!nextProcessedEvents.has(id))
        this.#query('DELETE FROM processed_events WHERE id = ?').run(id);
    return baseline
      ? {
          settings: nextSettings,
          entityRows: nextEntityRows,
          mapRows: nextMapRows,
          processedEvents: nextProcessedEvents,
        }
      : null;
  }

  #persistMap(table, values, existingMap = null) {
    const existing =
      existingMap ??
      new Map(
        this.#query(`SELECT key, value FROM ${table}`)
          .all()
          .map((row) => [row.key, row.value]),
      );
    const nextMap = new Map();
    for (const [key, value] of Object.entries(values)) {
      const encoded = JSON.stringify(value);
      nextMap.set(key, encoded);
      if (existing.get(key) !== encoded)
        this.#query(
          `INSERT INTO ${table}(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        ).run(key, encoded);
    }
    for (const key of existing.keys())
      if (!nextMap.has(key)) this.#query(`DELETE FROM ${table} WHERE key = ?`).run(key);
    return nextMap;
  }

  update(operation) {
    let nextRaw = null;
    const result = this.#transaction('IMMEDIATE', () => {
      const dv = this.#query('PRAGMA data_version').get().data_version;
      const baseline =
        this.#cachedRaw && this.#cachedDataVersion === dv ? this.#cachedRaw : this.#readRaw();
      const state = this.#hydrateState(baseline);
      const outcome = operation(state);
      if (outcome && typeof outcome.then === 'function')
        throw new Error('Las transacciones de estado deben ser síncronas.');
      validateState(state);
      nextRaw = this.#persist(state, entityTables, baseline);
      return outcome;
    });
    this.#cachedRaw = nextRaw;
    this.#cachedDataVersion = this.#query('PRAGMA data_version').get().data_version;
    return result;
  }

  enroll(operation) {
    let nextRaw = null;
    const result = this.#transaction('IMMEDIATE', () => {
      const dv = this.#query('PRAGMA data_version').get().data_version;
      const baseline =
        this.#cachedRaw && this.#cachedDataVersion === dv ? this.#cachedRaw : this.#readRaw();
      const state = this.#hydrateState(baseline);
      const { credential, result } = operation(state);
      validateState(state);
      nextRaw = this.#persist(state, entityTables, baseline);
      configuredUsers(
        [...this.accounts().filter((a) => a.userId !== credential.userId), credential],
        state.users,
      );
      this.#writeAccount(credential);
      return result;
    });
    this.#cachedRaw = nextRaw;
    this.#cachedDataVersion = this.#query('PRAGMA data_version').get().data_version;
    return result;
  }

  #writeAccount(account) {
    this.#query(
      `INSERT INTO credentials(user_id, email, salt, password_hash, active) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET email = excluded.email, salt = excluded.salt, password_hash = excluded.password_hash, active = excluded.active`,
    ).run(
      account.userId,
      account.email ?? null,
      account.salt,
      account.passwordHash,
      account.active === false ? 0 : 1,
    );
  }

  externalAccountsImported() {
    return Boolean(
      this.#query("SELECT value FROM store_meta WHERE key = 'external_accounts_imported'").get(),
    );
  }
  markExternalAccountsImported() {
    this.#query(
      "INSERT INTO store_meta(key, value) VALUES ('external_accounts_imported', '1') ON CONFLICT(key) DO NOTHING",
    ).run();
  }

  accounts() {
    return this.#query(
      'SELECT user_id AS userId, email, salt, password_hash AS passwordHash, active FROM credentials',
    )
      .all()
      .map((row) => ({ ...row, active: Boolean(row.active) }));
  }

  configureAccount(
    account,
    { operator = 'operador-local', reason = 'Configuración de credencial personal' } = {},
  ) {
    this.#transaction('IMMEDIATE', () => {
      const records = this.accounts().filter((row) => row.userId !== account.userId);
      configuredUsers([...records, account], this.#read().users);
      this.#writeAccount(account);
      const state = this.#read(),
        user = state.users.find((u) => u.id === account.userId);
      if (state.communityAccessVersion && !state.identityAccessVersion) user.email = account.email;
      user.authVersion = (user.authVersion ?? 0) + 1;
      audit(
        state,
        { id: operator, name: operator, role: 'SYS' },
        'CREDENCIAL_ACTUALIZADA',
        user.id,
        { reason, active: account.active !== false },
      );
      this.#persist(state);
      this.#cachedRaw = null;
      this.#cachedDataVersion = null;
    });
  }

  revokeSessions(userId, operator, reason) {
    return this.update((state) => {
      const user = state.users.find((u) => u.id === userId);
      if (!user) throw new Error('Responsable inexistente.');
      user.authVersion = (user.authVersion ?? 0) + 1;
      audit(state, { id: operator, name: operator, role: 'SYS' }, 'SESIONES_REVOCADAS', user.id, {
        reason,
      });
    });
  }

  retireAccess(operator, reason) {
    if (!operator?.trim() || !reason?.trim()) throw new Error('Operador y motivo obligatorios.');
    return this.#transaction('IMMEDIATE', () => {
      const state = this.#read(),
        active = state.users.filter((u) => u.active);
      if (state.communityAccessVersion)
        throw new Error(
          'Retiro reservado a los accesos legados; la base nueva conserva su superadmin.',
        );
      for (const user of active) {
        user.active = false;
        user.authVersion = (user.authVersion ?? 0) + 1;
        this.#query('UPDATE credentials SET active = 0 WHERE user_id = ?').run(user.id);
      }
      state.accessRetiredAt = new Date().toISOString();
      audit(
        state,
        { id: operator, name: operator, role: 'SYS' },
        'ACCESOS_RETIRADOS_PARA_INICIO_LIMPIO',
        'access',
        { count: active.length, reason },
      );
      validateState(state);
      this.#persist(state);
      this.#cachedRaw = null;
      this.#cachedDataVersion = null;
      return { retired: active.length, activeUsers: state.users.filter((u) => u.active).length };
    });
  }

  replaceResponsible(userId, replacement, operator, reason) {
    return this.#transaction('IMMEDIATE', () => {
      const state = this.#read(),
        previous = state.users.find((u) => u.id === userId && u.active);
      if (!previous || !replacement.name?.trim() || !reason?.trim())
        throw new Error('Responsable activo, nombre personal y motivo obligatorios.');
      if (
        (state.communityAccessVersion && previous.role === 'COM') ||
        (state.ngoAccessVersion && previous.role === 'ONG') ||
        (state.responderAccessVersion && ['BRI', 'DC'].includes(previous.role))
      )
        throw new Error(
          'Gestiona la responsabilidad y los accesos desde el espacio del superadmin.',
        );
      const next = {
        ...previous,
        id: randomUUID(),
        name: replacement.name.trim(),
        email: replacement.email,
        salt: replacement.salt,
        passwordHash: replacement.passwordHash,
        authVersion: 1,
        active: true,
      };
      previous.active = false;
      previous.authVersion = (previous.authVersion ?? 0) + 1;
      state.users.push(next);
      validateState(state);
      audit(
        state,
        { id: operator, name: operator, role: 'SYS' },
        'RESPONSABLE_SUSTITUIDO',
        previous.id,
        { replacementId: next.id, role: next.role, entityId: next.entityId, reason },
      );
      this.#persist(state);
      this.#cachedRaw = null;
      this.#cachedDataVersion = null;
      this.#query('UPDATE credentials SET active = 0 WHERE user_id = ?').run(previous.id);
      const record = {
        userId: next.id,
        email: next.email,
        salt: next.salt,
        passwordHash: next.passwordHash,
        active: true,
      };
      configuredUsers([...this.accounts(), record], state.users);
      this.#writeAccount(record);
      return { id: next.id, role: next.role, entityId: next.entityId };
    });
  }

  health() {
    return { ok: true, schemaVersion: this.#query('PRAGMA user_version').get().user_version };
  }

  integrity() {
    const check = this.#query('PRAGMA quick_check').get().quick_check;
    const foreignKeys = this.#query('PRAGMA foreign_key_check').all().length;
    if (check !== 'ok' || foreignKeys)
      throw new Error('La base no superó la verificación de integridad.');
    return this.health();
  }

  async backup(destination) {
    const path = resolve(destination);
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    privateCopy(path, '');
    await backup(this.#db, path);
    chmodSync(path, 0o600);
    const copy = new DatabaseSync(path, { readOnly: true });
    try {
      if (
        copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
        copy.prepare('PRAGMA foreign_key_check').all().length
      )
        throw new Error('El respaldo no superó la verificación de integridad.');
    } finally {
      copy.close();
    }
    return path;
  }

  close() {
    this.#db.close();
  }
}

export function readPersistedState(query) {
  const state = Object.fromEntries(
    query('SELECT key, value FROM settings')
      .all()
      .map((row) => [row.key, JSON.parse(row.value)]),
  );
  const tables = new Set(
    query("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((row) => row.name),
  );
  for (const table of entityTables)
    state[table] =
      !tables.has(table) &&
      [
        ...communityTables,
        ...ngoTables,
        ...identityTables,
        ...responderTables,
        ...coordinationTables,
      ].includes(table)
        ? []
        : query(`SELECT data FROM ${table} ORDER BY ordinal`)
            .all()
            .map((row) => JSON.parse(row.data));
  for (const table of mapTables)
    state[table] = Object.fromEntries(
      query(`SELECT key, value FROM ${table}`)
        .all()
        .map((row) => [row.key, JSON.parse(row.value)]),
    );
  state.processedEvents = query('SELECT id FROM processed_events ORDER BY ordinal')
    .all()
    .map((row) => row.id);
  // Las vías precargadas permanecen en server/data. Conserva un grafo legado diferente, si existe.
  state.graph ??= structuredClone(roadGraph);
  return state;
}
