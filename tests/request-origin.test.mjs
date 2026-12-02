import test from 'node:test';
import assert from 'node:assert/strict';
import { allowsRequestOrigin } from '../apps/api/src/request-origin.mjs';

const origin = 'https://prueba-6202.brs.devtunnels.ms';
const forwarded = {
  socket: { remoteAddress: '127.0.0.1' },
  headers: {
    origin: 'http://localhost:6202',
    host: 'localhost:6202',
    'x-forwarded-host': 'prueba-6202.brs.devtunnels.ms',
    'x-forwarded-proto': 'https',
    'sec-fetch-site': 'same-origin',
  },
};

test('origen: conserva acceso directo al origen configurado y clientes sin Origin', () => {
  assert.equal(allowsRequestOrigin({ headers: { origin } }, origin, 6202), true);
  assert.equal(allowsRequestOrigin({ headers: {} }, origin, 6202), true);
  assert.equal(
    allowsRequestOrigin({ headers: { 'sec-fetch-site': 'same-origin' } }, origin, 6202),
    true,
  );
});

test('origen: rechaza procedencias externas de navegador aunque falte Origin', () => {
  for (const site of ['cross-site', 'same-site'])
    assert.equal(allowsRequestOrigin({ headers: { 'sec-fetch-site': site } }, origin, 6202), false);
});

test('origen: acepta el formulario del tunel publico reenviado por localhost', () => {
  assert.equal(allowsRequestOrigin(forwarded, origin, 6202), true);
  for (const address of ['::1', '::ffff:127.0.0.1'])
    assert.equal(
      allowsRequestOrigin({ ...forwarded, socket: { remoteAddress: address } }, origin, 6202),
      true,
    );
});

test('origen: rechaza solicitudes de otros sitios, proxies ajenos y cabeceras incompletas', () => {
  for (const changes of [
    { origin: 'https://ajeno.example' },
    { 'sec-fetch-site': 'cross-site' },
    { 'sec-fetch-site': 'same-site' },
    { 'sec-fetch-site': undefined },
    { 'x-forwarded-host': 'otro-6202.brs.devtunnels.ms' },
    { 'x-forwarded-proto': 'http' },
    { host: 'localhost:9999' },
    { origin: 'http://localhost:9999' },
    { 'x-forwarded-host': undefined },
  ])
    assert.equal(
      allowsRequestOrigin(
        { ...forwarded, headers: { ...forwarded.headers, ...changes } },
        origin,
        6202,
      ),
      false,
      JSON.stringify(changes),
    );
  assert.equal(
    allowsRequestOrigin({ ...forwarded, socket: { remoteAddress: '192.0.2.1' } }, origin, 6202),
    false,
  );
  assert.equal(allowsRequestOrigin(forwarded, 'http://127.0.0.1:6202', 6202), false);
});
