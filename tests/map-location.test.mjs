import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transpileModule, ModuleKind, ScriptTarget } from 'typescript';

// Exercise the browser helper without requesting a real person's position in automated tests.
const source = readFileSync(new URL('../apps/web/src/map-location.ts', import.meta.url), 'utf8');
const compiled = transpileModule(source, {
  compilerOptions: { module: ModuleKind.ESNext, target: ScriptTarget.ES2022 },
}).outputText;
const { isMapPosition, requestCurrentLocation } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`
);
const example = {
  coords: { latitude: -5.1773764, longitude: -80.639293, accuracy: 25 },
  timestamp: 1791600000000,
};

test('los marcadores omiten coordenadas ausentes o inválidas sin inventar un punto', () => {
  for (const point of [
    null,
    undefined,
    [],
    [0],
    [NaN, -80],
    [-5, Infinity],
    ['-5', '-80'],
    [-91, -80],
    [-5, 181],
  ])
    assert.equal(isMapPosition(point), false);
  assert.equal(isMapPosition([-5.1773764, -80.639293]), true);
  assert.equal(isMapPosition([0, 0]), true);
});

test('sin contexto seguro o API disponible no se solicita permiso', async () => {
  let calls = 0;
  const api = {
    getCurrentPosition() {
      calls++;
    },
  };
  await assert.rejects(
    requestCurrentLocation(api, false, new AbortController().signal),
    /HTTPS o localhost/,
  );
  await assert.rejects(
    requestCurrentLocation(undefined, true, new AbortController().signal),
    /no ofrece geolocalización/,
  );
  assert.equal(calls, 0);
});

test('la consulta explícita obtiene una posición puntual y precisión sin seguimiento continuo', async () => {
  let calls = 0,
    options;
  const api = {
    getCurrentPosition(success, error, requested) {
      calls++;
      options = requested;
      queueMicrotask(() => success(example));
    },
    watchPosition() {
      throw new Error('No debe iniciar seguimiento.');
    },
  };
  const result = await requestCurrentLocation(api, true, new AbortController().signal);
  assert.deepEqual(result, {
    position: [-5.1773764, -80.639293],
    accuracy: 25,
    capturedAt: example.timestamp,
  });
  assert.equal(calls, 1);
  assert.equal(options.maximumAge, 0);
  assert.ok(options.timeout > 0 && options.timeout <= 15000);
});

test('rechazo de permiso, posición no disponible y espera agotada producen errores recuperables', async (t) => {
  for (const [code, message] of [
    [1, /Permiso.*denegado/],
    [2, /No se pudo obtener/],
    [3, /tardó demasiado/],
  ]) {
    await t.test(`error del navegador ${code}`, async () => {
      const api = {
        getCurrentPosition(success, failure) {
          queueMicrotask(() => failure({ code }));
        },
      };
      await assert.rejects(
        requestCurrentLocation(api, true, new AbortController().signal),
        (error) => message.test(error.message) && /mapa sigue disponible/.test(error.message),
      );
    });
  }
  await assert.rejects(
    requestCurrentLocation(
      {
        getCurrentPosition() {
          throw new DOMException('Blocked', 'SecurityError');
        },
      },
      true,
      new AbortController().signal,
    ),
    /Permiso.*denegado/,
  );
});

test('un proveedor no puede generar un marcador con valores geográficos o precisión inválidos', async () => {
  for (const coords of [
    { ...example.coords, latitude: 95 },
    { ...example.coords, longitude: NaN },
    { ...example.coords, accuracy: -1 },
  ]) {
    const api = {
      getCurrentPosition(success) {
        queueMicrotask(() => success({ ...example, coords }));
      },
    };
    await assert.rejects(
      requestCurrentLocation(api, true, new AbortController().signal),
      /No se pudo obtener/,
    );
  }
});

test('cancelar o abandonar la vista descarta también una respuesta tardía del navegador', async () => {
  const controller = new AbortController();
  let delayed;
  const pending = requestCurrentLocation(
    {
      getCurrentPosition(success) {
        delayed = success;
      },
    },
    true,
    controller.signal,
  );
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  delayed(example);
  await assert.rejects(pending, { name: 'AbortError' });
});

test('una consulta ya cancelada no vuelve a solicitar geolocalización', async () => {
  const controller = new AbortController();
  controller.abort();
  const api = {
    getCurrentPosition() {
      assert.fail('No debe solicitar permiso después de cancelar.');
    },
  };
  await assert.rejects(requestCurrentLocation(api, true, controller.signal), {
    name: 'AbortError',
  });
});
