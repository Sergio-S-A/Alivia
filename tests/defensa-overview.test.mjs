import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emergencyFixture } from './helpers/emergency-fixture.mjs';
import { clientModuleUrl } from './helpers/client-module.mjs';
import { projectWorkspace, workspaceLocation } from '../server/workspace.mjs';
import { createSeed } from '../server/seed.mjs';
import { view } from '../server/model.mjs';
import { openStore } from '../server/database.mjs';

const { attentionSummary, attentionStatus, defensaReportLink, defensaHomeLink, defensaNavigationLink } = await import(clientModuleUrl(new URL('../src/defensa-overview.ts', import.meta.url)));
function workspace(f, path) {
  const data = f.store.read(), user = data.users.find(u => u.id === f.dc1);
  return projectWorkspace(data, user, workspaceLocation(path, user), 'overview-test');
}

test('Inicio DC y la ruta anterior conservan agregados completos, incidencias y geometría sin transferir las colecciones operativas', () => {
  const f = emergencyFixture();
  try {
    const a = f.create(), b = f.create({ hazardType: 'INCENDIO' });
    const requests = Array.from({ length: 8 }, (_, i) => f.request(a, i + 1));
    f.request(b, 4); f.request(null, 3);
    const dispatch = f.authorize(f.accept(requests[0]));
    f.run(f.brigade, 'DISPATCH_INCIDENT', { id: dispatch, kind: 'INTERRUPCION', reason: 'Incidencia controlada para comprobar agregados', location: 'Origen de ensayo' });
    const before = f.store.read();
    for (const [context, count, quantity, incidents] of [['all', 10, 43, 1], [a, 8, 36, 1], [b, 1, 4, 0], ['none', 1, 3, 0]]) {
      const home = workspace(f, `/defensa-civil/dashboard?emergency=${context}`), previousMap = workspace(f, `/defensa-civil/mapa?emergency=${context}`);
      assert.equal(home.workspace.summary.requests, count);
      assert.equal(home.workspace.territories[0].totals[0].requested, quantity);
      assert.equal(home.workspace.territories[0].incidents, incidents);
      assert.deepEqual(home.workspace.territories, previousMap.workspace.territories);
      assert.deepEqual(home.geographicScenarios, previousMap.geographicScenarios);
      assert.ok(home.geographicScenarios.length > 0, 'se conservan los escenarios y sus referencias aunque no tengan trazado calculado');
      assert.ok(home.geographicScenarios.every(s => s.origin.position.length === 2));
      for (const key of ['requests', 'assignments', 'proposals', 'dispatches', 'receipts', 'lots', 'movements']) assert.deepEqual(home[key], []);
      const summary = attentionSummary(home, [f.communeId]);
      assert.equal(summary.requests, count); assert.equal(summary.totals[0].unsatisfied, quantity); assert.equal(summary.incidents, incidents);
      assert.deepEqual(attentionSummary(home, ['no-disponible']), { requests: 0, fulfilled: 0, incidents: 0, totals: [] });
    }
    assert.deepEqual(f.store.read(), before);
  } finally { f.store.close(); }
});

test('Inicio DC permite consultar el resumen antes de montar el mapa y respeta el acceso directo', async () => {
  const { createServer } = await import('vite');
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { fileURLToPath } = await import('node:url');
  const f = emergencyFixture();
  const previousWindow = globalThis.window, previousLocation = globalThis.location;
  const root = fileURLToPath(new URL('..', import.meta.url));
  const vite = await createServer({ configFile: false, root,
    optimizeDeps: { noDiscovery: true, include: [] },
    resolve: { alias: [{ find: /^leaflet$/, replacement: fileURLToPath(new URL('./helpers/leaflet-ssr.mjs', import.meta.url)) }] },
    server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
  try {
    f.request(f.create(), 2);
    const { default: DefensaHome } = await vite.ssrLoadModule('/src/DefensaHome.tsx');
    const render = search => {
      const path = '/defensa-civil/dashboard' + search;
      globalThis.location = new URL('http://localhost' + path);
      globalThis.window = { location: globalThis.location };
      const data = { ...workspace(f, path), map: { tileUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '© OpenStreetMap' } };
      return renderToStaticMarkup(createElement(DefensaHome, { data }));
    };
    const plain = render('');
    assert.match(plain, /Ver reportes/);
    assert.ok(plain.indexOf('Ver reportes') < plain.indexOf('Ver mapa de atención'));
    assert.doesNotMatch(plain, /aria-label="Mapa de atención"/);
    assert.match(render('?map=1'), /aria-label="Mapa de atención"/);
  } finally {
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
    if (previousLocation === undefined) delete globalThis.location; else globalThis.location = previousLocation;
    await vite.close();
    f.store.close();
  }
});

test('la leyenda de atención distingue ausencia de reportes, llegada sin recepción y ayuda recibida conforme', () => {
  const f = emergencyFixture();
  try {
    const row = () => workspace(f, '/defensa-civil/dashboard').workspace.territories[0];
    assert.equal(attentionStatus(row()).label, 'Sin reportes');
    assert.equal(attentionStatus().label, 'Sin reportes');
    const dispatch = f.authorize(f.accept(f.request(f.create(), 2)));
    f.run(f.brigade, 'VERIFY_ROUTE', { id: dispatch, available: true, source: 'Comprobación sintética', location: 'Origen de ensayo' });
    f.run(f.brigade, 'WITHDRAW', { id: dispatch, complete: true });
    f.run(f.brigade, 'ARRIVE', { id: dispatch, location: 'Destino de ensayo' });
    assert.equal(attentionStatus(row()).label, 'Ayuda pendiente', 'una llegada no acredita recepción');
    f.run(f.representative, 'RECEIVE', { id: dispatch, final: true, observation: '', lines: [{ productId: 'frazada', conforming: 2, damaged: 0, missing: 0, wrong: 0, reason: '' }] });
    assert.equal(attentionStatus(row()).label, 'Ayuda recibida');
    assert.equal(attentionSummary(workspace(f, '/defensa-civil/dashboard'), [f.communeId]).fulfilled, 1);
  } finally { f.store.close(); }
});

test('los enlaces de Inicio, resumen e incidencias conservan la emergencia y traducen comunidad entre zone y zonaId', () => {
  for (const context of ['all', 'active', 'none', 'evento-seleccionado']) {
    const data = { workspace: { emergencyContext: context } };
    const reports = new URL(defensaReportLink(data, 'comunidad / seleccionada', 'rutas', true, true), 'http://localhost');
    assert.equal(reports.pathname, '/defensa-civil/informes');
    assert.equal(reports.searchParams.get('emergency'), context);
    assert.equal(reports.searchParams.get('zone'), 'comunidad / seleccionada');
    assert.equal(reports.searchParams.get('attention'), '1'); assert.equal(reports.searchParams.get('resumen'), '1');
    const home = new URL(defensaHomeLink(data, reports.searchParams.get('zone')), 'http://localhost');
    assert.equal(home.pathname, '/defensa-civil/dashboard'); assert.equal(home.searchParams.get('emergency'), context);
    assert.equal(home.searchParams.get('zonaId'), 'comunidad / seleccionada');
    assert.equal(new URL(defensaReportLink(data), 'http://localhost').searchParams.has('zone'), false);
    const fromMenu = new URL(defensaNavigationLink(data, 'reports', `?zonaId=comunidad-menu&emergency=${context}`), 'http://localhost');
    assert.equal(fromMenu.searchParams.get('zone'), 'comunidad-menu'); assert.equal(fromMenu.searchParams.get('emergency'), context);
    const back = new URL(defensaNavigationLink(data, 'home', fromMenu.search), 'http://localhost');
    assert.equal(back.searchParams.get('zonaId'), 'comunidad-menu'); assert.equal(back.searchParams.get('emergency'), context);
  }
});

test('la demo legada conserva ausencia o ID real de emergencia al consultar reportes', () => {
  const data = createSeed(), user = data.users.find(u => u.role === 'DC');
  const home = projectWorkspace(data, user, workspaceLocation('/defensa-civil/dashboard', user), 'legacy');
  const territory = home.workspace.territories.find(row => row.requests > 0);
  assert.ok(territory);
  const to = new URL(defensaReportLink(home, territory.communeId), 'http://localhost');
  assert.equal(to.searchParams.has('emergency'), false);
  const reports = projectWorkspace(data, user, workspaceLocation(to.pathname + to.search, user), 'legacy');
  assert.equal(reports.requests.length, territory.requests);
  const selected = projectWorkspace(data, user, workspaceLocation(`/defensa-civil/dashboard?emergency=${data.activeEmergencyId}`, user), 'legacy');
  assert.equal(new URL(defensaReportLink(selected), 'http://localhost').searchParams.get('emergency'), data.activeEmergencyId);
  assert.equal(new URL(defensaHomeLink(reports, territory.communeId), 'http://localhost').searchParams.has('emergency'), false);
});

test('los contadores y los informes finales de Reportes respetan la comunidad sin depender de la paginación', () => {
  const data = createSeed(), user = data.users.find(u => u.role === 'DC'), visible = view(data, user);
  const before = structuredClone(data);
  for (const zone of [...data.communes.map(c => c.id), 'sin-comunidad']) {
    for (const type of ['comunidades', 'recepciones', 'rutas', 'finales']) {
      const screen = projectWorkspace(data, user, workspaceLocation(`/defensa-civil/informes?zone=${zone}&tipo=${type}`, user), 'counts');
      for (const key of ['requests', 'receipts', 'dispatches']) assert.equal(screen.workspace.totals[key], visible[key].filter(r => r.communeId === zone).length);
      const reports = visible.reports.filter(report => report.requests.some(r => r.communeId === zone));
      assert.equal(screen.workspace.totals.reports, reports.length);
      if (type === 'finales') assert.deepEqual(screen.reports.map(r => r.id), reports.map(r => r.id));
    }
  }
  assert.deepEqual(data, before);
});

test('la consulta SQLite de informes resumidos conserva la pertenencia por comunidad sin cargar el archivo completo', () => {
  const dir = mkdtempSync(join(tmpdir(), 'alivia-dc-reports-'));
  writeFileSync(join(dir, 'state.json'), JSON.stringify(createSeed()));
  const store = openStore(dir);
  try {
    const data = store.read(), user = data.users.find(u => u.role === 'DC'), scope = store.queryScope(user);
    assert.ok(data.reports.length > 0);
    assert.ok(scope.reports.every(r => r.summaryOnly && r.requests.length === 0 && r.dispatches.length === 0));
    for (const zone of ['', ...data.communes.map(c => c.id), 'sin-comunidad']) {
      for (const context of ['', data.reports[0].emergency.id]) {
        const params = new URLSearchParams({ tipo: 'finales', zone });
        if (context) params.set('emergency', context);
        const url = workspaceLocation(`/defensa-civil/informes?${params}`, user);
        const complete = projectWorkspace(data, user, url, 'full');
        const projected = projectWorkspace(scope, user, url, 'scoped');
        assert.equal(projected.workspace.totals.reports, complete.workspace.totals.reports, `${zone}:${context}`);
        assert.deepEqual(projected.reports.map(r => r.id), complete.reports.map(r => r.id), `${zone}:${context}`);
      }
    }
    assert.deepEqual(store.read(), data);
  } finally { store.close(); rmSync(dir, { recursive: true }); }
});
