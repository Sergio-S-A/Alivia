/* global document, getComputedStyle, indexedDB, innerWidth */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';

const demoUsername = {
  ADMIN: 'admin_revision',
  COM: 'comunidad_revision',
  ONG: 'ong_revision',
  BRI: 'brigada_revision',
};
const demoPassword = process.env.ALIVIA_REVIEW_PASSWORD;
assert(demoPassword, 'Define ALIVIA_REVIEW_PASSWORD con la contraseña de demo:postgres.');
const evidenceBytes = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const origin = new URL(process.env.ALIVIA_WEB_TEST_ORIGIN ?? 'http://127.0.0.1:4191');
assert(['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname));
assert(process.env.ALIVIA_CHROMIUM, 'Indica la ruta de Chromium en ALIVIA_CHROMIUM.');
const browser = await chromium.launch({ executablePath: process.env.ALIVIA_CHROMIUM });
const roles = { COM: 'comuna', ONG: 'ong', BRI: 'brigada', ADMIN: 'admin' };
const viewports = [
  { name: 'móvil', width: 390, height: 844, product: 'Frazada', offline: true },
  { name: 'escritorio', width: 1440, height: 900, product: 'Frazada', offline: false },
];
const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' });
const field = (page, name) => page.getByLabel(name, { exact: typeof name === 'string' });
const visit = (page, path) => page.goto(new URL(path, origin).href);

async function open(viewport) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    serviceWorkers: 'block',
  });
  await context.route('**/*', (route) =>
    new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort(),
  );
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  return { context, page };
}

async function login(page, role) {
  await visit(page, '/login');
  await field(page, 'Usuario').fill(demoUsername[role]);
  await field(page, 'Contraseña').fill(demoPassword);
  await button(page, 'Iniciar sesión').click();
  await page.waitForURL('**/' + roles[role] + '/dashboard');
}

async function api(page, path) {
  const response = await page.request.get(new URL(path, origin).href);
  assert.equal(response.status(), 200, path + ' ' + (await response.text()).slice(0, 200));
  return response.json();
}

async function action(page, type, activate) {
  const [response] = await Promise.all([
    page.waitForResponse(
      (res) =>
        res.url() === new URL('/api/action', origin).href &&
        res.request().method() === 'POST' &&
        res.request().postDataJSON()?.type === type,
    ),
    activate(),
  ]);
  assert.equal(response.status(), 200, type + ' ' + (await response.text()).slice(0, 240));
  return response.json();
}

async function verifyRoles(viewport) {
  for (const role of Object.keys(roles)) {
    const { context, page } = await open(viewport);
    try {
      await login(page, role);
      await page.locator('.app-shell').waitFor();
      await page.locator('.app-shell main h1').first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      const snapshot = await page.evaluate(() => {
        const link = [...document.querySelectorAll('.sidebar a, .mobile-bottom-nav a')];
        const header = document.querySelector('.app-shell main h1');
        const body = document.querySelector('.app-shell');
        return {
          nav: link.map((item) => [item.getAttribute('href'), item.textContent.trim()]),
          heading: header?.textContent?.trim(),
          font: getComputedStyle(body).fontFamily,
          overflow: document.documentElement.scrollWidth > innerWidth,
        };
      });
      assert(snapshot.nav.length > 0, role + ' requiere navegación operativa');
      assert(snapshot.heading, role + ' requiere encabezado principal');
      assert.equal(snapshot.overflow, false, role + ' no debe desbordar horizontalmente');
    } finally {
      await context.close();
    }
  }
}

async function measureEntry(viewport) {
  const { context, page } = await open(viewport);
  try {
    await visit(page, '/login');
    await button(page, 'Iniciar sesión').waitFor();
    await page.evaluate(() => document.fonts.ready);
    const assets = await page.evaluate(() => [
      ...new Set(
        performance
          .getEntriesByType('resource')
          .map((entry) => entry.name)
          .filter((url) => /\/assets\/.*\.(?:js|css|woff2?)$/.test(url)),
      ),
    ]);
    let compressed = 0,
      fonts = 0;
    for (const url of assets) {
      assert.equal(new URL(url).origin, origin.origin);
      const response = await page.request.get(url);
      assert.equal(response.status(), 200);
      const bytes = await response.body();
      if (/\.woff2?$/.test(url)) fonts += bytes.length;
      else compressed += gzipSync(bytes).length;
    }
    assert(compressed > 0 && compressed <= 200_000);
    assert(fonts > 0 && fonts <= 120_000);
    return { jsCssGzip: compressed, fuentes: fonts };
  } finally {
    await context.close();
  }
}

async function startRequest(page, product, description) {
  await visit(page, '/comuna/solicitudes/nueva');
  await field(page, 'Buscar producto en el catálogo').fill(product);
  await button(page, /agregar/i)
    .first()
    .click();
  await field(page, 'Cantidad de ' + product).fill('2');
  await button(page, /Paso 2 de 2.*Situación/).click();
  await button(page, 'Otros').click();
  await page.locator('#request-situation').fill(description);
  await button(page, 'Enviar solicitud').click();
  const confirm = page.getByRole('dialog').getByRole('button', { name: 'Confirmar y enviar' });
  await confirm.waitFor();
  return confirm;
}

async function createRequest(page, context, viewport) {
  const text = 'Solicitud sintética de revisión ' + randomUUID().slice(0, 7);
  const confirmation = await startRequest(page, viewport.product, text);
  if (viewport.product === 'Frazada') {
    // A fresh demo already has open requests for this item. Justify a second
    // need through the same dialog as the community; don't bypass the check.
    const [response] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url() === new URL('/api/action', origin).href &&
          res.request().postDataJSON()?.type === 'CREATE_REQUEST',
      ),
      confirmation.click(),
    ]);
    assert.equal(response.status(), 409);
    await field(page, /Por qué necesitas ayuda adicional/).fill(
      'Necesidad adicional para otro sector de la comunidad',
    );
  }
  if (!viewport.offline) return action(page, 'CREATE_REQUEST', () => confirmation.click());
  await context.setOffline(true);
  await confirmation.click();
  await page.getByText('La solicitud quedó pendiente.', { exact: false }).waitFor();
  await context.setOffline(false);
  await page.reload();
  const retry = button(page, 'Reintentar envío');
  await retry.waitFor();
  let accepted;
  let sends = 0;
  page.on('request', (req) => {
    if (
      req.url() === new URL('/api/action', origin).href &&
      req.postDataJSON()?.type === 'CREATE_REQUEST'
    )
      sends++;
  });
  const pattern = '**/api/action';
  await context.route(pattern, async (route) => {
    if (route.request().postDataJSON()?.type !== 'CREATE_REQUEST' || accepted)
      return route.continue();
    const response = await route.fetch();
    assert.equal(response.status(), 200, (await response.text()).slice(0, 200));
    accepted = { response: await response.json(), key: route.request().headers()['x-request-id'] };
    await route.abort('failed');
  });
  await retry.click();
  await page
    .getByText(/No se pudo contactar con Alivía/)
    .first()
    .waitFor();
  await context.unroute(pattern);
  assert(accepted, 'La primera escritura llegó al servidor antes del corte de respuesta.');
  const [lookup] = await Promise.all([
    page.waitForResponse(new URL('/api/commands/' + accepted.key, origin).href),
    page.reload(),
  ]);
  assert.equal(lookup.status(), 200);
  const pending = await lookup.json();
  assert.equal(pending.result.id, accepted.response.id);
  await page.waitForURL('**/comuna/dashboard');
  await page.getByRole('heading', { name: 'Solicitudes en curso' }).waitFor();
  const record = await api(page, '/api/public/track/' + accepted.response.code);
  assert.equal(record.code, accepted.response.code);
  assert.equal(sends, 1, 'Al recuperar la respuesta no debe reenviarse la solicitud.');
  const { user } = await api(page, '/api/session');
  assert(
    !(await storedKeys(page, user.id)).some((key) => key.startsWith('alivia:pending-command:')),
  );
  return accepted.response;
}

async function storedKeys(page, id) {
  return page.evaluate(
    (id) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('alivia-operacion', 1);
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const read = db.transaction('operacion').objectStore('operacion').getAllKeys();
          read.onerror = () => {
            db.close();
            reject(read.error);
          };
          read.onsuccess = () => {
            db.close();
            resolve(
              read.result.filter(
                (key) =>
                  key.startsWith('alivia:draft:' + id + ':') ||
                  key.startsWith('alivia:pending-command:' + id),
              ),
            );
          };
        };
      }),
    id,
  );
}

async function checkLogout({ context, page }, product) {
  const { user } = await api(page, '/api/session');
  const keys = () => storedKeys(page, user.id);
  const draft = await startRequest(
    page,
    product,
    'Borrador sintético para verificar cierre de sesión.',
  );
  await context.setOffline(true);
  await draft.click();
  await page.getByText('La solicitud quedó pendiente.', { exact: false }).waitFor();
  await context.setOffline(false);
  assert((await keys()).some((key) => key.startsWith('alivia:pending-command:')));
  await button(page.getByRole('dialog'), 'Volver a revisar').click();
  await page.locator('.mobile-menu').click();
  await button(page, 'Cerrar sesión').click();
  await page.waitForURL(origin.origin + '/');
  await page.locator('.lp-intro h1').waitFor();
  assert.deepEqual(await keys(), [], 'El cierre de sesión purga borradores y envíos de la cuenta.');
  const revoked = await page.request.get(new URL('/api/session', origin).href);
  assert.equal(revoked.status(), 401);
}

async function inviteCommunity(viewport) {
  const admin = await open(viewport);
  const person = await open(viewport);
  try {
    const { page } = admin;
    const username = 'revision.' + randomUUID().slice(0, 8);
    await login(page, 'ADMIN');
    await visit(page, '/admin/comunidades');
    await button(page, 'Invitar comunidad').click();
    await field(page, 'Usuario de acceso Comunidad').fill(username);
    await action(page, 'INVITE_COMMUNITY', () => button(page, 'Generar enlace y QR').click());
    const original = await field(page, 'Enlace de invitación').inputValue();
    await button(page, 'Cerrar invitación').click();
    await page.reload();
    await page.getByRole('tab', { name: 'Invitaciones' }).click();
    const invitation = page.locator('.compact-record').filter({ hasText: username });
    await button(invitation, 'Ver QR').click();
    await invitation.getByRole('img', { name: 'Código QR de la invitación' }).waitFor();
    const reopened = await field(invitation, 'Enlace de invitación').inputValue();
    assert.equal(reopened, original);

    await person.context.grantPermissions(['geolocation'], { origin: origin.origin });
    await person.context.setGeolocation({ latitude: -5.2015, longitude: -80.6228 });
    const signup = person.page;
    let geometry = 0;
    signup.on('request', (req) => {
      if (new URL(req.url()).pathname.startsWith('/api/territory/district/')) geometry++;
    });
    const started = Date.now();
    await signup.goto(reopened);
    const name = field(signup, 'Tu nombre completo');
    await name.waitFor();
    assert(await name.evaluate((input) => input.ownerDocument.activeElement === input));
    assert.equal(geometry, 0, 'Las geometrías se cargan al abrir el mapa correspondiente.');
    await name.fill('Persona de revisión');
    await signup.locator('input[autocomplete=new-password]').fill('frase de revisión local');
    await button(signup, 'Continuar al paso 2').click();
    await field(signup, 'Nombre de la comunidad').fill('Comunidad de revisión ' + username);
    const territory = signup.locator('fieldset.territory-fields select');
    await territory.nth(1).selectOption('2001');
    await Promise.all([
      signup.waitForResponse(
        (r) => new URL(r.url()).pathname === '/api/territory/district/200104' && r.ok(),
      ),
      territory.nth(2).selectOption('200104'),
    ]);
    await signup.locator('.leaflet-container').waitFor();
    await button(signup, 'Usar mi ubicación').click();
    await field(signup, 'Dirección o referencia cercana').fill('Punto sintético de revisión');
    await field(signup, 'Población estimada').fill('30');
    await signup.getByText('Ubicación marcada en el mapa', { exact: true }).waitFor();
    const invalidFields = await signup
      .locator('form.community-form')
      .evaluate((form) =>
        [...form.elements]
          .filter((field) => field.validity && !field.validity.valid)
          .map((field) => field.getAttribute('aria-label') || field.validationMessage),
      );
    assert.deepEqual(invalidFields, [], 'El alta satisface la validación del navegador.');
    try {
      await action(signup, 'SUBMIT_COMMUNITY', () =>
        button(signup, 'Completar registro y entrar').click(),
      );
    } catch (cause) {
      const notices = await signup.locator('.error-feedback, .field-error').allTextContents();
      throw new Error(notices.join(' '), { cause });
    }
    await signup.waitForURL('**/comuna/dashboard');
    await signup.getByRole('heading', { name: 'Solicitudes en curso' }).waitFor();
    const elapsed = Date.now() - started;
    assert(elapsed <= 60_000);
    assert(geometry > 0, 'La pantalla de alta pide la geometría local al elegir distrito.');
    return elapsed;
  } finally {
    await Promise.all([admin.context.close(), person.context.close()]);
  }
}

async function flow(viewport) {
  const community = await open(viewport);
  const ngo = await open(viewport);
  const brigade = await open(viewport);
  try {
    const cp = community.page,
      np = ngo.page,
      bp = brigade.page;
    await login(cp, 'COM');
    const request = await createRequest(cp, community.context, viewport);
    await login(np, 'ONG');
    await visit(np, '/ong/solicitudes/' + request.id);
    await field(np, /Almacén o punto de recogida/).selectOption({ index: 1 });
    await field(np, 'Aporte ' + viewport.product).fill('2');
    await button(np, /^Confirmar aporte/).click();
    const assignment = await action(np, 'COMMIT_SUPPORT', () =>
      button(np, 'Confirmar y reservar').click(),
    );
    await visit(np, '/ong/asignaciones/' + assignment.id);
    await button(np, 'Dejar disponible para recojo').click();
    await action(np, 'PREPARE_DELIVERY', () => button(np.getByRole('dialog'), 'Confirmar').click());

    await login(bp, 'BRI');
    const accessDenied = await bp.request.get(
      new URL('/api/workspace?screen=/admin/usuarios', origin).href,
    );
    assert.equal(accessDenied.status(), 403);
    await visit(bp, '/brigada/disponibles');
    const available = await api(bp, '/api/workspace?screen=/brigada/disponibles');
    const index = available.availablePickups.findIndex((item) => item.id === assignment.id);
    assert(index >= 0);
    await button(bp, 'Ver carga').nth(index).click();
    const dialog = bp.getByRole('dialog');
    await dialog.getByRole('checkbox').check();
    const dispatch = await action(bp, 'CLAIM_DELIVERY', () =>
      button(dialog, 'Asumir entrega').click(),
    );
    const dispatchPath = '/brigada/despachos/' + dispatch.id;
    await bp.waitForURL('**' + dispatchPath);
    await button(bp, /Paso 1: Comprobar acceso/).click();
    await button(dialog, 'En campo').click();
    await button(dialog, 'Sí, transitable').click();
    await action(bp, 'VERIFY_ROUTE', () => button(dialog, 'Confirmar vía transitable').click());
    await button(bp, 'Paso 2: Confirmar retiro').click();
    await action(bp, 'WITHDRAW', () => button(dialog, 'Confirmar retiro').click());
    await button(bp, /Paso 3: Registrar llegada/).click();
    await action(bp, 'ARRIVE', () => button(dialog, 'Confirmar llegada').click());
    const tracking = await api(cp, '/api/public/track/' + request.code);
    assert.match(tracking.stageLabel, /Llegó.*confirmar la recepción/);

    await visit(cp, '/comuna/recepciones/' + dispatch.id);
    await button(cp, 'Conté los 2').click();
    await cp.locator('input[type=file]').last().setInputFiles({
      name: 'ensayo.png',
      mimeType: 'image/png',
      buffer: evidenceBytes,
    });
    await cp.getByText('Evidencia lista para enviar').waitFor();
    await button(cp, 'Confirmar recepción').click();
    await action(cp, 'RECEIVE', () => button(cp.getByRole('dialog'), 'Confirmar').click());
    const act = await cp.request.get(
      new URL('/api/receipts/' + dispatch.id + '/acta.pdf', origin).href,
    );
    assert.equal(act.status(), 200);
    assert.match(act.headers()['content-type'], /^application\/pdf/);
    const image = await cp.request.get(
      new URL('/api/receipts/' + dispatch.id + '/evidence', origin).href,
    );
    assert.equal(image.status(), 200);
    assert.deepEqual(await image.body(), evidenceBytes);
    await visit(cp, '/rastrear/' + request.code);
    await cp.getByText(/^Ayuda entregada:/).waitFor();
    const completed = await api(cp, '/api/public/track/' + request.code);
    assert.equal(completed.stageLabel, 'Entregada y confirmada');
    assert.equal(await cp.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await visit(cp, '/movimientos?category=entregas&q=' + encodeURIComponent(request.code));
    const event = cp.locator('.tx-row').filter({ hasText: viewport.product }).first();
    await event.waitFor();
    assert.match(await event.innerText(), new RegExp(viewport.product));
    assert.match(await event.innerText(), /Castilla/i);
    const csv = await cp.request.get(
      new URL('/api/public/transactions?format=csv&category=entregas&q=' + request.code, origin)
        .href,
    );
    assert.match(csv.headers()['content-type'], /^text\/csv/);
    if (viewport.offline) await checkLogout(community, viewport.product);
    return request.code;
  } finally {
    await Promise.all([community.context.close(), ngo.context.close(), brigade.context.close()]);
  }
}

try {
  const selected = viewports.filter(
    (item) => !process.env.ALIVIA_WEB_VIEWPORT || item.name === process.env.ALIVIA_WEB_VIEWPORT,
  );
  assert(selected.length, 'Selecciona móvil o escritorio.');
  for (const viewport of selected) {
    const check = process.env.ALIVIA_WEB_CHECK;
    if (!check || check === 'comparacion') {
      await verifyRoles(viewport);
      console.log(
        JSON.stringify({
          viewport: viewport.name,
          interfaz: 'verificada para los cuatro roles',
          ...(await measureEntry(viewport)),
        }),
      );
    }
    if (!check || check === 'flujo') {
      const code = await flow(viewport);
      console.log(
        JSON.stringify({
          viewport: viewport.name,
          seguimiento: code,
          flujo: 'confirmado con evidencia',
        }),
      );
    }
    if (viewport.offline && (!check || check === 'invitacion')) {
      const milliseconds = await inviteCommunity(viewport);
      console.log(
        JSON.stringify({ viewport: viewport.name, registroPorInvitacionMs: milliseconds }),
      );
    }
    if (viewport.offline && check === 'recuperacion') {
      const community = await open(viewport);
      try {
        await login(community.page, 'COM');
        const request = await createRequest(community.page, community.context, {
          ...viewport,
          product: 'Linterna con pilas',
        });
        assert(request.id);
        console.log(
          JSON.stringify({ viewport: viewport.name, recuperacion: 'confirmada sin reenvío' }),
        );
      } finally {
        await community.context.close();
      }
    }
    if (viewport.offline && check === 'cierre') {
      const community = await open(viewport);
      try {
        await login(community.page, 'COM');
        await checkLogout(community, viewport.product);
        console.log(JSON.stringify({ viewport: viewport.name, cierreDeSesion: 'verificado' }));
      } finally {
        await community.context.close();
      }
    }
  }
} finally {
  await browser.close();
}
