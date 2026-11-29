import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { clientModuleUrl } from './helpers/client-module.mjs';
import { emergencyFixture } from './helpers/emergency-fixture.mjs';
import { projectWorkspace, workspaceLocation } from '../server/workspace.mjs';

const { communityRequestStages } = await import(
  clientModuleUrl(new URL('../src/request-progress.ts', import.meta.url))
);

test('communityRequestStages refleja exactamente las 5 etapas del ciclo de ayuda en Comunidad', () => {
  const f = emergencyFixture();
  try {
    const event = f.create();
    const requestId = f.request(event, 4);
    const readForCom = () => {
      const d = f.store.read();
      const user = d.users.find(u => u.id === f.representative);
      const data = projectWorkspace(d, user, workspaceLocation(`/comuna/solicitudes/${requestId}`, user), 'test');
      const request = data.requests.find(r => r.id === requestId);
      const dispatch = data.dispatches.find(x => x.requestId === requestId);
      return { data, request, dispatch };
    };

    // 1. Registrada sin aporte confirmado
    let snap = readForCom();
    assert.deepEqual(
      communityRequestStages(snap.data, snap.request, snap.dispatch).map(s => s.status),
      ['done', 'current', 'pending', 'pending', 'pending'],
    );

    // 2. Aporte confirmado por ONG, aún sin preparar
    const assignmentId = f.accept(requestId);
    snap = readForCom();
    assert.deepEqual(
      communityRequestStages(snap.data, snap.request, snap.dispatch).map(s => s.status),
      ['done', 'done', 'current', 'pending', 'pending'],
    );

    // 3. Preparado y autorizado para retiro de brigada
    const dispatchId = f.authorize(assignmentId);
    snap = readForCom();
    assert.deepEqual(
      communityRequestStages(snap.data, snap.request, snap.dispatch).map(s => s.status),
      ['done', 'done', 'done', 'current', 'pending'],
    );

    // 4. Retirado y llegada registrada -> esperando confirmación de comunidad
    f.run(f.brigade, 'VERIFY_ROUTE', { id: dispatchId, available: true, source: 'Prueba', location: 'Origen' });
    f.run(f.brigade, 'WITHDRAW', { id: dispatchId, complete: true });
    f.run(f.brigade, 'ARRIVE', { id: dispatchId });
    snap = readForCom();
    assert.deepEqual(
      communityRequestStages(snap.data, snap.request, snap.dispatch).map(s => s.status),
      ['done', 'done', 'done', 'done', 'current'],
    );

    // 5. Recepción final confirmada -> todas las etapas completas
    f.run(f.representative, 'RECEIVE', {
      id: dispatchId,
      final: true,
      lines: [{ productId: 'frazada', conforming: 4, damaged: 0, missing: 0, wrong: 0, reason: '' }],
    });
    snap = readForCom();
    assert.deepEqual(
      communityRequestStages(snap.data, snap.request, snap.dispatch).map(s => s.status),
      ['done', 'done', 'done', 'done', 'done'],
    );
  } finally {
    f.store.close();
  }
});

test('manifest.webmanifest es válido y todos los íconos PWA existen en public/', () => {
  const publicDir = fileURLToPath(new URL('../public', import.meta.url));
  const manifestPath = `${publicDir}/manifest.webmanifest`;
  assert.ok(existsSync(manifestPath));
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.short_name, 'Alivía');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.theme_color, '#0a5c6b');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);
  for (const icon of manifest.icons) {
    assert.ok(existsSync(`${publicDir}${icon.src}`), `Falta ícono PWA ${icon.src}`);
  }
});

test('AccessTypeField oculta Defensa Civil del login genérico y RequestOverview renderiza la barra de 5 pasos', async () => {
  const { createServer } = await import('vite');
  const f = emergencyFixture();
  const previousLocation = globalThis.location;
  const vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    resolve: {
      alias: [{ find: /^leaflet$/, replacement: fileURLToPath(new URL('./helpers/leaflet-ssr.mjs', import.meta.url)) }],
    },
    server: { middlewareMode: true, hmr: false, ws: false },
    appType: 'custom',
  });
  try {
    globalThis.location = new URL('http://localhost/comuna/solicitudes');
    const { AccessTypeField } = await vite.ssrLoadModule('/src/IdentityFields.tsx');
    const { default: RequestOverview } = await vite.ssrLoadModule('/src/RequestOverview.tsx');
    const { Header, WorkspaceRefreshContext } = await vite.ssrLoadModule('/src/ui.tsx');

    const headerHtml = renderToStaticMarkup(
      createElement(
        WorkspaceRefreshContext.Provider,
        { value: { refresh: () => {}, refreshing: false, checkedAt: new Date(), unavailable: false } },
        createElement(Header, { title: 'Mi comunidad' }),
      ),
    );
    assert.doesNotMatch(headerHtml, /page-refresh|Actualizar/);

    const selectorHtml = renderToStaticMarkup(
      createElement(AccessTypeField, { value: 'COM', change: () => {} }),
    );
    assert.match(selectorHtml, /Comunidad/);
    assert.match(selectorHtml, /ONG/);
    assert.match(selectorHtml, /Brigada/);
    assert.doesNotMatch(selectorHtml, /Defensa Civil|value="DC"/);

    const requestId = f.request(f.create(), 3);
    const d = f.store.read();
    const user = d.users.find(u => u.id === f.representative);
    const data = projectWorkspace(d, user, workspaceLocation(`/comuna/solicitudes/${requestId}`, user), 'test');
    const request = data.requests.find(r => r.id === requestId);
    const overviewHtml = renderToStaticMarkup(
      createElement(RequestOverview, { data, request }),
    );
    assert.match(overviewHtml, /class="request-stages"/);
    assert.match(overviewHtml, /Registrada/);
    assert.match(overviewHtml, /Aporte/);
    assert.match(overviewHtml, /Preparada/);
    assert.match(overviewHtml, /En camino/);
    assert.match(overviewHtml, /Recibida/);
  } finally {
    globalThis.location = previousLocation;
    await vite.close();
    f.store.close();
  }
});
