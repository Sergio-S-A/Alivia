import { createHash } from 'node:crypto';
import { ApiError } from './database.ts';

const DEFAULT_LOGIN_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_MAX_FAILURES_PER_IP = 20;
const DEFAULT_ACCOUNT_LOCK_THRESHOLD = 5;
const DEFAULT_MAX_TRACKED = 4096;

export function hashIdentifier(value: string) {
  return createHash('sha256').update(value.trim().toLowerCase()).digest('hex').slice(0, 8);
}

interface IpWindow {
  count: number;
  resetAt: number;
}

interface AccountWindow {
  failures: number;
  resetAt: number;
  lockedUntil: number;
}

export interface LoginGuardOptions {
  windowMs?: number;
  maxFailuresPerIp?: number;
  accountThreshold?: number;
  maxTracked?: number;
  now?: () => number;
}

export type LoginGuardDecision =
  { allowed: true } | { allowed: false; scope: 'ip' | 'account'; retryAfterSec: number };

function pruneMap<T extends { resetAt: number }>(
  map: Map<string, T>,
  nowMs: number,
  maxTracked: number,
) {
  if (map.size < maxTracked) return;
  for (const [key, entry] of map) {
    if (entry.resetAt <= nowMs) map.delete(key);
  }
  while (map.size >= maxTracked) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

function accountLockDurationMs(failures: number, threshold: number) {
  if (failures < threshold) return 0;
  if (failures < threshold + 3) return 30_000;
  if (failures < threshold + 7) return 120_000;
  return 300_000;
}

export function createLoginGuard(options: LoginGuardOptions = {}) {
  const windowMs = options.windowMs ?? DEFAULT_LOGIN_WINDOW_MS;
  const maxFailuresPerIp = options.maxFailuresPerIp ?? DEFAULT_MAX_FAILURES_PER_IP;
  const accountThreshold = options.accountThreshold ?? DEFAULT_ACCOUNT_LOCK_THRESHOLD;
  const maxTracked = options.maxTracked ?? DEFAULT_MAX_TRACKED;
  const now = options.now ?? Date.now;

  const byIp = new Map<string, IpWindow>();
  const byAccount = new Map<string, AccountWindow>();

  function normalizeAccount(username: string) {
    return username.trim().toLowerCase();
  }

  return {
    check(ip: string, username: string): LoginGuardDecision {
      const nowMs = now();
      const ipEntry = byIp.get(ip);
      if (ipEntry) {
        if (ipEntry.resetAt <= nowMs) byIp.delete(ip);
        else if (ipEntry.count >= maxFailuresPerIp) {
          return {
            allowed: false,
            scope: 'ip',
            retryAfterSec: Math.max(1, Math.ceil((ipEntry.resetAt - nowMs) / 1000)),
          };
        }
      }

      const account = normalizeAccount(username);
      if (account) {
        const accEntry = byAccount.get(account);
        if (accEntry) {
          if (accEntry.resetAt <= nowMs && accEntry.lockedUntil <= nowMs) {
            byAccount.delete(account);
          } else if (accEntry.lockedUntil > nowMs) {
            return {
              allowed: false,
              scope: 'account',
              retryAfterSec: Math.max(1, Math.ceil((accEntry.lockedUntil - nowMs) / 1000)),
            };
          }
        }
      }

      return { allowed: true };
    },

    recordFailure(ip: string, username: string) {
      const nowMs = now();
      pruneMap(byIp, nowMs, maxTracked);
      const currentIp = byIp.get(ip);
      const ipCount = currentIp && currentIp.resetAt > nowMs ? currentIp.count + 1 : 1;
      const ipResetAt =
        currentIp && currentIp.resetAt > nowMs ? currentIp.resetAt : nowMs + windowMs;
      byIp.set(ip, { count: ipCount, resetAt: ipResetAt });

      const account = normalizeAccount(username);
      let accountFailures = 0;
      let lockMs = 0;
      if (account) {
        pruneMap(byAccount, nowMs, maxTracked);
        const currentAcc = byAccount.get(account);
        accountFailures = currentAcc && currentAcc.resetAt > nowMs ? currentAcc.failures + 1 : 1;
        lockMs = accountLockDurationMs(accountFailures, accountThreshold);
        byAccount.set(account, {
          failures: accountFailures,
          resetAt: currentAcc && currentAcc.resetAt > nowMs ? currentAcc.resetAt : nowMs + windowMs,
          lockedUntil: lockMs > 0 ? nowMs + lockMs : 0,
        });
      }

      return {
        ipFailures: ipCount,
        accountFailures,
        retryAfterSec: lockMs > 0 ? Math.ceil(lockMs / 1000) : 0,
      };
    },

    recordSuccess(_ip: string, username: string) {
      const account = normalizeAccount(username);
      if (account) byAccount.delete(account);
    },
  };
}

export type LoginGuard = ReturnType<typeof createLoginGuard>;

export class ExportBusyError extends ApiError {
  readonly retryAfterSec: number;
  constructor(retryAfterSec: number) {
    super(503, 'Hay varias descargas en curso. Reintenta en unos segundos.');
    this.retryAfterSec = retryAfterSec;
  }
}

interface ExportCacheEntry<T> {
  body: T;
  bytes: number;
  expiresAt: number;
}

export interface ExportLimiterOptions {
  maxConcurrent?: number;
  retryAfterSec?: number;
  cacheTtlMs?: number;
  maxCacheBytes?: number;
  maxEntries?: number;
  now?: () => number;
}

function payloadByteLength(body: Buffer | string) {
  return typeof body === 'string' ? Buffer.byteLength(body, 'utf8') : body.byteLength;
}

export function createExportLimiter(options: ExportLimiterOptions = {}) {
  const maxConcurrent = options.maxConcurrent ?? 2;
  const retryAfterSec = options.retryAfterSec ?? 5;
  const cacheTtlMs = options.cacheTtlMs ?? 30_000;
  const maxCacheBytes = options.maxCacheBytes ?? 8 * 1024 * 1024;
  const maxEntries = options.maxEntries ?? 12;
  const now = options.now ?? Date.now;

  let active = 0;
  let totalBytes = 0;
  let generation = 0;
  const cache = new Map<string, ExportCacheEntry<Buffer | string>>();
  const inflight = new Map<string, Promise<Buffer | string>>();

  function evictExpired(nowMs: number) {
    for (const [key, entry] of cache) {
      if (entry.expiresAt <= nowMs) {
        totalBytes -= entry.bytes;
        cache.delete(key);
      }
    }
  }

  function store(key: string, body: Buffer | string, nowMs: number) {
    if (cacheTtlMs <= 0) return;
    const size = payloadByteLength(body);
    if (size > maxCacheBytes) return;
    evictExpired(nowMs);
    const existing = cache.get(key);
    if (existing) {
      totalBytes -= existing.bytes;
      cache.delete(key);
    }
    while (cache.size > 0 && (cache.size >= maxEntries || totalBytes + size > maxCacheBytes)) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      totalBytes -= cache.get(oldest)!.bytes;
      cache.delete(oldest);
    }
    cache.set(key, { body, bytes: size, expiresAt: nowMs + cacheTtlMs });
    totalBytes += size;
  }

  return {
    async run<T extends Buffer | string>(
      cacheKey: string | null,
      producer: () => Promise<T>,
    ): Promise<{ body: T; cached: boolean }> {
      const nowMs = now();
      if (cacheKey && cacheTtlMs > 0) {
        const hit = cache.get(cacheKey);
        if (hit && hit.expiresAt > nowMs) {
          return { body: hit.body as T, cached: true };
        }
        if (hit) {
          totalBytes -= hit.bytes;
          cache.delete(cacheKey);
        }
        const shared = inflight.get(cacheKey);
        if (shared) {
          return { body: (await shared) as T, cached: true };
        }
      }

      if (active >= maxConcurrent) throw new ExportBusyError(retryAfterSec);

      const startGen = generation;
      active++;
      const work = (async () => {
        const result = await producer();
        if (cacheKey && startGen === generation) store(cacheKey, result, now());
        return result;
      })();
      if (cacheKey) inflight.set(cacheKey, work);
      try {
        return { body: await work, cached: false };
      } finally {
        active--;
        if (cacheKey && inflight.get(cacheKey) === work) inflight.delete(cacheKey);
      }
    },

    invalidate() {
      generation++;
      cache.clear();
      totalBytes = 0;
    },

    stats() {
      return { active, cachedEntries: cache.size, cachedBytes: totalBytes };
    },
  };
}

export type ExportLimiter = ReturnType<typeof createExportLimiter>;
