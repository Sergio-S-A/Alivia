import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.ts';
import type { Pool } from '../src/infra/database.ts';
import { createPublicCache } from '../src/infra/read-cache.ts';

function fakePool(getStamp: () => { revision: string; installation: string }) {
  let queries = 0;
  const pool = {
    async query() {
      queries++;
      return { rows: [getStamp()], rowCount: 1 };
    },
  } as unknown as Pool;
  return { pool, count: () => queries };
}

test('createPublicCache caches hits, coalesces concurrent reads, skips DB within TTL and invalidates on writes', async () => {
  let stamp = { revision: '10', installation: 'inst-1' };
  const db = fakePool(() => stamp);
  const cache = createPublicCache({ ttlMs: 5_000, maxEntries: 2 });
  let computes = 0;

  const compute = async (label: string) => {
    computes++;
    await new Promise((resolve) => setTimeout(resolve, 15));
    return { payload: { label, rev: stamp.revision }, stamp: { ...stamp } };
  };

  // 1. Concurrent cold requests coalesce into 1 compute
  const [a, b, c] = await Promise.all([
    cache.serve('summary', undefined, db.pool, () => compute('summary')),
    cache.serve('summary', undefined, db.pool, () => compute('summary')),
    cache.serve('summary', undefined, db.pool, () => compute('summary')),
  ]);
  assert.equal(a.status, 'ok');
  assert.equal(b.status, 'ok');
  assert.equal(c.status, 'ok');
  assert.equal(a.etag, b.etag);
  assert.equal(computes, 1);

  // 2. Subsequent read within TTL hits RAM with 0 DB queries and 0 computes
  const queriesBeforeHit = db.count();
  const hit = await cache.serve('summary', undefined, db.pool, () => compute('summary'));
  assert.equal(hit.status, 'ok');
  assert.equal(hit.etag, a.etag);
  assert.equal(db.count(), queriesBeforeHit);
  assert.equal(computes, 1);

  // 3. Matching If-None-Match returns 304 without running compute
  const notModified = await cache.serve('summary', a.etag, db.pool, () => compute('summary'));
  assert.equal(notModified.status, 'not_modified');
  assert.equal(notModified.etag, a.etag);
  assert.equal(computes, 1);

  // 4. Local write invalidates immediately even inside TTL
  stamp = { revision: '11', installation: 'inst-1' };
  cache.invalidate();
  const afterWrite = await cache.serve('summary', a.etag, db.pool, () => compute('summary'));
  assert.equal(afterWrite.status, 'ok');
  assert.notEqual(afterWrite.etag, a.etag);
  assert.equal(JSON.parse(afterWrite.body).rev, '11');
  assert.equal(computes, 2);

  // 5. Cold cache with matching If-None-Match still short-circuits to 304 without compute
  const coldCache = createPublicCache({ ttlMs: 0 });
  const cold304 = await coldCache.serve('summary', afterWrite.etag, db.pool, () =>
    compute('summary'),
  );
  assert.equal(cold304.status, 'not_modified');
  assert.equal(computes, 2);

  // 6. 404 (null) results are never cached
  const miss1 = await cache.serve('track:ALV-NOPE01', undefined, db.pool, async () => null);
  const miss2 = await cache.serve('track:ALV-NOPE01', undefined, db.pool, async () => null);
  assert.equal(miss1.status, 'not_found');
  assert.equal(miss2.status, 'not_found');

  // 7. Bounded maxEntries evicts oldest entries cleanly
  await cache.serve('cases:p1', undefined, db.pool, () => compute('p1'));
  await cache.serve('cases:p2', undefined, db.pool, () => compute('p2'));
  assert.equal(computes, 4);
  // 'summary' was evicted (maxEntries=2), so serving without If-None-Match recomputes
  await cache.serve('summary', undefined, db.pool, () => compute('summary'));
  assert.equal(computes, 5);
});

test('/api/live touches zero DB queries and /api/territory/* serves cacheable responses with ETag 304', async () => {
  let dbCalls = 0;
  const mockPool = {
    async query() {
      dbCalls++;
      throw new Error('DB should not be called by /api/live or /api/territory/*');
    },
  } as unknown as Pool;

  const app = await buildApp({
    pool: mockPool,
    origin: 'http://127.0.0.1:4191',
    invitationSecret: 'test-invitation-secret-at-least-32-chars',
    docsEnabled: false,
  });

  try {
    const liveGet = await app.inject({ method: 'GET', url: '/api/live' });
    assert.equal(liveGet.statusCode, 200);
    assert.deepEqual(liveGet.json(), { ok: true });
    assert.equal(liveGet.headers['cache-control'], 'no-store');

    const liveHead = await app.inject({ method: 'HEAD', url: '/api/live' });
    assert.equal(liveHead.statusCode, 200);

    const dep1 = await app.inject({ method: 'GET', url: '/api/territory/departments' });
    assert.equal(dep1.statusCode, 200);
    assert.equal(dep1.headers['cache-control'], 'public, max-age=86400');
    assert.ok(dep1.headers.etag);

    const dep304 = await app.inject({
      method: 'GET',
      url: '/api/territory/departments',
      headers: { 'if-none-match': String(dep1.headers.etag) },
    });
    assert.equal(dep304.statusCode, 304);
    assert.equal(dep304.headers['cache-control'], 'public, max-age=86400');

    const search1 = await app.inject({ method: 'GET', url: '/api/territory/search?q=piura' });
    assert.equal(search1.statusCode, 200);
    assert.equal(search1.headers['cache-control'], 'public, max-age=86400');
    assert.ok(search1.headers.etag);

    const locate1 = await app.inject({
      method: 'GET',
      url: '/api/territory/locate?lat=-5.1945&lng=-80.6328',
    });
    assert.equal(locate1.statusCode, 200);
    assert.equal(locate1.headers['cache-control'], 'public, max-age=3600');
    assert.ok(locate1.headers.etag);

    assert.equal(dbCalls, 0);
  } finally {
    await app.close();
  }
});
