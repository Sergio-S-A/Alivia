import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { preparePublicDemo } from '../apps/api/src/public-demo.mjs';
import { products } from '../apps/api/src/config.mjs';
import { csvCell, publicTrackingCode } from '../apps/api/src/public-ledger.mjs';
import { publicTrackingCode as sharedTrackingCode } from '../packages/contracts/src/public-code.mjs';

async function unusedPort() {
  const socket = createServer();
  await new Promise((done, reject) => {
    socket.once('error', reject);
    socket.listen(0, '127.0.0.1', done);
  });
  const port = socket.address().port;
  await new Promise((done) => socket.close(done));
  return port;
}

async function startServer(dir, port) {
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['apps/api/src/index.mjs'], {
    cwd: resolve('.'),
    env: {
      ...process.env,
      NODE_ENV: 'production',
      RETO21_MODE: 'operation',
      RETO21_PUBLIC_DEMO: 'true',
      TRUST_PROXY: 'true',
      HOST: '127.0.0.1',
      PORT: String(port),
      PUBLIC_ORIGIN: base,
      RETO21_DATA_DIR: dir,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });
  await new Promise((done, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout al iniciar: ${stderr}`)), 15000);
    child.stdout.on('data', (chunk) => {
      if (String(chunk).includes('Prototipo local:')) {
        clearTimeout(timer);
        done();
      }
    });
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Servidor terminó (${code}): ${stderr}`));
    });
  });
  return {
    base,
    stop: async () => {
      if (child.exitCode !== null) return;
      const done = new Promise((r) => child.once('exit', r));
      child.kill('SIGTERM');
      await done;
    },
  };
}

test('catálogo FEN Piura, códigos no secuenciales, protección CSV Formula Injection y favicon oficial liviano', () => {
  const ids = new Set(products.map((p) => p.id));
  for (const expected of [
    'kit-alimentario',
    'agua',
    'carpa',
    'frazada',
    'higiene',
    'linterna',
    'repelente',
    'plastico',
    'botiquin',
  ]) {
    assert.ok(ids.has(expected), `Falta producto ${expected}`);
  }
  const faviconSvgBytes = statSync(resolve('apps/web/public/favicon.svg')).size;
  const faviconPngBytes = statSync(resolve('apps/web/public/favicon.png')).size;
  assert.ok(
    faviconSvgBytes > 100 && faviconSvgBytes < 8192,
    `favicon.svg pesa ${faviconSvgBytes} bytes (debe ser < 8 KB)`,
  );
  assert.ok(
    faviconPngBytes > 100 && faviconPngBytes < 8192,
    `favicon.png pesa ${faviconPngBytes} bytes (debe ser < 8 KB)`,
  );

  const c1 = publicTrackingCode('request', 'uuid-1');
  const c2 = publicTrackingCode('request', 'uuid-2');
  const d1 = publicTrackingCode('dispatch', 'uuid-1');
  assert.match(c1, /^ALV-[A-HJ-NP-Z2-9]{6}$/);
  assert.match(d1, /^ENV-[A-HJ-NP-Z2-9]{6}$/);
  assert.notEqual(c1, c2);
  assert.equal(publicTrackingCode('request', 'uuid-1'), c1);

  assert.equal(csvCell('=HYPERLINK("http://evil")'), `"'=HYPERLINK(""http://evil"")"`);
  assert.equal(csvCell('+123'), "'+123");
  assert.equal(csvCell('-cmd'), "'-cmd");
  assert.equal(csvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(csvCell('Sector El Arenal'), 'Sector El Arenal');
});

test('HTTP Etapa 1: códigos no secuenciales, paginación, sin almacenes privados, anti-enumeración y CSV seguro', async (t) => {
  const dir = join(mkdtempSync(join(tmpdir(), 'alivia-stage1-public-')), 'data');
  preparePublicDemo(dir);
  const port = await unusedPort();
  const server = await startServer(dir, port);
  t.after(server.stop);

  // 1. Resumen público sin autenticación + caché público + 304 + HEAD
  const sumRes = await fetch(`${server.base}/api/public/summary`);
  assert.equal(sumRes.status, 200);
  assert.match(sumRes.headers.get('cache-control') || '', /^public, max-age=15/);
  assert.equal(sumRes.headers.get('vary'), 'Accept-Encoding');
  const etag = sumRes.headers.get('etag');
  assert.ok(etag);
  assert.equal(
    (await fetch(`${server.base}/api/public/summary`, { headers: { 'If-None-Match': etag } }))
      .status,
    304,
  );
  assert.equal((await fetch(`${server.base}/api/public/summary`, { method: 'HEAD' })).status, 200);

  const summaryText = await sumRes.text();
  const summary = JSON.parse(summaryText);
  assert.equal(summary.totals.requestsTotal, 3);
  assert.ok(summary.totals.transactionsTotal >= 10);
  assert.equal(summary.recentCases.length, 3);

  // Verificación estricta de privacidad y seguridad física (cero PII, cero códigos secuenciales, cero nombres de almacenes privados)
  for (const forbidden of [
    'jose.ramos',
    'pablo.rivas',
    'diego.salazar',
    'José Ramos',
    'Pablo Rivas',
    '972410285',
    'passwordHash',
    'SOL-001',
    'DESP-001',
    'Almacén Central Castilla',
    'Centro de Acopio Piura Norte',
  ]) {
    assert.equal(
      summaryText.includes(forbidden),
      false,
      `No debe exponer "${forbidden}" en API pública`,
    );
  }

  // 2. Paginación de casos (/api/public/cases)
  const page1 = await (await fetch(`${server.base}/api/public/cases?page=1&pageSize=2`)).json();
  const page2 = await (await fetch(`${server.base}/api/public/cases?page=2&pageSize=2`)).json();
  assert.equal(page1.items.length, 2);
  assert.equal(page2.items.length, 1);
  assert.equal(page1.pagination.total, 3);
  assert.equal(page1.pagination.totalPages, 2);
  assert.equal(page1.pagination.from, 1);
  assert.equal(page1.pagination.to, 2);
  assert.equal(page2.pagination.from, 3);
  assert.equal(page2.pagination.to, 3);
  assert.equal(
    page1.items.some((i) => i.code === page2.items[0].code),
    false,
  );

  // 3. Rastreador por código no secuencial ALV-XXXXXX y ENV-XXXXXX; rechaza SOL-001 / DESP-001
  const trackedCase = summary.recentCases.find((c) => c.dispatchCodes.length > 0);
  const reqCode = trackedCase.code;
  const dispatchCode = trackedCase.dispatchCodes[0];
  assert.match(reqCode, /^ALV-[A-HJ-NP-Z2-9]{6}$/);
  assert.match(dispatchCode, /^ENV-[A-HJ-NP-Z2-9]{6}$/);

  assert.equal((await fetch(`${server.base}/api/public/track/SOL-001`)).status, 404);
  assert.equal((await fetch(`${server.base}/api/public/track/DESP-001`)).status, 404);

  const byReqText = await (
    await fetch(`${server.base}/api/public/track/${reqCode.toLowerCase()}`)
  ).text();
  const byReq = JSON.parse(byReqText);
  assert.equal(byReq.code, reqCode);
  assert.equal(byReq.stage, 3);
  assert.equal(byReq.progressPercent, 60);
  assert.equal(byReq.steps.length, 5);
  assert.equal(byReq.dispatches[0].code, dispatchCode);
  assert.equal(byReqText.includes('Almacén Central Castilla'), false);

  const byDispatch = await (await fetch(`${server.base}/api/public/track/${dispatchCode}`)).json();
  assert.equal(byDispatch.matchedBy, 'dispatch');
  assert.equal(byDispatch.focusedDispatchCode, dispatchCode);
  assert.equal(byDispatch.code, reqCode);

  // 4. Anti-enumeración: 30 misses 404 desde IP atacante devuelven 429 sin afectar a otra IP
  for (let i = 0; i < 30; i++) {
    const miss = await fetch(`${server.base}/api/public/track/ALV-ZZZZZZ`, {
      headers: { 'CF-Connecting-IP': '198.51.100.77' },
    });
    assert.equal(miss.status, 404);
  }
  const throttled = await fetch(`${server.base}/api/public/track/${reqCode}`, {
    headers: { 'CF-Connecting-IP': '198.51.100.77' },
  });
  assert.equal(throttled.status, 429);
  const otherClient = await fetch(`${server.base}/api/public/track/${reqCode}`, {
    headers: { 'CF-Connecting-IP': '198.51.100.88' },
  });
  assert.equal(otherClient.status, 200);

  // 5. Avanzar ciclo real (retiro -> llegada -> recepción con evidencia) y comprobar actualización en vivo
  const login = async (accessType, username) => {
    const res = await fetch(`${server.base}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: server.base },
      body: JSON.stringify({ accessType, username, password: '123' }),
    });
    assert.equal(res.status, 200);
    return res.headers.get('set-cookie').split(';')[0];
  };
  const act = async (cookie, type, payload) => {
    const res = await fetch(`${server.base}/api/action`, {
      method: 'POST',
      headers: {
        Cookie: cookie,
        Origin: server.base,
        'Content-Type': 'application/json',
        'X-Request-ID': randomUUID(),
      },
      body: JSON.stringify({ type, payload }),
    });
    assert.equal(res.status, 200, `Acción ${type} falló: ${await res.clone().text()}`);
    return res.json();
  };

  const briCookie = await login('BRI', 'diego.salazar');
  const briWs = await (
    await fetch(`${server.base}/api/workspace?screen=%2Fbrigada%2Fdespachos`, {
      headers: { Cookie: briCookie },
    })
  ).json();
  const dispatchId = briWs.dispatches[0].id;

  await act(briCookie, 'VERIFY_ROUTE', {
    id: dispatchId,
    available: true,
    source: 'Verificación en campo',
    location: 'Av. Progreso',
  });
  await act(briCookie, 'WITHDRAW', { id: dispatchId, complete: true });

  const inTransit = await (await fetch(`${server.base}/api/public/track/${reqCode}`)).json();
  assert.equal(inTransit.stage, 4);
  assert.equal(inTransit.state, 'EN_TRANSITO');

  await act(briCookie, 'ARRIVE', { id: dispatchId, location: 'Local comunal Sector El Arenal' });
  const comCookie = await login('COM', 'jose.ramos');
  await act(comCookie, 'RECEIVE', {
    id: dispatchId,
    final: false,
    version: 0,
    lines: [
      { productId: 'frazada', conforming: 4, damaged: 0, wrong: 0, missing: 0, reason: '' },
      { productId: 'agua', conforming: 3, damaged: 0, wrong: 0, missing: 0, reason: '' },
    ],
  });
  const partial = await (await fetch(`${server.base}/api/public/track/${reqCode}`)).json();
  assert.equal(partial.state, 'PARCIAL');
  assert.equal(partial.unitsDelivered, 7);
  assert.equal(partial.progressPercent, 80);
  assert.equal(partial.dispatches[0].confirmedAt, null);
  await act(comCookie, 'RECEIVE', {
    id: dispatchId,
    final: true,
    version: 1,
    observation: 'Recibido por la junta directiva.',
    evidence: { name: 'foto-entrega.jpg', data: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==' },
    lines: [
      { productId: 'frazada', conforming: 8, damaged: 0, wrong: 0, missing: 0, reason: '' },
      { productId: 'agua', conforming: 7, damaged: 0, wrong: 0, missing: 0, reason: '' },
    ],
  });

  const deliveredText = await (await fetch(`${server.base}/api/public/track/${reqCode}`)).text();
  const delivered = JSON.parse(deliveredText);
  assert.equal(delivered.stage, 5);
  assert.equal(delivered.progressPercent, 100);
  assert.equal(delivered.state, 'ENTREGADA');
  assert.equal(delivered.unitsDelivered, 22);
  assert.equal(delivered.dispatches[0].hasEvidence, true);
  assert.equal(deliveredText.includes('data:image/jpeg'), false);
  assert.equal(deliveredText.includes('José Ramos'), false);

  // 6. Libro público de transacciones + paginación + filtros + exportación CSV segura
  const txPage1 = await (
    await fetch(`${server.base}/api/public/transactions?page=1&pageSize=5`)
  ).json();
  const txPage2 = await (
    await fetch(`${server.base}/api/public/transactions?page=2&pageSize=5`)
  ).json();
  assert.equal(txPage1.items.length, 5);
  assert.equal(txPage2.items.length, 5);
  assert.equal(txPage1.pagination.from, 1);
  assert.equal(txPage1.pagination.to, 5);
  assert.equal(txPage2.pagination.from, 6);
  assert.equal(
    txPage1.items.some((a) => txPage2.items.some((b) => b.id === a.id)),
    false,
  );

  const txFiltered = await (
    await fetch(`${server.base}/api/public/transactions?category=entregas&q=${reqCode}`)
  ).json();
  assert.equal(txFiltered.items.length, 2);
  assert(
    txFiltered.items.every((item) => item.category === 'entregas' && item.trackCode === reqCode),
  );

  const csvRes = await fetch(`${server.base}/api/public/transactions?format=csv`);
  assert.equal(csvRes.status, 200);
  assert.match(csvRes.headers.get('content-type') || '', /text\/csv/);
  const csvBytes = new Uint8Array(await csvRes.arrayBuffer());
  assert.deepEqual([...csvBytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
  const csvText = new TextDecoder('utf-8').decode(csvBytes);
  assert.ok(csvText.startsWith('Fecha y hora,Categoría'));
  assert.ok(csvText.includes(reqCode));
  assert.equal(csvText.includes('SOL-001'), false);
  assert.equal(csvText.includes('Almacén Central Castilla'), false);
  assert.equal(csvText.includes('jose.ramos'), false);
  assert.equal(csvText.includes('972410285'), false);
});

test('El código público compartido coincide bit a bit con Node crypto SHA-256 para navegador y servidor', () => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const expected = (kind, id) => {
    const digest = createHash('sha256').update(`alivia-public-${kind}-v1:${id}`).digest();
    let suffix = '';
    for (let i = 0; i < 6; i++) suffix += alphabet[digest[i] & 31];
    return `${kind === 'dispatch' ? 'ENV' : 'ALV'}-${suffix}`;
  };
  for (const kind of ['request', 'dispatch']) {
    for (const id of [
      'req-1',
      'd4f8a0c1-983b-4f7c-b411-901234567890',
      'piura-catacaos-áéíóú-ñ-2026',
      'a'.repeat(140),
    ]) {
      const nodeCode = expected(kind, id);
      assert.equal(sharedTrackingCode(kind, id), nodeCode);
      assert.equal(publicTrackingCode(kind, id), nodeCode);
    }
  }
});

test('AccountDashboard respeta el tipo elegido al registrarse y no ofrece pestañas para cambiar entre Comunidad, ONG y Brigada', async () => {
  const { createServer } = await import('vite');
  const { createElement } = await import('react');
  const { renderToPipeableStream } = await import('react-dom/server');
  const { PassThrough } = await import('node:stream');
  const { fileURLToPath } = await import('node:url');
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
  const render = (Component, props) =>
    new Promise((done, reject) => {
      let html = '';
      const out = new PassThrough();
      out.on('data', (chunk) => {
        html += chunk;
      });
      out.on('end', () => done(html));
      out.on('error', reject);
      const stream = renderToPipeableStream(createElement(Component, props), {
        onAllReady: () => stream.pipe(out),
        onError: reject,
      });
    });
  const previousWindow = globalThis.window;
  const previousLocation = globalThis.location;
  const previousSession = globalThis.sessionStorage;
  try {
    globalThis.location = new URL('http://localhost/cuenta/dashboard');
    globalThis.window = { location: globalThis.location };
    globalThis.sessionStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    const { AccountDashboard } = await vite.ssrLoadModule('/src/CommunityPages.tsx');
    const baseData = (accessType) => ({
      user: {
        id: `u-${accessType}`,
        name: 'Prueba',
        role: 'PENDING',
        accessType,
        username: `usr_${accessType.toLowerCase()}`,
      },
      identityAccessVersion: 1,
      responderAccessVersion: 1,
      administrativeAccessVersion: 1,
      loginAccesses: [{ accessType, username: `usr_${accessType.toLowerCase()}` }],
      admissions: [],
      ngoAdmissions: [],
      brigadeAdmissions: [],
      communes: [],
      ngos: [],
      brigades: [],
      map: { tileUrl: '', attribution: '' },
    });
    for (const [accessType, expectedHeading, forbidden] of [
      ['COM', /Registrar mi comunidad/, /Registrar mi ONG|Registrar mi brigada/],
      ['ONG', /Registrar mi ONG/, /Registrar mi comunidad|Registrar mi brigada/],
      ['BRI', /Registrar mi brigada/, /Registrar mi comunidad|Registrar mi ONG/],
    ]) {
      const html = await render(AccountDashboard, {
        data: baseData(accessType),
        busy: false,
        command: async () => ({ message: '' }),
      });
      assert.doesNotMatch(html, /role="tablist"|Tipo de registro/);
      assert.match(html, expectedHeading);
      assert.doesNotMatch(html, forbidden);
    }
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousLocation === undefined) delete globalThis.location;
    else globalThis.location = previousLocation;
    if (previousSession === undefined) delete globalThis.sessionStorage;
    else globalThis.sessionStorage = previousSession;
    await vite.close();
  }
});
