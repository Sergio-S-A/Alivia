import { createHash } from 'node:crypto';
import type { Pool, Queryable } from './database.ts';

export interface PublicStamp {
  revision: string;
  installation: string;
}

export interface WorkspaceStamp extends PublicStamp {
  activeInvites: number;
}

export interface CachedJsonEntry {
  body: string;
  etag: string;
}

export type PublicCacheResult =
  | { status: 'not_modified'; etag: string }
  | { status: 'not_found' }
  | { status: 'ok'; body: string; etag: string };

export function weakEtag(value: string) {
  return `W/"${createHash('sha256').update(value).digest('base64url').slice(0, 24)}"`;
}

export async function readPublicStamp(db: Queryable): Promise<PublicStamp> {
  const { rows } = await db.query<PublicStamp>(
    `SELECT
      coalesce((SELECT max(seq) FROM audit.events), 0)::text AS revision,
      coalesce((SELECT id::text FROM identity.installation LIMIT 1), '') AS installation`,
  );
  return rows[0] ?? { revision: '0', installation: '' };
}

export async function readWorkspaceStamp(db: Queryable): Promise<WorkspaceStamp> {
  const { rows } = await db.query<WorkspaceStamp>(
    `SELECT
      coalesce((SELECT max(seq) FROM audit.events), 0)::text AS revision,
      coalesce((SELECT id::text FROM identity.installation LIMIT 1), '') AS installation,
      (SELECT count(*)::int FROM identity.invitations
        WHERE accepted_by IS NULL AND revoked_at IS NULL AND expires_at > now()) AS "activeInvites"`,
  );
  return rows[0] ?? { revision: '0', installation: '', activeInvites: 0 };
}

const MAX_CACHED_BYTES = 512 * 1024;

export interface PublicReadCache {
  invalidate(): void;
  serve(
    key: string,
    ifNoneMatch: string | undefined,
    pool: Pool,
    compute: () => Promise<{ payload: unknown; stamp: PublicStamp } | null>,
  ): Promise<PublicCacheResult>;
}

export function createPublicCache(options?: {
  ttlMs?: number;
  maxEntries?: number;
}): PublicReadCache {
  const ttlMs = options?.ttlMs ?? 0;
  const maxEntries = options?.maxEntries ?? 64;
  let currentStamp: string | null = null;
  let stampCheckedAt = 0;
  const entries = new Map<string, CachedJsonEntry>();
  const inflight = new Map<string, Promise<CachedJsonEntry | null>>();

  const formatStamp = (stamp: PublicStamp) => `${stamp.revision}:${stamp.installation}`;
  const cacheVersion = process.env.ALIVIA_RELEASE_ID
    ? `pub:v3:${process.env.ALIVIA_RELEASE_ID}`
    : 'pub:v3';
  const tagFor = (stampKey: string, key: string) => weakEtag(`${cacheVersion}|${stampKey}|${key}`);

  function store(key: string, stampKey: string, entry: CachedJsonEntry) {
    if (currentStamp !== null && currentStamp !== stampKey) return;
    if (Buffer.byteLength(entry.body, 'utf8') > MAX_CACHED_BYTES) return;
    if (entries.has(key)) entries.delete(key);
    while (entries.size >= maxEntries) {
      const oldest = entries.keys().next().value;
      if (oldest === undefined) break;
      entries.delete(oldest);
    }
    entries.set(key, entry);
  }

  return {
    invalidate() {
      currentStamp = null;
      stampCheckedAt = 0;
      entries.clear();
    },

    async serve(key, ifNoneMatch, pool, compute) {
      const now = Date.now();
      let stampKey = currentStamp;
      if (stampKey === null || ttlMs <= 0 || now - stampCheckedAt >= ttlMs) {
        const latest = formatStamp(await readPublicStamp(pool));
        if (latest !== currentStamp) {
          currentStamp = latest;
          entries.clear();
        }
        stampCheckedAt = Date.now();
        stampKey = latest;
      }

      const expectedTag = tagFor(stampKey, key);
      if (ifNoneMatch && ifNoneMatch === expectedTag) {
        return { status: 'not_modified', etag: expectedTag };
      }

      const cached = entries.get(key);
      if (cached) return { status: 'ok', body: cached.body, etag: cached.etag };

      const flightKey = `${stampKey}|${key}`;
      let work = inflight.get(flightKey);
      if (!work) {
        work = (async () => {
          const computed = await compute();
          if (!computed) return null;
          const computedStampKey = formatStamp(computed.stamp);
          const entry: CachedJsonEntry = {
            body: JSON.stringify(computed.payload),
            etag: tagFor(computedStampKey, key),
          };
          if (currentStamp === null || currentStamp === computedStampKey) {
            currentStamp = computedStampKey;
            stampCheckedAt = Date.now();
            store(key, computedStampKey, entry);
          }
          return entry;
        })();
        inflight.set(flightKey, work);
      }

      let entry: CachedJsonEntry | null;
      try {
        entry = await work;
      } finally {
        if (inflight.get(flightKey) === work) inflight.delete(flightKey);
      }
      if (!entry) return { status: 'not_found' };
      if (ifNoneMatch && ifNoneMatch === entry.etag) {
        return { status: 'not_modified', etag: entry.etag };
      }
      return { status: 'ok', body: entry.body, etag: entry.etag };
    },
  };
}
