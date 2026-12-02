import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { PassThrough } from 'node:stream';
import { operationalFixture } from './helpers/operational-fixture.mjs';
import { clientModuleUrl } from './helpers/client-module.mjs';
import { projectWorkspace, workspaceLocation } from '../apps/api/src/workspace.mjs';
import { suggestedRoute } from '../apps/api/src/model.mjs';

const { brigadeStatus, brigadeCargo, brigadeTaskLabel, needsAccessCheck } = await import(
  clientModuleUrl(new URL('../apps/web/src/dispatch-guidance.ts', import.meta.url))
);
const workspace = (f, id) => {
  const d = f.store.read(),
    user = d.users.find((row) => row.id === f.brigade);
  return projectWorkspace(d, user, workspaceLocation(`/brigada/despachos/${id}`, user), 'test');
};

test('Brigada: retiro en cero conserva carga original y motivo, sin preparación pendiente ni custodia', () => {
  const f = operationalFixture();
  try {
    const id = f.authorize(f.accept(f.request(f.create(), 8)));
    f.run(f.brigade, 'WITHDRAW', {
      id,
      lines: [{ productId: 'frazada', quantity: 0 }],
      reason: 'Pinchazo de llanta de prueba',
    });
    const data = workspace(f, id),
      dispatch = data.dispatches[0],
      status = brigadeStatus(data, dispatch);
    assert.equal(dispatch.preparationPending, false);
    assert.equal(dispatch.custody.holder, null);
    assert.equal(status.closed, true);
    assert.equal(status.label, 'Retiro no realizado');
    assert.equal(brigadeTaskLabel(data, dispatch), 'Ver resultado');
    assert.equal(dispatch.withdrawal.reason, 'Pinchazo de llanta de prueba');
    assert.deepEqual(brigadeCargo(dispatch), [
      { productId: 'frazada', authorized: 8, withdrawn: 0, custody: 0 },
    ]);
    const before = f.store.read();
    assert.throws(
      () =>
        f.run(f.brigade, 'RESUME_DISPATCH', {
          id,
          reason: 'No debe reabrirse',
          location: 'Origen',
        }),
      (error) => error.status === 409,
    );
    assert.deepEqual(f.store.read(), before);
  } finally {
    f.store.close();
  }
});

test('Brigada: pausa, retiro parcial, llegada y conteo mantienen etapas y custodia distintas', () => {
  const f = operationalFixture();
  try {
    const id = f.authorize(f.accept(f.request(f.create(), 8)));
    f.run(f.brigade, 'DISPATCH_INCIDENT', {
      id,
      kind: 'INTERRUPCION',
      reason: 'Pausa temporal de prueba',
      location: 'Almacén',
    });
    let data = workspace(f, id);
    assert.equal(brigadeStatus(data, data.dispatches[0]).closed, false);
    assert.equal(brigadeStatus(data, data.dispatches[0]).label, 'Interrumpido');
    assert.equal(needsAccessCheck(data.dispatches[0]), true);
    f.run(f.brigade, 'VERIFY_ROUTE', {
      id,
      available: true,
      source: 'Comprobación sintética',
      location: 'Almacén',
    });
    f.run(f.brigade, 'RESUME_DISPATCH', { id, reason: 'Problema resuelto', location: 'Almacén' });
    f.run(f.brigade, 'WITHDRAW', {
      id,
      lines: [{ productId: 'frazada', quantity: 5 }],
      reason: 'Tres unidades no retiradas en el ensayo',
    });
    data = workspace(f, id);
    assert.equal(brigadeStatus(data, data.dispatches[0]).label, 'En camino');
    assert.deepEqual(brigadeCargo(data.dispatches[0]), [
      { productId: 'frazada', authorized: 8, withdrawn: 5, custody: 5 },
    ]);
    const origin = structuredClone(data.dispatches[0].originAtWithdrawal),
      route = structuredClone(suggestedRoute(f.store.read(), f.store.read().dispatches[0]));
    f.store.update((d) => {
      const warehouse = d.warehouses[0];
      warehouse.name = 'Nombre posterior';
      warehouse.position = [-5.18, -80.62];
      warehouse.geography.position = [-5.18, -80.62];
    });
    assert.deepEqual(workspace(f, id).dispatches[0].originAtWithdrawal, origin);
    assert.deepEqual(suggestedRoute(f.store.read(), f.store.read().dispatches[0]), route);
    f.run(f.brigade, 'ARRIVE', { id, location: 'Destino de ensayo' });
    data = workspace(f, id);
    assert.equal(brigadeStatus(data, data.dispatches[0]).label, 'Llegada registrada');
    f.run(f.representative, 'RECEIVE', {
      id,
      final: false,
      lines: [
        { productId: 'frazada', conforming: 2, damaged: 0, wrong: 0, missing: 0, reason: '' },
      ],
    });
    data = workspace(f, id);
    assert.equal(brigadeStatus(data, data.dispatches[0]).label, 'Conteo parcial');
    assert.equal(brigadeCargo(data.dispatches[0])[0].custody, 3);
    f.run(f.representative, 'RECEIVE', {
      id,
      version: data.receipts[0].version,
      final: true,
      lines: [
        { productId: 'frazada', conforming: 3, damaged: 0, wrong: 0, missing: 0, reason: '' },
      ],
    });
    data = workspace(f, id);
    assert.equal(brigadeStatus(data, data.dispatches[0]).label, 'Recepción confirmada');
    assert.equal(brigadeStatus(data, data.dispatches[0]).closed, true);
    assert.equal(brigadeCargo(data.dispatches[0])[0].custody, 0);
  } finally {
    f.store.close();
  }
});

test('Brigada: acceso vencido vuelve a requerir comprobación y una vista de consulta no ofrece operación', () => {
  const dispatch = {
    state: 'AUTORIZADO',
    routeVerificationRequired: false,
    routeVerificationExpiresAt: new Date(Date.now() - 1000).toISOString(),
    routeVerification: { available: true },
    lines: [],
  };
  assert.equal(needsAccessCheck(dispatch), true);
  assert.equal(
    brigadeTaskLabel(
      { receipts: [], responderAccessVersion: 1, user: { brigadePermissions: [] } },
      dispatch,
    ),
    'Ver traslado',
  );
});

test('Brigada: el detalle presenta el motivo, cantidades y resultado sin ejecutar acciones al consultar', async () => {
  const { createServer } = await import('vite'),
    { createElement } = await import('react'),
    { renderToPipeableStream } = await import('react-dom/server');
  const f = operationalFixture(),
    previousLocation = globalThis.location,
    previousWindow = globalThis.window;
  const vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('../apps/web/', import.meta.url)),
    resolve: {
      alias: [
        {
          find: /^leaflet$/,
          replacement: fileURLToPath(new URL('./helpers/leaflet-ssr.mjs', import.meta.url)),
        },
      ],
    },
    server: { middlewareMode: true, hmr: false, ws: false },
    appType: 'custom',
  });
  try {
    const id = f.authorize(f.accept(f.request(f.create(), 8)));
    f.run(f.brigade, 'WITHDRAW', {
      id,
      lines: [{ productId: 'frazada', quantity: 0 }],
      reason: 'Pinchazo visible en la ficha',
    });
    globalThis.location = new URL(`http://localhost/brigada/despachos/${id}?emergency=all`);
    globalThis.window = { location: globalThis.location };
    const { BrigadeDispatchDetail } = await vite.ssrLoadModule('/src/BrigadaPages.tsx');
    const before = f.store.read(),
      data = {
        ...workspace(f, id),
        map: {
          tileUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
          attribution: '© OpenStreetMap',
        },
      };
    const html = await new Promise((resolve, reject) => {
      let html = '';
      const output = new PassThrough();
      output.on('data', (chunk) => {
        html += chunk;
      });
      output.on('end', () => resolve(html));
      const stream = renderToPipeableStream(
        createElement(BrigadeDispatchDetail, {
          data,
          id,
          busy: false,
          command: () => {
            throw Error('Una consulta no debe operar');
          },
        }),
        { onAllReady: () => stream.pipe(output), onError: reject },
      );
    });
    assert.match(html, /Retiro no realizado/);
    assert.match(html, /Pinchazo visible en la ficha/);
    assert.match(html, /Frazada/);
    assert.match(html, /Autorizado/);
    assert.match(html, /Retirado/);
    assert.match(html, /En custodia/);
    assert.ok(
      html.indexOf('Resultado de la carga') <
        html.indexOf('Consultar origen, destino y recorrido registrado'),
    );
    assert.doesNotMatch(html, /aria-label="Recorrido del traslado"/);
    assert.doesNotMatch(
      html,
      /Preparación pendiente|Traslado finalizado\.|Registrar llegada|Confirmar retiro completo/,
    );
    assert.deepEqual(f.store.read(), before);
  } finally {
    await vite.close();
    f.store.close();
    if (previousLocation === undefined) delete globalThis.location;
    else globalThis.location = previousLocation;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});
