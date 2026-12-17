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

function stripWeakPrefix(tag: string) {
  return tag.startsWith('W/') || tag.startsWith('w/') ? tag.slice(2).trim() : tag;
}

export function etagMatches(ifNoneMatch: string | string[] | undefined, etag: string): boolean {
  if (!ifNoneMatch) return false;
  const header = Array.isArray(ifNoneMatch) ? ifNoneMatch.join(',') : ifNoneMatch;
  const target = stripWeakPrefix(etag.trim());
  for (const raw of header.split(',')) {
    const token = raw.trim();
    if (!token) continue;
    if (token === '*') return true;
    if (stripWeakPrefix(token) === target) return true;
  }
  return false;
}

export async function readPublicStamp(db: Queryable): Promise<PublicStamp> {
  const { rows } = await db.query<PublicStamp>(
    `SELECT
      coalesce((SELECT max(seq) FROM audit.events WHERE event_type <> 'EVIDENCIA_CONSULTADA'), 0)::text AS revision,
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

interface ParsedStamp {
  key: string;
  revision: bigint;
  installation: string;
}

function parseStamp(stamp: PublicStamp): ParsedStamp {
  let revision: bigint;
  try {
    revision = BigInt(stamp.revision);
  } catch {
    revision = 0n;
  }
  return {
    key: `${stamp.revision}:${stamp.installation}`,
    revision,
    installation: stamp.installation,
  };
}

function isNewerStamp(candidate: ParsedStamp, current: ParsedStamp): boolean {
  if (candidate.installation !== current.installation) return true;
  return candidate.revision > current.revision;
}

export function createPublicCache(options?: {
  ttlMs?: number;
  maxEntries?: number;
}): PublicReadCache {
  const ttlMs = options?.ttlMs ?? 0;
  const maxEntries = options?.maxEntries ?? 64;
  let epoch = 0;
  let current: ParsedStamp | null = null;
  let stampCheckedAt = 0;
  const entries = new Map<string, CachedJsonEntry>();
  const inflight = new Map<string, Promise<CachedJsonEntry | null>>();

  const cacheVersion = process.env.ALIVIA_RELEASE_ID
    ? `pub:v7:${process.env.ALIVIA_RELEASE_ID}`
    : 'pub:v7';
  const tagFor = (stampKey: string, key: string) => weakEtag(`${cacheVersion}|${stampKey}|${key}`);

  function store(key: string, stampKey: string, entry: CachedJsonEntry) {
    if (current !== null && current.key !== stampKey) return;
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
      epoch++;
      current = null;
      stampCheckedAt = 0;
      entries.clear();
    },

    async serve(key, ifNoneMatch, pool, compute) {
      const now = Date.now();
      let activeStamp = current;
      if (activeStamp === null || ttlMs <= 0 || now - stampCheckedAt >= ttlMs) {
        const readEpoch = epoch;
        const latest = parseStamp(await readPublicStamp(pool));
        if (epoch === readEpoch) {
          if (current === null || isNewerStamp(latest, current)) {
            if (current !== null && current.key !== latest.key) entries.clear();
            current = latest;
          }
          stampCheckedAt = Date.now();
          activeStamp = current;
        } else {
          activeStamp = latest;
        }
      }

      const expectedTag = tagFor(activeStamp.key, key);
      const cached = current?.key === activeStamp.key ? entries.get(key) : undefined;
      const matchAny = ifNoneMatch?.split(',').some((tag) => tag.trim() === '*');
      if ((!matchAny || cached) && etagMatches(ifNoneMatch, expectedTag)) {
        return { status: 'not_modified', etag: expectedTag };
      }
      if (cached) return { status: 'ok', body: cached.body, etag: cached.etag };

      const startEpoch = epoch;
      const flightKey = `${startEpoch}|${activeStamp.key}|${key}`;
      let work = inflight.get(flightKey);
      if (!work) {
        work = (async () => {
          const computed = await compute();
          if (!computed) return null;
          const computedStamp = parseStamp(computed.stamp);
          const entry: CachedJsonEntry = {
            body: JSON.stringify(computed.payload),
            etag: tagFor(computedStamp.key, key),
          };
          if (epoch === startEpoch) {
            if (current === null) {
              current = computedStamp;
              stampCheckedAt = Date.now();
              store(key, computedStamp.key, entry);
            } else if (current.key === computedStamp.key) {
              store(key, computedStamp.key, entry);
            } else if (isNewerStamp(computedStamp, current)) {
              current = computedStamp;
              entries.clear();
              stampCheckedAt = Date.now();
              store(key, computedStamp.key, entry);
            }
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
      if (etagMatches(ifNoneMatch, entry.etag)) {
        return { status: 'not_modified', etag: entry.etag };
      }
      return { status: 'ok', body: entry.body, etag: entry.etag };
    },
  };
}
