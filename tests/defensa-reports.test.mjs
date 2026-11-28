import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import ExcelJS from 'exceljs';
import { createSeed } from '../server/seed.mjs';
import { validateState } from '../server/model.mjs';
import { openStore } from '../server/database.mjs';

test('Defensa Civil: reportes PDF, rutas XLSX, filtros y alcance por brigada', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'reto21-defensa-')), port = 5400 + Math.floor(Math.random() * 300), base = `http://127.0.0.1:${port}`;
  const initial = createSeed(), otherBrigade = { id: 'brigada-sur-test', name: 'Brigada Sur de prueba' };
  initial.brigades.push(otherBrigade);
  initial.users.push({ ...initial.users.find(u => u.role === 'BRI'), id: 'jefe-sur-test', email: 'brigada-sur@demo.local', entityId: otherBrigade.id });
  initial.dispatches.at(-1).brigadeId = otherBrigade.id;
  validateState(initial); const initialFile = JSON.stringify(initial);
  writeFileSync(join(dir, 'state.json'), initialFile);
  const child = spawn(process.execPath, ['server/index.mjs'], { cwd: resolve('.'), env: { ...process.env, PORT: String(port), RETO21_DATA_DIR: dir, RETO21_MODE: 'demo', PUBLIC_ORIGIN: base }, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(async () => { if (child.exitCode === null) { const done = new Promise(resolve => child.once('exit', resolve)); child.kill('SIGTERM'); await done; } });
  await new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error('Servidor de reportes no disponible.')), 10000); child.stdout.on('data', v => { if (String(v).includes('Prototipo local:')) { clearTimeout(timer); resolve(); } }); child.on('error', reject); child.on('exit', code => { if (code) { clearTimeout(timer); reject(new Error(`Servidor terminó: ${code}`)); } }); });
  async function login(email) { const r = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'Demo2026!' }) }); assert.equal(r.status, 200); return r.headers.get('set-cookie').split(';')[0]; }
  const [dc, brigade, second, commune, ngo] = await Promise.all(['defensa@demo.local', 'brigada@demo.local', 'brigada-sur@demo.local', 'catacaos@demo.local', 'amanecer@demo.local'].map(login));
  const get = (path, cookie = dc) => fetch(`${base}${path}`, { headers: { Cookie: cookie } });
  const state = async cookie => (await get('/api/state', cookie)).json();
  const data = await state(dc);
  const dispatch = data.dispatches.find(x => x.communeId === 'catacaos'), request = data.requests.find(r => r.id === dispatch.requestId), receipt = data.receipts.find(r => r.communeId === 'bernal'), report = data.reports[0];
  async function pdf(type, id) {
    const response = await get(`/api/defensa/reports/${type}/${id}.pdf`); assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /application\/pdf/); assert.match(response.headers.get('content-disposition'), /attachment; filename=".+\.pdf"/);
    const buffer = Buffer.from(await response.arrayBuffer()); assert.equal(buffer.subarray(0, 5).toString(), '%PDF-');
    const path = join(dir, `${type}.pdf`); writeFileSync(path, buffer);
    const text = execFileSync('pdftotext', ['-layout', path, '-'], { encoding: 'utf8' });
    const pages = Number(buffer.toString('latin1').match(/\/Type \/Pages\s+\/Count (\d+)\b/)[1]);
    const bodies = text.split('\f').filter(p => p.trim());
    assert.equal(bodies.length, pages); assert.ok(bodies.every(p => p.trim().length > 100), 'no deben existir páginas con solo el pie');
    assert.match(text, /Emergencia Piura 2017/); assert.doesNotMatch(text, /DATOS OPERATIVOS SIMULADOS/); return { text, pages };
  }
  await t.test('cada brigada recibe sus rutas; Defensa Civil las consolida sin inventario privado', async () => {
    assert.equal(data.dispatches.length, initial.dispatches.length);
    for (const [cookie, id] of [[brigade, 'brigada-norte'], [second, otherBrigade.id]]) {
      const scoped = await state(cookie); assert.ok(scoped.dispatches.length > 0); assert.ok(scoped.dispatches.every(x => x.brigadeId === id));
      for (const x of scoped.dispatches) assert.deepEqual(x.route, data.dispatches.find(r => r.id === x.id).route);
    }
    assert.deepEqual(data.stock, []); assert.deepEqual(data.lots, []); assert.deepEqual(data.warehouses, []);
    assert.ok(data.dispatches.every(x => x.routeOrigin?.source && !x.warehouseId));
    assert.equal(data.communes.filter(c => c.boundary).length, 6); assert.equal(data.communes.find(c => c.id === 'monte-castillo').boundary, null);
    assert.ok(data.communes.filter(c => c.boundary).every(c => c.boundary.affectedPerimeterVerified === false));
  });
  await t.test('sesión y rol se exigen en todos los nuevos documentos; IDs y filtros inválidos se rechazan', async () => {
    const paths = ['/api/defensa/routes.xlsx', `/api/defensa/reports/community/${request.id}.pdf`, `/api/defensa/reports/receipt/${receipt.dispatchId}.pdf`, `/api/defensa/reports/route/${dispatch.id}.pdf`, `/api/defensa/reports/final/${report.id}.pdf`];
    for (const path of paths) {
      assert.equal((await fetch(`${base}${path}`)).status, 401);
      for (const cookie of [brigade, commune, ngo]) assert.equal((await get(path, cookie)).status, 403);
    }
    assert.equal((await get('/api/defensa/reports/community/inexistente.pdf')).status, 404);
    assert.equal((await get('/api/defensa/reports/final/lluvias-2026.pdf')).status, 404);
    assert.equal((await get('/api/defensa/routes.xlsx?brigadeId=inexistente')).status, 422);
    assert.equal((await get(`/api/defensa/routes.xlsx?brigadeId=${otherBrigade.id}&communeId=catacaos`)).status, 404);
    assert.equal((await get(`/api/receipts/${receipt.dispatchId}/acta.pdf`)).status, 404, 'el permiso previo de la comuna no se amplía');
  });
  await t.test('PDF comunitario, recepción y ruta incluyen datos y motivos correspondientes', async () => {
    const community = await pdf('community', request.id); assert.ok(community.text.includes(request.code)); assert.ok(community.text.includes(request.situation)); assert.match(community.text, /Perímetro de afectación no verificado/);
    const reception = await pdf('receipt', receipt.dispatchId); assert.ok(reception.text.includes(receipt.lines[0].reason)); assert.ok(reception.text.includes('5')); assert.ok(reception.text.includes('3')); assert.equal(reception.pages, 1);
    const route = await pdf('route', dispatch.id); assert.ok(route.text.includes(dispatch.code)); assert.ok(route.text.includes(`${(dispatch.route.distance / 1000).toFixed(1)} km`)); assert.match(route.text, /Captura cartográfica/);
    if (dispatch.route.roadNames?.length > 1) {
      assert.match(route.text, /Vías:/); assert.ok(route.text.includes(' > '), 'los nombres de vías usan un separador compatible con la fuente PDF');
      assert.ok(!route.text.includes('!\u2019'), 'el PDF no debe contener el glifo corrupto de la flecha');
    }
    const receivedRoute = await pdf('route', receipt.dispatchId);
    assert.match(receivedRoute.text, /Estado: Con observaciones/);
    const blocked = data.dispatches.find(x => !x.route.available); const unavailable = await pdf('route', blocked.id); assert.match(unavailable.text, /Sin trazado precalculado/); assert.match(unavailable.text, /Sin recorrido/);
  });
  await t.test('Excel consolidado y filtrado contienen cantidades, coordenadas, tramos y fuentes de sus rutas', async () => {
    async function book(query = '') { const response = await get(`/api/defensa/routes.xlsx${query}`); assert.equal(response.status, 200); assert.match(response.headers.get('content-type'), /spreadsheetml/); const buffer = Buffer.from(await response.arrayBuffer()); writeFileSync(join(dir, query ? 'ruta.xlsx' : 'rutas.xlsx'), buffer); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buffer); return wb; }
    const all = await book(); assert.equal(all.getWorksheet('Rutas').rowCount, 4 + data.dispatches.length);
    assert.equal(all.getWorksheet('Rutas').getCell('L4').value, 'Estado del traslado');
    const receivedRow = all.getWorksheet('Rutas').getColumn(1).values.findIndex(code => code === data.dispatches.find(x => x.id === receipt.dispatchId).code);
    assert.equal(all.getWorksheet('Rutas').getCell(`L${receivedRow}`).value, 'Llegada registrada');
    assert.equal(all.getWorksheet('Rutas').getCell(`R${receivedRow}`).value, 'Con observaciones');
    assert.deepEqual(all.worksheets.map(w => w.name), ['Rutas', 'Productos', 'Vertices', 'Tramos', 'Fuentes', 'Recorridos']);
    const filtered = await book(`?dispatchId=${dispatch.id}`), routes = filtered.getWorksheet('Rutas'), vertices = filtered.getWorksheet('Vertices');
    assert.equal(routes.rowCount, 5); assert.equal(routes.getCell('A5').value, dispatch.code); assert.equal(routes.getCell('N5').value, dispatch.route.distance / 1000);
    assert.equal(routes.getCell('G5').value, dispatch.routeOrigin.position[0]); assert.equal(vertices.rowCount, dispatch.route.points.length + 4);
    assert.equal(vertices.getCell('C5').value, dispatch.route.points[0][0]); assert.equal(vertices.getCell('D5').value, dispatch.route.points[0][1]);
    assert.equal(filtered.getWorksheet('Productos').getCell('D5').value, dispatch.lines[0].quantity); assert.equal(filtered.getWorksheet('Tramos').getCell('C5').value, dispatch.route.edgeIds[0]);
    const detour = data.dispatches.find(x => x.route.kind === 'alternative');
    assert.ok(detour);
    const comparison = (await book(`?dispatchId=${detour.id}`)).getWorksheet('Recorridos');
    const kinds = new Set(comparison.getColumn(2).values.slice(5));
    assert.ok(kinds.has('Normal sin bloqueo')); assert.ok(kinds.has('Alternativa')); assert.ok(kinds.has('Tramo bloqueado'));
    assert.equal(comparison.getCell('E5').value, detour.route.scenario.normal.points[0][0]);
    assert.equal(comparison.getCell('F5').value, detour.route.scenario.normal.points[0][1]);
    assert.ok(comparison.getColumn(7).values.some(v => typeof v === 'string' && v.includes('Verificación pendiente')));
    assert.equal(routes.views[0].ySplit, 4); assert.equal(vertices.autoFilter, `A4:D${vertices.rowCount}`);
    const secondBook = await book(`?brigadeId=${otherBrigade.id}`); assert.equal(secondBook.getWorksheet('Rutas').rowCount, 5); assert.equal(secondBook.getWorksheet('Rutas').getCell('D5').value, otherBrigade.name);
  });
  await t.test('las consultas no mutan el estado y el PDF final conserva su corte ante cambios posteriores', async () => {
    const store = openStore(dir);
    assert.deepEqual(store.read(), initial);
    assert.equal(readFileSync(join(dir, 'state.json'), 'utf8'), initialFile, 'el JSON legado se conserva sin reescribir');
    const before = await pdf('final', report.id); assert.ok(before.text.includes('Recorrido archivado')); assert.ok(report.dispatches[0].route.points.length > 0);
    try { store.update(changed => {
      changed.communes[0].name = 'NOMBRE_POSTERIOR_AL_CORTE'; changed.brigades[0].name = 'BRIGADA_POSTERIOR_AL_CORTE';
      changed.requests.find(r => r.id === report.requests[0].id).situation = 'CAMBIO_POSTERIOR_AL_CORTE'; changed.receipts.find(r => r.id === report.receipts[0].id).lines[0].reason = 'MOTIVO_POSTERIOR_AL_CORTE';
    }); } finally { store.close(); }
    const after = await pdf('final', report.id); assert.ok(after.text.includes(report.requests[0].situation)); assert.ok(!after.text.includes('CAMBIO_POSTERIOR_AL_CORTE')); assert.ok(!after.text.includes('MOTIVO_POSTERIOR_AL_CORTE'));
    assert.equal(after.text.replace(/^Exportado:.*$/m, ''), before.text.replace(/^Exportado:.*$/m, ''));
  });
  console.log(`Reportes verificados en copia aislada: ${dir}`);
});
