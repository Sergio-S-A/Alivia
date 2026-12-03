import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { fileURLToPath } from 'node:url';
import { clientModuleUrl } from './helpers/client-module.mjs';
import { operationalFixture } from './helpers/operational-fixture.mjs';
import { projectWorkspace, workspaceLocation } from '../apps/api/src/workspace.mjs';

const { sanitizeNonNegativeInteger, sanitizeCoordinate } = await import(
  clientModuleUrl(new URL('../apps/web/src/numeric-input.ts', import.meta.url))
);
const { ADMIN_LOGIN_PATH, guidedAccess, isLoginRoute, sessionMatchesGuidedAccess } = await import(
  clientModuleUrl(new URL('../apps/web/src/landing/guided-access.ts', import.meta.url))
);
const { composeSituationValue, parseSituationValue } = await import(
  clientModuleUrl(new URL('../apps/web/src/situation-selection.ts', import.meta.url))
);

test('sanitizeNonNegativeInteger bloquea negativos, letras, decimales y símbolos silenciosamente', () => {
  assert.deepEqual(sanitizeNonNegativeInteger(''), { value: '', accepted: true, reason: 'ok' });
  assert.deepEqual(sanitizeNonNegativeInteger('1'), { value: '1', accepted: true, reason: 'ok' });
  assert.deepEqual(sanitizeNonNegativeInteger('005'), { value: '5', accepted: true, reason: 'ok' });
  assert.deepEqual(sanitizeNonNegativeInteger('-5'), { value: '5', accepted: true, reason: 'ok' });
  assert.deepEqual(sanitizeNonNegativeInteger('-'), { value: '', accepted: true, reason: 'ok' });
  assert.deepEqual(sanitizeNonNegativeInteger('abc'), { value: '', accepted: true, reason: 'ok' });
  assert.deepEqual(sanitizeNonNegativeInteger('1e5'), {
    value: '15',
    accepted: true,
    reason: 'ok',
  });
  assert.deepEqual(sanitizeNonNegativeInteger('12.5'), {
    value: '125',
    accepted: true,
    reason: 'ok',
  });
  assert.deepEqual(sanitizeNonNegativeInteger('0', { min: 0 }), {
    value: '0',
    accepted: true,
    reason: 'ok',
  });
  assert.deepEqual(sanitizeNonNegativeInteger('0', { min: 1 }), {
    value: '',
    accepted: false,
    reason: 'min-zero',
  });
  assert.deepEqual(sanitizeNonNegativeInteger('0', { min: 0, excludeZero: true }), {
    value: '',
    accepted: false,
    reason: 'min-zero',
  });
  assert.deepEqual(sanitizeNonNegativeInteger('50', { min: 1, max: 20 }), {
    value: '50',
    accepted: false,
    reason: 'max',
  });
  assert.deepEqual(sanitizeNonNegativeInteger('20', { min: 1, max: 20 }), {
    value: '20',
    accepted: true,
    reason: 'ok',
  });
});

test('sanitizeCoordinate acepta latitudes y longitudes negativas con punto o coma y bloquea letras o notación científica', () => {
  assert.equal(sanitizeCoordinate('-5.1945'), '-5.1945');
  assert.equal(sanitizeCoordinate('-80,6328'), '-80.6328');
  assert.equal(sanitizeCoordinate('-5.19e4abc'), '-5.194');
  assert.equal(sanitizeCoordinate('+12.34'), '12.34');
  assert.equal(sanitizeCoordinate('--5..19-2'), '-5.192');
  assert.equal(sanitizeCoordinate('.5'), '0.5');
  assert.equal(sanitizeCoordinate('-.5'), '-0.5');
});

test('sessionMatchesGuidedAccess solo auto-reanuda cuando el acceso guiado coincide con la sesión activa', () => {
  assert.equal(sessionMatchesGuidedAccess({ role: 'BRI' }, '?acceso=traslado'), true);
  assert.equal(sessionMatchesGuidedAccess({ role: 'BRI' }, '?acceso=comunidad'), false);
  assert.equal(sessionMatchesGuidedAccess({ role: 'BRI' }, '?acceso=aporte'), false);
  assert.equal(sessionMatchesGuidedAccess({ role: 'COM' }, '?acceso=comunidad'), true);
  assert.equal(sessionMatchesGuidedAccess({ role: 'ONG' }, '?acceso=aporte'), true);
  assert.equal(
    sessionMatchesGuidedAccess({ role: 'PENDING', accessType: 'COM' }, '?acceso=comunidad'),
    true,
  );
  assert.equal(
    sessionMatchesGuidedAccess({ role: 'PENDING', accessType: 'COM' }, '?acceso=aporte'),
    false,
  );
  assert.equal(sessionMatchesGuidedAccess({ role: 'BRI' }, ''), true);
  assert.equal(sessionMatchesGuidedAccess(null, '?acceso=comunidad'), false);
  assert.equal(isLoginRoute('/'), true);
  assert.equal(isLoginRoute('/login'), true);
  assert.equal(isLoginRoute(ADMIN_LOGIN_PATH), true);
  assert.equal(isLoginRoute('/landing'), false);
  assert.equal(isLoginRoute('/rastrear'), false);
  assert.equal(guidedAccess('', ADMIN_LOGIN_PATH)?.accessType, 'ADMIN');
  assert.equal(sessionMatchesGuidedAccess({ role: 'ADMIN' }, '', ADMIN_LOGIN_PATH), true);
  assert.equal(sessionMatchesGuidedAccess({ role: 'COM' }, '', ADMIN_LOGIN_PATH), false);
  assert.equal(sessionMatchesGuidedAccess({ role: 'ADMIN' }, '?acceso=comunidad', '/login'), false);
});

test('situation-selection mantiene presets intactos y solo agrega texto libre cuando Otros está activo', () => {
  assert.deepEqual(parseSituationValue(''), {
    selectedPresets: [],
    hasOther: false,
    otherText: '',
  });
  assert.deepEqual(parseSituationValue('Lluvias / inundación · Sin agua o luz'), {
    selectedPresets: ['Lluvias / inundación', 'Sin agua o luz'],
    hasOther: false,
    otherText: '',
  });
  assert.deepEqual(parseSituationValue('Lluvias / inundación · Puente caído en acceso norte'), {
    selectedPresets: ['Lluvias / inundación'],
    hasOther: true,
    otherText: 'Puente caído en acceso norte',
  });
  assert.equal(
    composeSituationValue(['Lluvias / inundación'], false, 'Texto residual que no debe entrar'),
    'Lluvias / inundación',
  );
  assert.equal(
    composeSituationValue(['Lluvias / inundación'], true, '  Puente caído  '),
    'Lluvias / inundación · Puente caído',
  );
  assert.equal(composeSituationValue([], true, '  '), '');
});

test('Solicitar ayuda y Registrar ingreso usan retícula centrada, sin +5, sin Actualizar y con pie integrado de borrador', async () => {
  const { createServer } = await import('vite');
  const f = operationalFixture();
  const previousLocation = globalThis.location;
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
    globalThis.location = new URL('http://localhost/comuna/solicitudes/nueva');
    const d = f.store.read();
    const comUser = d.users.find((u) => u.id === f.representative);
    const ngoUser = d.users.find((u) => u.id === f.ngo);
    const comData = projectWorkspace(
      d,
      comUser,
      workspaceLocation('/comuna/solicitudes/nueva', comUser),
      'test',
    );
    const ngoData = projectWorkspace(
      d,
      ngoUser,
      workspaceLocation('/ong/inventario/ingresos/nuevo', ngoUser),
      'test',
    );

    const { default: NewRequest } = await vite.ssrLoadModule('/src/NewRequest.tsx');
    const { StockEntry } = await vite.ssrLoadModule('/src/OngPages.tsx');
    const { default: IntegerInput } = await vite.ssrLoadModule('/src/IntegerInput.tsx');
    const { WorkspaceRefreshContext } = await vite.ssrLoadModule('/src/ui.tsx');

    const refreshCtx = { refresh: () => {}, refreshing: false };
    const noop = async () => ({ message: '' });

    const newReqHtml = renderToStaticMarkup(
      createElement(
        WorkspaceRefreshContext.Provider,
        { value: refreshCtx },
        createElement(NewRequest, { data: comData, command: noop, busy: false }),
      ),
    );
    assert.match(newReqHtml, /class="focused-form-shell request-form-shell"/);
    assert.doesNotMatch(newReqHtml, /page-refresh|Actualizar/);
    assert.doesNotMatch(newReqHtml, /\+5|qty-boost/);
    assert.match(newReqHtml, /Seleccionados/);
    assert.match(newReqHtml, /Continuar/);
    assert.doesNotMatch(newReqHtml, /Guardar borrador/);
    assert.match(newReqHtml, /request-draft-indicator/);

    // With 32 products, catalog paginates automatically (10 per page)
    const manyProducts = Array.from({ length: 32 }, (_, idx) => ({
      id: `prod-${idx + 1}`,
      name: `Insumo ${idx + 1}`,
      unit: 'unidad',
      category: 'General',
      expires: false,
    }));
    const paginatedHtml = renderToStaticMarkup(
      createElement(
        WorkspaceRefreshContext.Provider,
        { value: refreshCtx },
        createElement(NewRequest, {
          data: { ...comData, products: manyProducts },
          command: noop,
          busy: false,
        }),
      ),
    );
    assert.match(paginatedHtml, /Mostrando 1–10 de 32 productos/);
    assert.match(paginatedHtml, /1 \/ 4/);

    const stockEntryHtml = renderToStaticMarkup(
      createElement(
        WorkspaceRefreshContext.Provider,
        { value: refreshCtx },
        createElement(StockEntry, { data: ngoData, command: noop, busy: false }),
      ),
    );
    assert.match(stockEntryHtml, /class="focused-form-shell"/);
    assert.doesNotMatch(stockEntryHtml, /page-refresh|Actualizar/);
    assert.match(stockEntryHtml, /type="checkbox"/i);
    assert.doesNotMatch(stockEntryHtml, /Lote \(opcional\)/i);
    assert.doesNotMatch(stockEntryHtml, /type="number"/i);

    const intHtml = renderToStaticMarkup(
      createElement(IntegerInput, { value: '1', min: 1, onValueChange: () => {} }),
    );
    assert.match(intHtml, /value="1"/);
    assert.match(intHtml, /pattern="\[0-9\]\*"/);
    assert.doesNotMatch(intHtml, /field-error|igual o mayor que cero/);
  } finally {
    globalThis.location = previousLocation;
    await vite.close();
    f.store.close();
  }
});
