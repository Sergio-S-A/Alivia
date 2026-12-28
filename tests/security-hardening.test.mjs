import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createExportLimiter,
  createLoginGuard,
  ExportBusyError,
  hashIdentifier,
} from '../apps/api/src/infra/security.ts';

test('loginGuard bloquea password spraying por IP y fuerza bruta distribuida por cuenta con backoff', () => {
  let clock = 1_000_000;
  const guard = createLoginGuard({
    windowMs: 15 * 60 * 1000,
    maxFailuresPerIp: 4,
    accountThreshold: 3,
    maxTracked: 100,
    now: () => clock,
  });

  // 1. Password spraying: 1 IP probando 4 usuarios distintos queda bloqueada al 5.º
  for (let i = 0; i < 4; i++) {
    assert.deepEqual(guard.check('10.0.0.1', `user.${i}`), { allowed: true });
    guard.recordFailure('10.0.0.1', `user.${i}`);
  }
  const ipBlocked = guard.check('10.0.0.1', 'user.nuevo');
  assert.equal(ipBlocked.allowed, false);
  if (!ipBlocked.allowed) {
    assert.equal(ipBlocked.scope, 'ip');
    assert.ok(ipBlocked.retryAfterSec > 0);
  }

  // 2. Fuerza bruta distribuida contra superadmin desde IPs distintas
  guard.recordFailure('10.0.1.1', 'SuperAdmin');
  guard.recordFailure('10.0.1.2', 'superadmin');
  const third = guard.recordFailure('10.0.1.3', ' superadmin ');
  assert.equal(third.accountFailures, 3);
  assert.equal(third.retryAfterSec, 30);

  const accBlocked = guard.check('10.0.1.99', 'superadmin');
  assert.equal(accBlocked.allowed, false);
  if (!accBlocked.allowed) {
    assert.equal(accBlocked.scope, 'account');
    assert.equal(accBlocked.retryAfterSec, 30);
  }

  // Al vencer el bloqueo temporal y autenticarse bien, se limpia el contador de la cuenta
  clock += 31_000;
  assert.deepEqual(guard.check('10.0.1.99', 'superadmin'), { allowed: true });
  guard.recordSuccess('10.0.1.99', 'superadmin');
  assert.equal(guard.recordFailure('10.0.1.99', 'superadmin').accountFailures, 1);

  // Hash de correlación sin exponer el username
  const digest = hashIdentifier(' SuperAdmin ');
  assert.match(digest, /^[0-9a-f]{8}$/);
  assert.equal(digest, hashIdentifier('superadmin'));
});

test('exportLimiter limita concurrencia, agrupa exports idénticos y limpia caché al invalidar', async () => {
  let clock = 5_000_000;
  const limiter = createExportLimiter({
    maxConcurrent: 2,
    retryAfterSec: 5,
    cacheTtlMs: 30_000,
    maxCacheBytes: 1024,
    now: () => clock,
  });

  let releaseA, releaseB;
  let callsA = 0;
  const workA = () =>
    new Promise((resolve) => {
      callsA++;
      releaseA = () => resolve(Buffer.from('PDF-A'));
    });
  const workB = () =>
    new Promise((resolve) => {
      releaseB = () => resolve(Buffer.from('PDF-B'));
    });

  // Dos descargas distintas en paralelo + una idéntica a A (se agrupa en vuelo)
  const p1 = limiter.run('pub:A', workA);
  const p1Coalesced = limiter.run('pub:A', workA);
  const p2 = limiter.run('pub:B', workB);

  // Una 3.ª descarga distinta con 2 slots ocupados -> ExportBusyError (503 + Retry-After)
  await assert.rejects(
    limiter.run('pub:C', async () => Buffer.from('PDF-C')),
    (error) =>
      error instanceof ExportBusyError && error.statusCode === 503 && error.retryAfterSec === 5,
  );

  releaseA();
  releaseB();
  const [r1, r1Same, r2] = await Promise.all([p1, p1Coalesced, p2]);
  assert.equal(callsA, 1);
  assert.equal(r1.body.toString(), 'PDF-A');
  assert.equal(r1Same.body.toString(), 'PDF-A');
  assert.equal(r1Same.cached, true);
  assert.equal(r2.body.toString(), 'PDF-B');

  // Hit de caché en 30s sin volver a ejecutar el generador
  const cachedHit = await limiter.run('pub:A', async () => {
    throw new Error('no debía regenerar');
  });
  assert.equal(cachedHit.cached, true);
  assert.equal(cachedHit.body.toString(), 'PDF-A');

  // Invalidación limpia caché inmediatamente
  limiter.invalidate();
  let callsAfterInvalidate = 0;
  const fresh = await limiter.run('pub:A', async () => {
    callsAfterInvalidate++;
    return Buffer.from('PDF-A2');
  });
  assert.equal(callsAfterInvalidate, 1);
  assert.equal(fresh.cached, false);
  assert.equal(fresh.body.toString(), 'PDF-A2');

  // Exports privados (cacheKey = null) nunca se cachean
  let privateCalls = 0;
  await limiter.run(null, async () => {
    privateCalls++;
    return Buffer.from('PRIV-1');
  });
  await limiter.run(null, async () => {
    privateCalls++;
    return Buffer.from('PRIV-2');
  });
  assert.equal(privateCalls, 2);
  assert.equal(limiter.stats().active, 0);
});
