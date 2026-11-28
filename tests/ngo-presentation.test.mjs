import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { PassThrough } from 'node:stream';
import { emergencyFixture } from './helpers/emergency-fixture.mjs';
import { clientModuleUrl } from './helpers/client-module.mjs';
import { projectWorkspace, workspaceLocation } from '../server/workspace.mjs';

const { emergencyContextDefault } = await import(clientModuleUrl(new URL('../src/emergency-context.ts', import.meta.url)));
const { ngoMapContext } = await import(clientModuleUrl(new URL('../src/ngo-workflow.ts', import.meta.url)));
function workspace(f, path, userId = f.ngo) {
  const d = f.store.read(), user = d.users.find(u => u.id === userId);
  return projectWorkspace(d, user, workspaceLocation(path, user), 'test');
}

test('ONG conserva el mismo ámbito predeterminado y permite filtrar sin ocultar las solicitudes independientes', () => {
  const f = emergencyFixture();
  try {
    const event = f.create(), request = f.request(event, 2); f.deliver(f.authorize(f.accept(request)));
    let e = f.store.read().emergencies.find(e => e.id === event);
    f.run(f.admin, 'CLOSE_EMERGENCY_ASSIGNMENTS', { id: event, version: e.version, reason: 'Cierre de regresión' });
    e = f.store.read().emergencies.find(e => e.id === event);
    f.run(f.admin, 'FINALIZE_EMERGENCY', { id: event, version: e.version, reason: 'Regresión completada' });
    f.request(undefined, 2);
    const before = f.store.read();
    for (const path of ['/ong/dashboard', '/ong/propuestas', '/ong/asignaciones', '/ong/despachos']) {
      const data = workspace(f, path);
      assert.equal(emergencyContextDefault(path), 'all'); assert.equal(data.workspace.emergencyContext, 'all');
      assert.equal(data.workspace.summary.requests, 2);
    }
    assert.equal(workspace(f, '/ong/dashboard?emergency=open').workspace.summary.requests, 2);
    assert.equal(workspace(f, `/ong/propuestas?emergency=${event}`).workspace.summary.requests, 1);
    assert.equal(workspace(f, '/ong/propuestas?emergency=none').workspace.summary.requests, 1);
    assert.equal(emergencyContextDefault('/comuna/dashboard'), 'all');
    assert.equal(workspace(f, '/comuna/dashboard', f.representative).workspace.emergencyContext, 'all');
    assert.deepEqual(f.store.read(), before);
  } finally { f.store.close(); }
});

test('el mapa de una entrega retirada no sitúa su origen en un almacén movido después', () => {
  const f = emergencyFixture();
  try {
    const dispatchId = f.authorize(f.accept(f.request(f.create(), 2))); f.deliver(dispatchId);
    const stored = f.store.read(), warehouse = stored.warehouses.find(w => w.id === f.warehouseId);
    const destination = structuredClone(stored.dispatches.find(x => x.id === dispatchId).destination);
    f.run(f.ngo, 'SAVE_WAREHOUSE', { id: warehouse.id, version: warehouse.version, name: warehouse.name,
      position: [-5.2, -80.64], reference: 'Punto sintético nuevo para regresión', locationConfirmed: true });
    const data = workspace(f, `/ong/despachos/${dispatchId}`), dispatch = data.dispatches.find(x => x.id === dispatchId);
    const map = ngoMapContext(data, undefined, dispatch);
    assert.deepEqual(map.warehouse.position, [-5.2, -80.64]); assert.equal(map.origin, undefined);
    assert.ok(dispatch.routeAtWithdrawal); assert.strictEqual(map.route, dispatch.routeAtWithdrawal);
    assert.equal(ngoMapContext(data, undefined, { ...dispatch, routeAtWithdrawal: undefined }).route, undefined);
    assert.deepEqual(dispatch.destination, destination);
    const waiting = { ...dispatch, state: 'AUTORIZADO', withdrawnAt: undefined, routeAtWithdrawal: undefined };
    assert.deepEqual(ngoMapContext(data, undefined, waiting).origin, map.warehouse.position);
  } finally { f.store.close(); }
});

test('la ficha ONG conserva solicitud, mapa abierto y acciones independientes al confirmar y autorizar', async () => {
  const { createServer } = await import('vite');
  const { createElement } = await import('react');
  const { renderToPipeableStream } = await import('react-dom/server');
  const f = emergencyFixture(), previousLocation = globalThis.location, previousWindow = globalThis.window;
  const vite = await createServer({ configFile: false, root: fileURLToPath(new URL('..', import.meta.url)),
    resolve: { alias: [{ find: /^leaflet$/, replacement: fileURLToPath(new URL('./helpers/leaflet-ssr.mjs', import.meta.url)) }] },
    server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
  const render = (Component, props) => new Promise((resolve, reject) => {
    let html = ''; const output = new PassThrough();
    output.on('data', chunk => { html += chunk; }); output.on('end', () => resolve(html)); output.on('error', reject);
    const stream = renderToPipeableStream(createElement(Component, props), { onAllReady: () => stream.pipe(output), onError: reject });
  });
  try {
    const request = f.request(f.create(), 5), proposal = f.store.read().proposals.find(p => p.requestId === request);
    const path = `/ong/propuestas/${proposal.id}`;
    globalThis.location = new URL(`http://localhost${path}`); globalThis.window = { location: globalThis.location };
    const { default: OperationCase } = await vite.ssrLoadModule('/src/OperationCase.tsx');
    const { default: EmergencyContext } = await vite.ssrLoadModule('/src/EmergencyContext.tsx');
    const { ProposalsPage } = await vite.ssrLoadModule('/src/OngPages.tsx');
    let commandCalls = 0;
    const props = () => ({ data: { ...workspace(f, path), map: { tileUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '© OpenStreetMap contributors' } }, busy: false, command: () => { commandCalls++; throw Error('Un render no debe ejecutar operaciones'); }, id: proposal.id, kind: 'propuestas' });
    const selector = await render(EmergencyContext, { data: workspace(f, '/ong/propuestas') });
    assert.match(selector, /<select/); assert.doesNotMatch(selector, /<details|Cambiar evento|Eventos abiertos/);
    const list = await render(ProposalsPage, { data: workspace(f, '/ong/propuestas') });
    assert.doesNotMatch(list, /priority-help|¿Por qué\?|Propuesta \/ destino|Evaluar aporte/);
    const beforePending = f.store.read();
    let html = await render(OperationCase, props());
    assert.match(html, /Solicitud SOL-001/); assert.match(html, /class="location-picker"/);
    assert.match(html, /Confirmar aporte/); assert.doesNotMatch(html, /Autorizar salida|Ver mapa|Situación y prioridad|Siguiente:/);
    assert.deepEqual(f.store.read(), beforePending);
    const assignment = f.accept(request), beforeReserved = f.store.read();
    html = await render(OperationCase, props());
    assert.match(html, /Solicitud SOL-001/); assert.match(html, /Dejar disponible para recojo/); assert.doesNotMatch(html, /Brigada responsable/);
    assert.doesNotMatch(html, /<h1>Aporte|Ver traslado|Confirmar aporte/); assert.deepEqual(f.store.read(), beforeReserved);
    f.authorize(assignment); const beforeAuthorized = f.store.read();
    html = await render(OperationCase, props());
    assert.match(html, /Solicitud SOL-001/); assert.match(html, /Productos por recoger/);
    assert.match(html, /Gestionar entrega/); assert.doesNotMatch(html, /Ver traslado|Confirmar aporte|Autorizar salida/);
    assert.equal(commandCalls, 0); assert.deepEqual(f.store.read(), beforeAuthorized);
  } finally {
    if (previousLocation === undefined) delete globalThis.location; else globalThis.location = previousLocation;
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
    await vite.close(); f.store.close();
  }
});

test('datos de ONG y Brigada abren en consulta; la cabecera da acceso sin otro módulo ni controles de edición permanentes', async () => {
  const { createServer } = await import('vite');
  const { createElement } = await import('react');
  const { renderToString } = await import('react-dom/server');
  const f = emergencyFixture(), previous = globalThis.location;
  const vite = await createServer({ configFile: false, root: fileURLToPath(new URL('..', import.meta.url)), server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
  try {
    const { NgoProfile } = await vite.ssrLoadModule('/src/NgoPages.tsx');
    const { BrigadeProfile } = await vite.ssrLoadModule('/src/BrigadePages.tsx');
    const { BrigadeFields } = await vite.ssrLoadModule('/src/ResponderForms.tsx');
    const { default: SessionIdentity, OrganizationDetailsContext } = await vite.ssrLoadModule('/src/SessionIdentity.tsx');
    const { default: EmergencyContext } = await vite.ssrLoadModule('/src/EmergencyContext.tsx');
    let calls = 0;
    const command = () => { calls++; throw Error('Consultar datos no puede guardar'); };
    const before = f.store.read();
    for (const [Component, actor, root] of [[NgoProfile, f.ngo, '/ong'], [BrigadeProfile, f.brigade, '/brigada']]) {
      globalThis.location = new URL(`http://localhost${root}/organizacion`);
      const data = workspace(f, root + '/organizacion', actor);
      for (const embedded of [false, true]) {
        const html = renderToString(createElement(Component, { data, busy: false, command, embedded }));
        assert.match(html, /Editar datos/); assert.match(html, /Contacto/);
        assert.doesNotMatch(html, /<form|<input|Guardar cambios/);
        if (embedded) assert.doesNotMatch(html, /<h1/);
        if (root === '/brigada') assert.match(html, /Registrar otra brigada/);
        const member = { ...data, user: { ...data.user, ngoRole: 'MEMBER', brigadeRole: 'MEMBER', ngoPermissions: [], brigadePermissions: [] } };
        const readonly = renderToString(createElement(Component, { data: member, busy: false, command, embedded }));
        assert.doesNotMatch(readonly, /Editar datos|<form|<input|Guardar cambios/);
      }
      const header = renderToString(createElement(OrganizationDetailsContext.Provider, { value: { expanded: false, open: command } }, createElement(SessionIdentity, { data })));
      assert.match(header, /<button[^>]*aria-label="Datos de /); assert.match(header, /aria-haspopup="dialog"/); assert.match(header, /aria-expanded="false"/);
      assert.equal((header.match(/<button/g) ?? []).length, 1);
    }
    const brigade = before.brigades[0];
    const editor = renderToString(createElement(BrigadeFields, { initial: brigade, draftKey: 'read-only-test', busy: false, label: 'Guardar cambios', save: command, cancel: command }));
    assert.match(editor, /<button class="btn primary" disabled="">Guardar cambios/);
    assert.match(editor, /autoFocus=""|autofocus=""/);
    const activeEmpty = workspace(f, '/ong/solicitudes?emergency=active');
    assert.equal(activeEmpty.emergencies.length, 0);
    const selector = renderToString(createElement(EmergencyContext, { data: activeEmpty }));
    assert.match(selector, /<select/); assert.match(selector, /value="all"/); assert.match(selector, /value="active" selected=""/); assert.match(selector, /Sin emergencia asociada/);
    assert.doesNotMatch(selector, /En curso o|<details/);
    assert.equal(calls, 0); assert.deepEqual(f.store.read(), before);
  } finally {
    if (previous === undefined) delete globalThis.location; else globalThis.location = previous;
    await vite.close(); f.store.close();
  }
});
