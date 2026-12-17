import assert from 'node:assert/strict';
import test from 'node:test';
import { config } from '../src/infra/config.ts';
import { connect } from '../src/infra/database.ts';

const demo = {
  ALIVIA_DATABASE_URL: 'postgresql://127.0.0.1/alivia_test',
  ALIVIA_INVITATION_SECRET: 's'.repeat(32),
};

test('acepta orígenes de demostración y HTTPS sin alterar los secretos', () => {
  const local = config(demo);
  assert.equal(local.origin, 'http://127.0.0.1:4191');
  assert.equal(local.invitationSecret, demo.ALIVIA_INVITATION_SECRET);
  assert.equal(local.trustProxy, false);
  const configured = config({
    ...demo,
    ALIVIA_API_ORIGIN: 'https://ejemplo.test/',
    ALIVIA_SETUP_TOKEN: 's'.repeat(32),
    ALIVIA_R2_ENDPOINT: 'http://127.0.0.1:9000',
    ALIVIA_R2_BUCKET: 'demo',
    ALIVIA_R2_ACCESS_KEY_ID: 'ejemplo',
    ALIVIA_R2_SECRET_ACCESS_KEY: 'ejemplo',
  });
  assert.equal(configured.origin, 'https://ejemplo.test');
  assert.equal(configured.storage?.endpoint, 'http://127.0.0.1:9000');
});

test('rechaza configuración incompleta sin imprimir valores', () => {
  for (const [key, value] of Object.entries({
    ALIVIA_INVITATION_SECRET: ' '.repeat(32),
    ALIVIA_SETUP_TOKEN: 'clave-de-prueba'.padEnd(32),
    ALIVIA_API_ORIGIN: 'https://ejemplo.test/?demo=clave-de-prueba',
    ALIVIA_PUBLIC_ORIGIN: 'https://ejemplo.test/#clave-de-prueba',
    ALIVIA_R2_ENDPOINT: 'endpoint no válido clave-de-prueba',
    ALIVIA_TRUST_PROXY: '9999999999999999999999',
  })) {
    assert.throws(
      () => config({ ...demo, [key]: value }),
      (e: Error) => {
        assert(e.message.includes(key));
        assert(!e.message.includes('clave-de-prueba'));
        return true;
      },
      key,
    );
  }
});

test('el diagnóstico de la conexión conserva el código y omite los detalles del controlador', async (t) => {
  const pool = connect(demo.ALIVIA_DATABASE_URL);
  const logs = t.mock.method(console, 'error', () => {});
  try {
    pool.emit('error', Object.assign(new Error('mensaje de ejemplo'), { code: '08006' }));
    assert.deepEqual(logs.mock.calls[0].arguments, ['[alivia:pg-pool]', '08006']);
  } finally {
    await pool.end();
  }
});
