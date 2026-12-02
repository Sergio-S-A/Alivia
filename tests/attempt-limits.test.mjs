import assert from 'node:assert/strict';
import test from 'node:test';
import { AttemptLimits } from '../apps/api/src/attempt-limits.mjs';

test('los intentos por cuenta y conexión mantienen ventanas independientes', () => {
  const attempts = new AttemptLimits();
  attempts.record('cuenta', 100, 900);
  attempts.record('conexion', 100, 60);
  attempts.record('cuenta', 120, 900);
  attempts.record('conexion', 120, 60);
  assert.deepEqual(attempts.current('cuenta', 159), { count: 2, until: 1000 });
  assert.deepEqual(attempts.current('conexion', 159), { count: 2, until: 160 });

  attempts.clear('cuenta');
  assert.equal(attempts.current('cuenta', 159), undefined);
  assert.equal(attempts.current('conexion', 159).count, 2);
  assert.equal(attempts.current('conexion', 160), undefined);

  attempts.record('conexion', 161, 60);
  attempts.removeExpired(221);
  assert.equal(attempts.current('conexion', 200), undefined);
});
