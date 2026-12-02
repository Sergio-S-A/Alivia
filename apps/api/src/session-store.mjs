import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

function privateCreate(path) {
  if (existsSync(path)) return;
  try {
    const fd = openSync(path, 'wx', 0o600);
    try {
      writeFileSync(fd, '');
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
}

export function openSessionStore(dataDir, { maxCacheEntries = 2048 } = {}) {
  const dir = resolve(dataDir);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, 'sessions.sqlite');
  privateCreate(path);
  const db = new DatabaseSync(path, { timeout: 5000 });
  chmodSync(path, 0o600);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL,
      auth_version INTEGER NOT NULL,
      credential_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS sessions_user_expires ON sessions(user_id, expires_at);
    CREATE INDEX IF NOT EXISTS sessions_expires ON sessions(expires_at);
  `);

  const stmtInsert =
    db.prepare(`INSERT INTO sessions(token_hash, user_id, auth_version, credential_hash, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(token_hash) DO UPDATE SET
      user_id = excluded.user_id, auth_version = excluded.auth_version,
      credential_hash = excluded.credential_hash, expires_at = excluded.expires_at`);
  const stmtGet = db.prepare(
    'SELECT user_id AS userId, auth_version AS authVersion, credential_hash AS credential, expires_at AS expires FROM sessions WHERE token_hash = ?',
  );
  const stmtDelete = db.prepare('DELETE FROM sessions WHERE token_hash = ?');
  const stmtDeleteUser = db.prepare('DELETE FROM sessions WHERE user_id = ?');
  const stmtPrune = db.prepare('DELETE FROM sessions WHERE expires_at <= ?');

  const cache = new Map();
  let lastPrune = 0;

  function cacheSet(tokenHash, entry) {
    if (cache.has(tokenHash)) cache.delete(tokenHash);
    else if (cache.size >= maxCacheEntries) cache.delete(cache.keys().next().value);
    cache.set(tokenHash, entry);
  }

  return {
    path,
    create(user, credential, ttlMs = 8 * 3600_000, nowMs = Date.now()) {
      if (nowMs - lastPrune > 5 * 60_000) {
        stmtPrune.run(nowMs);
        for (const [k, v] of cache) if (v.expires <= nowMs) cache.delete(k);
        lastPrune = nowMs;
      }
      const token = randomBytes(32).toString('hex');
      const tokenHash = hashToken(token);
      const entry = {
        userId: user.id,
        authVersion: user.authVersion ?? 0,
        credential: credential.passwordHash,
        expires: nowMs + ttlMs,
      };
      stmtInsert.run(
        tokenHash,
        entry.userId,
        entry.authVersion,
        entry.credential,
        entry.expires,
        nowMs,
      );
      cacheSet(tokenHash, entry);
      return token;
    },
    get(token, nowMs = Date.now()) {
      if (typeof token !== 'string' || !token) return null;
      const tokenHash = hashToken(token);
      let entry = cache.get(tokenHash);
      if (entry) {
        if (entry.expires <= nowMs) {
          cache.delete(tokenHash);
          stmtDelete.run(tokenHash);
          return null;
        }
        cacheSet(tokenHash, entry);
        return entry;
      }
      const row = stmtGet.get(tokenHash);
      if (!row) return null;
      entry = {
        userId: row.userId,
        authVersion: row.authVersion,
        credential: row.credential,
        expires: row.expires,
      };
      if (entry.expires <= nowMs) {
        stmtDelete.run(tokenHash);
        return null;
      }
      cacheSet(tokenHash, entry);
      return entry;
    },
    delete(token) {
      if (typeof token !== 'string' || !token) return;
      const tokenHash = hashToken(token);
      cache.delete(tokenHash);
      stmtDelete.run(tokenHash);
    },
    deleteByUser(userId) {
      for (const [k, v] of cache) if (v.userId === userId) cache.delete(k);
      stmtDeleteUser.run(userId);
    },
    prune(nowMs = Date.now()) {
      for (const [k, v] of cache) if (v.expires <= nowMs) cache.delete(k);
      lastPrune = nowMs;
      return stmtPrune.run(nowMs).changes;
    },
    close() {
      cache.clear();
      db.close();
    },
  };
}
