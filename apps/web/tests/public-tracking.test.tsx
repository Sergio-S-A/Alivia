// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import PublicTracking from '../src/PublicTracking';
import { configureNavigation } from '../src/navigation';
import type { Shipment, Tracking } from '../src/public-tracking';

const alv = 'ALV-7K9M2P';
const env = 'ENV-G83F89';
const at = '2026-12-13T01:02:35.284Z';
const request = {
  code: alv,
  communeName: 'CASTILLA',
  zone: 'Piura',
  state: 'LLEGADA_REGISTRADA',
  stageLabel: 'Llegó · falta confirmar la recepción',
  updatedAt: at,
};
const shipment: Shipment = {
  code: env,
  state: 'LLEGADA_REGISTRADA',
  stateLabel: 'Llegó · esperando confirmación',
  acceptedAt: at,
  withdrawnAt: at,
  arrivedAt: at,
  confirmedAt: null,
  receiptState: null,
  lines: [{ productId: 'agua', name: 'Agua', unit: 'botella', quantity: 50 }],
};
const product = {
  productId: 'agua',
  name: 'Agua',
  unit: 'botella',
  requested: 50,
  committed: 50,
  withdrawn: 50,
  confirmed: 0,
  differences: 0,
};
const arrival: Tracking = {
  ...request,
  queriedCode: alv,
  focusedDispatchCode: null,
  items: [product],
  dispatches: [shipment],
  steps: ['requested', 'committed', 'prepared', 'transit', 'confirmed'].map((key, index) => ({
    key,
    status: index === 4 ? 'current' : 'done',
    at: index === 4 ? null : at,
  })),
};
const directory = {
  items: [{ ...request, createdAt: '2026-12-12T22:37:29.061Z', stage: 4, itemsSummary: '50 Agua' }],
  pagination: { page: 1, pageSize: 12, total: 1, totalPages: 1, from: 1, to: 1 },
  facets: { countsByStage: { all: 7 } },
};

const amounts = () =>
  Array.from(document.querySelectorAll('.rt-balance .rt-product'), (row) =>
    Array.from(row.querySelectorAll('dd'), (cell) => cell.textContent),
  );

const get = (data: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(data)),
  );

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  configureNavigation(undefined);
});

it('keeps the selected list context and uses the filtered count, not global counters', async () => {
  get(directory);
  render(<PublicTracking search="?q=Castilla&stage=transit&page=2&pageSize=24" />);
  const row = await screen.findByRole('link', { name: /Distrito de Castilla/ });
  expect(row.getAttribute('href')).toBe(
    '/rastrear/' + alv + '?stage=transit&q=Castilla&page=2&pageSize=24',
  );
  expect(screen.getByRole('heading', { name: 'Resultados (1)' })).toBeTruthy();
  expect(row.textContent).not.toContain('Agua');
  expect(row.querySelector('time')?.dateTime).toBe('2026-12-12T22:37:29.061Z');
  expect(row.textContent).not.toMatch(/ALV-|ENV-|20:02|Ver más detalles/);
  expect(row.textContent).toMatch(/Inicio: 12 dic.*17:37/);
  expect(row.querySelectorAll('.rt-reached')).toHaveLength(5);
  expect(screen.queryByText(/Todas \(7\)/)).toBeNull();
  expect((screen.getByRole('radio', { name: 'En curso' }) as HTMLInputElement).checked).toBe(true);
});

it('switches stage filters via native segmented radios without showing clear-search when q is empty', async () => {
  get(directory);
  const go = vi.fn();
  configureNavigation(go);
  render(<PublicTracking search="?stage=open" />);
  await screen.findByText('Llegó · por confirmar');
  expect(screen.queryByRole('link', { name: /Limpiar búsqueda|Quitar filtros/ })).toBeNull();
  fireEvent.click(screen.getByRole('radio', { name: 'Con recepción' }));
  expect(go).toHaveBeenCalledWith('/rastrear?stage=delivered', false);
});

it('shows clear-search only when a text search is active and preserves the chosen stage', async () => {
  get(directory);
  render(<PublicTracking search="?q=Castilla&stage=transit" />);
  await screen.findByText('Llegó · por confirmar');
  const clear = screen.getByRole('link', { name: 'Limpiar búsqueda' });
  expect(clear.getAttribute('href')).toBe('/rastrear?stage=transit');
});

it.each([
  [' env-g83f89 ', '/rastrear/ENV-G83F89'],
  [' alv-7k9m2p ', '/rastrear/ALV-7K9M2P'],
  ['Botiquín', '/rastrear?q=Botiqu%C3%ADn'],
])('routes a search for %s', async (term, path) => {
  get(directory);
  const go = vi.fn();
  configureNavigation(go);
  render(<PublicTracking search="" />);
  await screen.findByText('Llegó · por confirmar');
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: term } });
  fireEvent.submit(screen.getByRole('search'));
  expect(go).toHaveBeenCalledWith(path, false);
});

it('renders complete request detail with stepper, product balance, shipments and Peru local time', async () => {
  get(arrival);
  render(<PublicTracking code={alv} search="?q=Castilla&stage=transit&page=2" />);
  expect(
    await screen.findByText(
      'La brigada registró la llegada; falta que la comunidad confirme lo recibido.',
    ),
  ).toBeTruthy();
  expect(screen.getByRole('heading', { level: 1, name: 'Distrito de Castilla' })).toBeTruthy();
  expect(screen.getByText(/Inicio:/).textContent).toMatch(/12 dic.*20:02 \(hora de Perú\)/);
  expect(screen.getByRole('list', { name: 'Etapas de la solicitud' })).toBeTruthy();
  expect(screen.getByRole('region', { name: 'Cantidades de la solicitud' })).toBeTruthy();
  expect(screen.getByRole('link', { name: /Volver a resultados/ }).getAttribute('href')).toBe(
    '/rastrear?stage=transit&q=Castilla&page=2',
  );
  expect(screen.getByRole('link', { name: new RegExp(env) }).getAttribute('href')).toBe(
    '/rastrear/' + env + '?stage=transit&q=Castilla&page=2',
  );
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith('/api/public/track/' + alv, expect.anything());
});

it('does not turn a partial count into a final receipt or infer a difference', async () => {
  get({
    ...arrival,
    state: 'PARCIAL',
    dispatches: [{ ...shipment, receiptState: 'PARCIAL', stateLabel: 'Conteo parcial registrado' }],
    items: [{ ...product, confirmed: 40 }],
  });
  render(<PublicTracking code={alv} search="" />);
  expect(await screen.findByText(/registró un conteo parcial/)).toBeTruthy();
  expect(amounts()).toEqual([['50', '50', '40']]);
  expect(
    within(screen.getByRole('region', { name: 'Cantidades de la solicitud' })).getByText(
      'Conteo parcial',
    ),
  ).toBeTruthy();
  expect(screen.queryByText(/Diferencia:/)).toBeNull();
  expect(screen.queryByText('Recepción confirmada')).toBeNull();
});

it.each([
  [40, 10],
  [0, 50],
])(
  'shows %i confirmed and only the documented difference of %i',
  async (confirmed, differences) => {
    get({
      ...arrival,
      queriedCode: env,
      focusedDispatchCode: env,
      state: 'CON_OBSERVACIONES',
      dispatches: [
        {
          ...shipment,
          receiptState: 'CON_OBSERVACIONES',
          confirmedAt: at,
          stateLabel: 'Recibido con observaciones',
        },
      ],
      items: [{ ...product, confirmed, differences }],
      steps: arrival.steps.map((s) => (s.key === 'confirmed' ? { ...s, status: 'alert', at } : s)),
    });
    render(<PublicTracking code={env} search="" />);
    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: 'Recibido con diferencias',
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole('list', { name: 'Productos de la solicitud' }).closest('details'),
    ).toBeNull();
    expect(amounts()[0][2]).toBe(String(confirmed));
    expect(screen.getByText(/Diferencia:/).textContent).toContain(String(differences));
  },
);

it('keeps a reservation distinct from a shipment or a pending receipt', async () => {
  get({
    ...arrival,
    state: 'EN_ATENCION',
    dispatches: [],
    items: [{ ...product, committed: 40, withdrawn: 0 }],
    steps: arrival.steps.map((step, i) =>
      i < 2 ? step : { ...step, at: null, status: 'pending' },
    ),
  });
  render(<PublicTracking code={alv} search="" />);
  expect(await screen.findByText('Hay ayuda reservada para esta solicitud.')).toBeTruthy();
  expect(amounts()).toEqual([['50', '40']]);
  expect(screen.getByText('Reservado')).toBeTruthy();
  expect(screen.queryByText('Enviado')).toBeNull();
  expect(screen.queryByText(/Diferencia:/)).toBeNull();
});

it('does not label a returned load as in transit or awaiting receipt', async () => {
  get({
    ...arrival,
    state: 'EN_TRANSITO',
    dispatches: [
      { ...shipment, state: 'DEVUELTO', stateLabel: 'Carga devuelta a acopio', arrivedAt: null },
    ],
  });
  render(<PublicTracking code={alv} search="" />);
  expect(await screen.findByText('La ayuda se devolvió al centro de acopio.')).toBeTruthy();
  expect(amounts()).toEqual([['50', '50', 'Sin confirmar']]);
  expect(screen.queryByText('En camino')).toBeNull();
  expect(screen.queryByText(/Diferencia:/)).toBeNull();
});

it('distinguishes planned cargo from a withdrawn load in the same request', async () => {
  get({
    ...arrival,
    queriedCode: env,
    focusedDispatchCode: env,
    dispatches: [
      {
        ...shipment,
        state: 'AUTORIZADO',
        stateLabel: 'Listo para recojo',
        withdrawnAt: null,
        arrivedAt: null,
      },
      { ...shipment, code: 'ENV-X7M2PA' },
    ],
  });
  render(<PublicTracking code={env} search="" />);
  await screen.findByText('Carga prevista');
  expect(screen.getByRole('heading', { level: 2, name: 'Listo para recojo' })).toBeTruthy();
  expect(screen.queryByText('Llegó · falta confirmación')).toBeNull();
});

it('does not report zero confirmed for products not yet counted', async () => {
  get({
    ...arrival,
    queriedCode: env,
    focusedDispatchCode: env,
    state: 'PARCIAL',
    dispatches: [{ ...shipment, receiptState: 'PARCIAL' }],
  });
  render(<PublicTracking code={env} search="" />);
  expect(await screen.findByText('En conteo')).toBeTruthy();
  expect(amounts()).toEqual([['50', '50', 'En conteo']]);
  expect(screen.queryByText('La comunidad confirmó')).toBeNull();
});

it('limits a shipment to the quantities carried, not the entire request', async () => {
  get({
    ...arrival,
    queriedCode: env,
    focusedDispatchCode: env,
    dispatches: [
      {
        ...shipment,
        code: 'ENV-X7M2PA',
        receiptState: 'CONFORME',
        confirmedAt: at,
        stateLabel: 'Recibido conforme',
      },
      shipment,
    ],
    state: 'PARCIAL',
    items: [{ ...product, confirmed: 25 }],
  });
  render(<PublicTracking search={'?codigo=' + env + '&q=Castilla'} />);
  await screen.findByRole('heading', { level: 2, name: 'Llegó · falta confirmación' });
  expect(screen.getByRole('heading', { level: 1, name: 'Distrito de Castilla' })).toBeTruthy();
  expect(screen.getByText(env)).toBeTruthy();
  expect(screen.getByRole('link', { name: /Volver a la solicitud ALV/ }).getAttribute('href')).toBe(
    '/rastrear/' + alv + '?q=Castilla',
  );
  expect(screen.getByRole('heading', { level: 2, name: 'Carga retirada' })).toBeTruthy();
  expect(screen.queryByText('Confirmado')).toBeNull();
  expect(screen.queryByText('25')).toBeNull();
  expect(screen.queryByText('ENV-X7M2PA')).toBeNull();
  expect(screen.getByText('50')).toBeTruthy();
  expect(document.querySelector('a[href^="/transacciones"]')).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('shows a retry after a server failure instead of an endless loading label', async () => {
  const query = vi
    .fn()
    .mockResolvedValueOnce(new Response('Error interno', { status: 503 }))
    .mockResolvedValueOnce(Response.json(directory));
  vi.stubGlobal('fetch', query);
  render(<PublicTracking search="" />);
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/Cargando solicitudes|Error interno/);
  fireEvent.click(screen.getByText('Reintentar'));
  expect(await screen.findByText('Llegó · por confirmar')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('distinguishes empty search results from invalid responses', async () => {
  get({
    ...directory,
    items: [],
    pagination: { ...directory.pagination, total: 0, from: 0, to: 0 },
  });
  render(<PublicTracking search="?q=Prueba" />);
  expect(await screen.findByText(/No hay solicitudes con estos criterios/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Limpiar búsqueda' }).getAttribute('href')).toBe(
    '/rastrear',
  );
  expect(screen.getByRole('link', { name: 'Ver todas las solicitudes' }).getAttribute('href')).toBe(
    '/rastrear',
  );
});

it('retains previously read information during an outage and refreshes after reconnecting', async () => {
  get(arrival);
  render(<PublicTracking code={alv} search="" />);
  await screen.findByText(
    'La brigada registró la llegada; falta que la comunidad confirme lo recibido.',
  );
  fireEvent(window, new Event('offline'));
  expect(screen.getByRole('alert').textContent).toMatch(/Sin conexión/);
  expect(screen.getByText(/Inicio:/).textContent).toContain('20:02');
  fireEvent(window, new Event('online'));
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('does not fetch an invalid code, and offers a correction when a valid code is missing', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('', { status: 404 })),
  );
  const { rerender } = render(<PublicTracking code="ALV-XXXX" search="" />);
  expect(screen.getByText(/Revisa el código/)).toBeTruthy();
  expect(fetch).not.toHaveBeenCalled();
  rerender(<PublicTracking code={alv} search="" />);
  expect(await screen.findByText(/No encontramos ese código/)).toBeTruthy();
  expect(screen.getByDisplayValue(alv)).toBeTruthy();
  expect(screen.queryByText('Reintentar')).toBeNull();
});

it('does not render broken records or server details', async () => {
  get({ code: alv, error: 'Contenido interno' });
  render(<PublicTracking code={alv} search="" />);
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.queryByText(/Contenido interno/)).toBeNull();
  expect(screen.getByText('Reintentar')).toBeTruthy();
});

it('keeps partial compliant quantities distinct from requested, sent and documented differences', async () => {
  const carpa = { productId: 'carpa', name: 'Carpa familiar', unit: 'unidades' };
  get({
    ...arrival,
    queriedCode: env,
    focusedDispatchCode: env,
    communeName: 'Sector El Arenal',
    zone: 'Castilla',
    state: 'PARCIAL',
    dispatches: [{ ...shipment, receiptState: 'PARCIAL', lines: [{ ...carpa, quantity: 6 }] }],
    items: [{ ...carpa, requested: 8, committed: 6, withdrawn: 6, confirmed: 3, differences: 1 }],
    steps: arrival.steps.map((s) => (s.key === 'confirmed' ? { ...s, at } : s)),
  });
  render(<PublicTracking code={env.toLowerCase()} search="" />);
  await screen.findByRole('heading', { level: 2, name: 'Conteo en curso' });
  expect(amounts()).toEqual([['8', '6', '3']]);
  expect(
    within(screen.getByRole('region', { name: 'Cantidades de la solicitud' })).getByText(
      'Conteo parcial',
    ),
  ).toBeTruthy();
  expect(
    within(screen.getByRole('region', { name: 'Cantidades de la solicitud' })).getByText(
      /Diferencia:/,
    ).textContent,
  ).toContain('1');
  expect(document.querySelector('a[href^="/transacciones"]')).toBeNull();
  expect(screen.queryByRole('searchbox')).toBeNull();
});

it('does not call two arrivals a complete receipt when only one is confirmed', async () => {
  const blanket = { ...product, productId: 'frazada', name: 'Frazada', unit: 'unidad' };
  get({
    ...arrival,
    state: 'PARCIAL',
    items: [{ ...product, confirmed: 50 }, blanket],
    dispatches: [
      { ...shipment, confirmedAt: at, receiptState: 'CONFORME', stateLabel: 'Recibido conforme' },
      { ...shipment, code: 'ENV-X7M2PA', lines: [{ ...blanket, quantity: 50 }] },
    ],
  });
  render(<PublicTracking code={alv} search="?q=Castilla&page=2" />);
  await screen.findByText('La comunidad confirmó 1 de 2 envíos.');
  expect(screen.getByRole('heading', { level: 2, name: 'Envíos asociados' })).toBeTruthy();
  expect(screen.getByText(env)).toBeTruthy();
  expect(screen.getByText('ENV-X7M2PA')).toBeTruthy();
});

it('rejects a mismatched response instead of showing a different request', async () => {
  get(arrival);
  render(<PublicTracking code="ALV-X7M2PA" search="" />);
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.queryByText('Llegada registrada')).toBeNull();
});

async function tick(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

it('keeps the directory stable, coalesces resume events and preserves search edits and focus', async () => {
  vi.useFakeTimers();
  get(directory);
  render(<PublicTracking search="?q=Castilla&stage=transit" />);
  await tick(0);
  const input = screen.getByRole('searchbox') as HTMLInputElement;
  fireEvent.change(input, { target: { value: 'Agua' } });
  input.focus();
  expect(screen.queryByRole('button', { name: 'Actualizar' })).toBeNull();
  await tick(180_000);
  expect(fetch).toHaveBeenCalledTimes(1);
  fireEvent(window, new Event('online'));
  fireEvent(document, new Event('visibilitychange'));
  await tick(249);
  expect(fetch).toHaveBeenCalledTimes(1);
  await tick(1);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch).toHaveBeenLastCalledWith(
    '/api/public/cases?stage=transit&q=Castilla',
    expect.anything(),
  );
  expect(document.activeElement).toBe(input);
  expect(input.value).toBe('Agua');
  await tick(180_000);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('rechecks an open detail after a minute without replacing content or focus', async () => {
  vi.useFakeTimers();
  const query = vi
    .fn()
    .mockResolvedValueOnce(Response.json(arrival))
    .mockResolvedValueOnce(
      Response.json({
        ...arrival,
        state: 'PARCIAL',
        dispatches: [{ ...shipment, receiptState: 'PARCIAL' }],
      }),
    );
  vi.stubGlobal('fetch', query);
  const { unmount } = render(<PublicTracking code={alv} search="" />);
  await tick(0);
  const back = screen.getByRole('link', { name: 'Buscar otra ayuda' });
  back.focus();
  expect(screen.queryByRole('button', { name: 'Actualizar' })).toBeNull();
  await tick(59_999);
  expect(query).toHaveBeenCalledTimes(1);
  await tick(1);
  expect(query).toHaveBeenCalledTimes(2);
  expect(document.activeElement).toBe(back);
  expect(screen.getByText(/registró un conteo parcial/)).toBeTruthy();
  expect(screen.queryByText('Consultando seguimiento…')).toBeNull();
  unmount();
  await tick(90_000);
  expect(query).toHaveBeenCalledTimes(2);
});

it('pauses while hidden or offline and resumes once when both conditions clear', async () => {
  vi.useFakeTimers();
  get({ ...arrival, queriedCode: env, focusedDispatchCode: env });
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  render(<PublicTracking code={env} search="" />);
  await tick(0);
  visibility.mockReturnValue('hidden');
  fireEvent(document, new Event('visibilitychange'));
  await tick(180_000);
  expect(fetch).toHaveBeenCalledTimes(1);
  online.mockReturnValue(false);
  fireEvent(window, new Event('offline'));
  visibility.mockReturnValue('visible');
  fireEvent(document, new Event('visibilitychange'));
  await tick(180_000);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('alert').textContent).toContain('Sin conexión');
  expect(screen.queryByText('Reintentar')).toBeNull();
  online.mockReturnValue(true);
  fireEvent(window, new Event('online'));
  fireEvent(document, new Event('visibilitychange'));
  await tick(250);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('alert')).toBeNull();
  await tick(60_000);
  expect(fetch).toHaveBeenCalledTimes(3);
});

it('keeps the last check distinct from the event date and backs off failed detail checks', async () => {
  vi.useFakeTimers();
  const response = { ...arrival, queriedCode: env, focusedDispatchCode: env };
  vi.setSystemTime(new Date('2026-12-14T03:15:00Z'));
  const query = vi
    .fn()
    .mockResolvedValueOnce(Response.json(response))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json(response))
    .mockResolvedValueOnce(Response.json(response));
  vi.stubGlobal('fetch', query);
  render(<PublicTracking code={env} search="" />);
  await tick(0);
  await tick(60_000);
  expect(screen.getByRole('alert').textContent).toContain('22:15');
  expect(screen.getByTitle(/Último registro/).textContent).toContain('20:02');
  expect(amounts()[0][1]).toBe('50');
  expect(screen.getByText('Reintentar')).toBeTruthy();
  await tick(60_000);
  expect(query).toHaveBeenCalledTimes(3);
  await tick(119_999);
  expect(query).toHaveBeenCalledTimes(3);
  await tick(1);
  expect(query).toHaveBeenCalledTimes(4);
  expect(screen.queryByRole('alert')).toBeNull();
  await tick(60_000);
  expect(query).toHaveBeenCalledTimes(5);
});

it('has no self-link or registration detour in public search and avoids duplicate search entries', async () => {
  get(directory);
  const go = vi.fn();
  configureNavigation(go);
  render(<PublicTracking search="?q=Castilla" />);
  await screen.findByText('Llegó · por confirmar');
  expect(screen.queryByRole('link', { name: 'Rastrear' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Solicitar acceso' })).toBeNull();
  expect(document.querySelectorAll('header a[href="/"]')).toHaveLength(1);
  expect(screen.getByRole('navigation', { name: 'Secciones públicas' })).toBeTruthy();
  fireEvent.submit(screen.getByRole('search'));
  expect(go).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Resultados (1)' }));
});

it('marks Solicitudes active in the mobile thumb bar and returns to search on tap', async () => {
  get(directory);
  window.scrollTo = vi.fn();
  render(<PublicTracking search="" />);
  await screen.findByText('Llegó · por confirmar');
  const thumbNav = screen.getByRole('navigation', { name: 'Secciones públicas' });
  expect(within(thumbNav).getByRole('link', { name: 'Inicio' }).getAttribute('href')).toBe('/');
  expect(within(thumbNav).getByRole('link', { name: 'Movimientos' }).getAttribute('href')).toBe(
    '/transacciones',
  );
  const currentTab = within(thumbNav).getByRole('button', { name: 'Solicitudes' });
  expect(currentTab.getAttribute('aria-current')).toBe('page');
  fireEvent.click(currentTab);
  expect(document.activeElement).toBe(screen.getByRole('searchbox'));
  expect(window.scrollTo).toHaveBeenCalled();
});

it('displays community name above district, province and department without redundant repetition', async () => {
  get({
    ...directory,
    items: [
      {
        ...request,
        code: 'ALV-222222',
        communityName: 'Comunidad San Pablo',
        communeName: 'CATACAOS',
        provinceName: 'PIURA',
        departmentName: 'PIURA',
        itemsSummary: '50 Agua',
      },
      {
        ...request,
        code: 'ALV-333333',
        communityName: 'Comunidad Andina',
        communeName: 'CHULUCANAS',
        provinceName: 'MORROPÓN',
        departmentName: 'PIURA',
        itemsSummary: '12 Frazada',
      },
    ],
  });
  render(<PublicTracking search="?q=frazada" />);
  const sameDepRow = await screen.findByRole('link', { name: /Comunidad San Pablo/ });
  expect(within(sameDepRow).getByRole('heading', { name: 'Comunidad San Pablo' })).toBeTruthy();
  expect(sameDepRow.querySelector('.rt-meta')?.textContent).toBe('Catacaos, Piura');
  expect(sameDepRow.textContent).not.toMatch(/Agua|Frazada/);

  const multiTierRow = screen.getByRole('link', { name: /Comunidad Andina/ });
  expect(within(multiTierRow).getByRole('heading', { name: 'Comunidad Andina' })).toBeTruthy();
  expect(multiTierRow.querySelector('.rt-meta')?.textContent).toBe('Chulucanas, Morropón · Piura');
});

it('groups products with differences first and lists mixed shipments clearly in request detail', async () => {
  const items = Array.from({ length: 9 }, (_, i) => ({
    ...product,
    productId: 'p' + i,
    name: 'Producto ' + i,
    confirmed: i < 4 ? 50 : i === 8 ? 46 : 0,
    differences: i === 8 ? 4 : 0,
  }));
  const lines = items.map(({ name, unit, productId }) => ({ name, unit, productId, quantity: 50 }));
  get({
    ...arrival,
    state: 'CON_OBSERVACIONES',
    items,
    dispatches: [
      {
        ...shipment,
        confirmedAt: at,
        receiptState: 'CON_OBSERVACIONES',
        stateLabel: 'Recibido con observaciones',
        lines: [...lines.slice(0, 4), lines[8]],
      },
      {
        ...shipment,
        code: 'ENV-X7M2PA',
        state: 'EN_TRANSITO',
        stateLabel: 'En camino',
        arrivedAt: null,
        lines: lines.slice(4, 8),
      },
    ],
  });
  render(<PublicTracking code={alv} search="" />);
  await screen.findByText(
    'Un envío sigue en camino y la comunidad reportó diferencias en el otro.',
  );
  const groupKinds = Array.from(document.querySelectorAll('.rt-group'), (el) =>
    el.getAttribute('data-kind'),
  );
  expect(groupKinds[0]).toBe('difference');
  expect(screen.getByText('Diferencia: 4')).toBeTruthy();
  expect(screen.getByRole('link', { name: new RegExp(env) })).toBeTruthy();
  expect(screen.getByRole('link', { name: /ENV-X7M2PA/ })).toBeTruthy();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('loads detailed movements only on demand when toggled', async () => {
  const query = vi
    .fn()
    .mockResolvedValueOnce(Response.json(arrival))
    .mockResolvedValueOnce(
      Response.json({
        requestCode: alv,
        dispatchCode: null,
        items: [
          {
            id: '1',
            at,
            actionLabel: 'Llegada registrada en destino',
            code: env,
            summary: '50 Agua',
            hasDifference: false,
          },
        ],
        pagination: { page: 1, pageSize: 10, total: 1, totalPages: 1, from: 1, to: 1 },
      }),
    );
  vi.stubGlobal('fetch', query);
  render(<PublicTracking code={alv} search="" />);
  await screen.findByRole('heading', { level: 1, name: 'Distrito de Castilla' });
  expect(query).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Ver movimientos detallados' }));
  expect(await screen.findByText('Llegada registrada en destino')).toBeTruthy();
  expect(query).toHaveBeenCalledTimes(2);
  expect(query.mock.calls[1][0]).toContain('/api/public/track/' + alv + '/movements?');
});

it('copies code with accessible status announcement outside the button', async () => {
  get(arrival);
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  });
  render(<PublicTracking code={alv} search="" />);
  const btn = await screen.findByRole('button', { name: 'Copiar código' });
  fireEvent.click(btn);
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(alv));
  expect(btn.hasAttribute('disabled')).toBe(false);
  expect(btn.querySelector('[role="status"]')).toBeNull();
  expect(btn.parentElement?.querySelector('[role="status"]')).toBeTruthy();
});

it.each([
  ['PRESENTADA', 'open', 1, 'start', 'Solicitud registrada'],
  ['EN_ATENCION', 'open', 2, 'start', 'Apoyo comprometido'],
  ['PREPARADA', 'transit', 3, 'moving', 'Lista para traslado'],
  ['EN_TRANSITO', 'transit', 4, 'moving', 'Ayuda en camino'],
  ['LLEGADA_REGISTRADA', 'transit', 5, 'moving', 'Llegó · por confirmar'],
  ['INTERRUMPIDO', 'transit', 3, 'attention', 'Traslado con incidencia'],
  ['PARCIAL', 'transit', 5, 'attention', 'Verificando entrega'],
  ['PARCIAL', 'delivered', 5, 'attention', 'Entregada parcialmente'],
  ['CON_OBSERVACIONES', 'delivered', 5, 'attention', 'Recibida con diferencias'],
  ['ENTREGADA', 'delivered', 5, 'attention', 'Entrega registrada'],
  ['ENTREGADA', 'delivered', 6, 'confirmed', 'Entrega completa'],
])(
  'uses only supported milestones for %s (%s, %i)',
  async (state, stageBucket, reached, tone, label) => {
    const item = {
      ...directory.items[0],
      state,
      stageBucket,
      dispatchCodes: [env, 'ENV-8RJPQM'],
      receiptConfirmedAt: tone === 'confirmed' ? '2026-12-13T00:45:00Z' : null,
    };
    get({ ...directory, items: [item] });
    render(<PublicTracking search="" />);
    const row = await screen.findByRole('link', { name: /Distrito de Castilla/ });
    expect(within(row).getByText(label)).toBeTruthy();
    const bar = within(row).getByRole('img', { name: /Etapa:/ });
    expect(bar.children).toHaveLength(6);
    expect(bar.querySelectorAll('.rt-reached')).toHaveLength(reached);
    expect(bar.querySelectorAll('.rt-unresolved')).toHaveLength(tone === 'attention' ? 1 : 0);
    expect(bar.parentElement?.dataset.tone).toBe(tone);
    expect(row.textContent).not.toMatch(/%|Cierre|20:02/);
    expect(row.querySelectorAll('time')).toHaveLength(tone === 'confirmed' ? 2 : 1);
    if (tone === 'confirmed') expect(row.textContent).toMatch(/Entregada: 12 dic.*19:45/);
  },
);

it('labels identical district and province names and never infers an absent start date', async () => {
  get({
    ...directory,
    items: [
      {
        ...request,
        communeName: 'PAITA',
        provinceName: 'PAITA',
        itemsSummary: '1 Agua, 2 Carpa, 3 Kit',
      },
    ],
  });
  render(<PublicTracking search="" />);
  const row = await screen.findByRole('link', { name: /Distrito de Paita/ });
  expect(within(row).getByRole('heading', { name: 'Distrito de Paita' })).toBeTruthy();
  expect(within(row).getByText('Provincia de Paita')).toBeTruthy();
  expect(row.textContent).toContain('Sin fecha registrada');
  expect(row.querySelector('time')).toBeNull();
});

it.each([
  ['ENTREGADA', '2026-12-12T20:00:00Z'],
  ['PARCIAL', '2026-12-13T00:45:00Z'],
  ['CON_OBSERVACIONES', '2026-12-13T00:45:00Z'],
])('ignores conflicting receipt timestamps for %s', async (state, receiptConfirmedAt) => {
  get({
    ...directory,
    items: [{ ...directory.items[0], state, stageBucket: 'delivered', receiptConfirmedAt }],
  });
  render(<PublicTracking search="" />);
  const row = await screen.findByRole('link', { name: /Distrito de Castilla/ });
  expect(row.querySelectorAll('time')).toHaveLength(1);
  expect(row.querySelectorAll('.rt-reached')).toHaveLength(5);
});

it('keeps the requested, sent, confirmed and recorded difference visible without disclosures', async () => {
  const water = {
    ...product,
    name: 'Agua potable',
    unit: 'bidón de 20 L',
    confirmed: 40,
    differences: 10,
  };
  const reply = {
    ...arrival,
    queriedCode: env,
    focusedDispatchCode: env,
    state: 'CON_OBSERVACIONES',
    items: [water],
    dispatches: [
      {
        ...shipment,
        receiptState: 'CON_OBSERVACIONES',
        confirmedAt: at,
        stateLabel: 'Recibido con observaciones',
        lines: [{ ...water, quantity: 50 }],
      },
    ],
  };
  get(reply);
  render(<PublicTracking code={env} search="?page=3" />);
  expect(
    await screen.findByRole('heading', {
      level: 2,
      name: 'Recibido con diferencias',
    }),
  ).toBeTruthy();
  expect(screen.getByText(/bidón de 20 L/)).toBeTruthy();
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.getByText('Pedido')).toBeTruthy();
  expect(screen.getByText('Enviado')).toBeTruthy();
  expect(screen.getByText('Confirmado')).toBeTruthy();
  expect(screen.getByText('Diferencia: 10')).toBeTruthy();
  expect(screen.getByTitle(/Último registro/).textContent).toMatch(/12 dic.*20:02/);
  expect(document.body.textContent).not.toMatch(/perdid|extraviad|faltaron|Comunidad Demo/i);
  expect(screen.getByText('Distrito de Castilla')).toBeTruthy();
  expect(document.querySelector('.rt-balance')?.closest('details')).toBeNull();
  expect(amounts()).toEqual([['50', '50', '40']]);
  expect(screen.getAllByText(/Diferencia:/)).toHaveLength(1);
  expect(screen.getByRole('link', { name: /Volver a la solicitud/ }).getAttribute('href')).toBe(
    '/rastrear/' + alv + '?page=3',
  );
});

it('keeps every pending product on the page and does not equate an open count with a discrepancy', async () => {
  const items = Array.from({ length: 9 }, (_, i) => ({
    ...product,
    name: 'Producto ' + i,
    productId: String(i),
  }));
  get({
    ...arrival,
    queriedCode: env,
    focusedDispatchCode: env,
    items,
    dispatches: [{ ...shipment, lines: items.map((i) => ({ ...i, quantity: 50 })) }],
  });
  render(<PublicTracking code={env} search="" />);
  await screen.findByText('Producto 8');
  const pending = screen.getByRole('list', { name: 'Enviado · por confirmar' });
  expect(within(pending).getAllByRole('listitem')).toHaveLength(9);
  expect(within(pending).getAllByText('50')).toHaveLength(9);
  expect(screen.queryByText(/Diferencia:/)).toBeNull();
});

it('cannot claim full coverage when the aggregate disagrees with requested products', async () => {
  const blanket = {
    ...product,
    productId: 'frazada',
    name: 'Frazada',
    unit: 'unidad',
    requested: 8,
    withdrawn: 0,
    committed: 0,
  };
  get({
    ...arrival,
    state: 'ENTREGADA',
    dispatches: [{ ...shipment, confirmedAt: at, receiptState: 'CONFORME' }],
    items: [{ ...product, requested: 80, confirmed: 50 }, blanket],
  });
  render(<PublicTracking code={alv} search="" />);
  await screen.findByText('La comunidad confirmó que recibió parte de la ayuda.');
  expect(document.body.textContent).not.toMatch(/todo lo solicitado/);
});

it.each([null, '2026-12-12', '2026-12-12T22:20:00', 'not-a-time'])(
  'never guesses a start time from %s or a later event',
  async (createdAt) => {
    get({
      ...arrival,
      createdAt,
      steps: arrival.steps.map((s, i) => (i === 0 ? { ...s, at: null } : s)),
    });
    render(<PublicTracking code={alv} search="" />);
    const start = await screen.findByText(/Inicio:/);
    expect(start.textContent).toBe('Inicio: Sin fecha registrada');
    expect(start.querySelector('time')).toBeNull();
  },
);

it('does not close a request based on an aggregate status when a shipment remains open', async () => {
  get({
    ...arrival,
    state: 'ENTREGADA',
    items: [{ ...product, confirmed: 50 }],
    dispatches: [
      { ...shipment, confirmedAt: at, receiptState: 'CONFORME' },
      { ...shipment, code: 'ENV-X7M2PA', state: 'EN_TRANSITO', arrivedAt: null },
    ],
  });
  render(<PublicTracking code={alv} search="" />);
  await screen.findByText('Un envío se recibió y el otro sigue en camino.');
  expect(document.body.textContent).not.toMatch(/todo lo solicitado/);
});

it.each([
  ['PRESENTADA', 'La solicitud está registrada, aún sin ayuda reservada.'],
  ['PREPARADA', 'La ayuda está lista para que la recoja una brigada.'],
  ['ENTREGADA', 'Falta verificar la recepción de la ayuda.'],
])('does not describe an unconfirmed dispatch as a delivery for %s', async (state, progress) => {
  get({ ...arrival, state, dispatches: [], items: [{ ...product, withdrawn: 0 }] });
  render(<PublicTracking code={alv} search="" />);
  await screen.findByText(progress);
});

it.each([
  ['CONFORME', 50, 0, 'La comunidad confirmó que recibió todo lo solicitado.'],
  ['CON_OBSERVACIONES', 40, 10, 'La comunidad informó que lo recibido no coincide con lo enviado.'],
  ['CON_OBSERVACIONES', 0, 50, 'La comunidad informó que lo recibido no coincide con lo enviado.'],
] as const)(
  'only reports complete delivery for conforming receipt: %s %i',
  async (receiptState, confirmed, differences, progress) => {
    get({
      ...arrival,
      state: 'ENTREGADA',
      dispatches: [{ ...shipment, receiptState, confirmedAt: at }],
      items: [{ ...product, confirmed, differences }],
    });
    render(<PublicTracking code={alv} search="" />);
    await screen.findByText(progress);
  },
);

it.each([
  ['DEVUELTO', 'La ayuda se devolvió al centro de acopio.'],
  ['RETIRO_IMPOSIBLE', 'La brigada no pudo recoger la ayuda.'],
  ['CANCELADO', 'El traslado se canceló.'],
  ['CONCILIADO', 'El envío se cerró sin confirmación de la comunidad.'],
])('explains %s without assuming receipt or inventing a new dispatch', async (state, progress) => {
  get({ ...arrival, dispatches: [{ ...shipment, state, arrivedAt: null }] });
  render(<PublicTracking code={alv} search="" />);
  await screen.findByText(progress);
});

it('distinguishes a registered arrival from another shipment still in transit', async () => {
  get({
    ...arrival,
    dispatches: [
      shipment,
      { ...shipment, code: 'ENV-X7M2PA', state: 'EN_TRANSITO', arrivedAt: null },
    ],
  });
  render(<PublicTracking code={alv} search="" />);
  await screen.findByText(
    'Un envío sigue en camino y otro espera la confirmación de la comunidad.',
  );
});

it.each([
  ['INTERRUMPIDO', null, 'La comunidad confirmó 1 de 2 envíos; un traslado se interrumpió.'],
  ['LLEGADA_REGISTRADA', 'PARCIAL', 'La comunidad confirmó 1 de 2 envíos; hay un conteo parcial.'],
] as const)('shows %s alongside one confirmed shipment', async (state, receiptState, progress) => {
  get({
    ...arrival,
    dispatches: [
      { ...shipment, confirmedAt: at, receiptState: 'CONFORME' },
      { ...shipment, code: 'ENV-X7M2PA', state, receiptState },
    ],
  });
  render(<PublicTracking code={alv} search="" />);
  await screen.findByText(progress);
});

it('does not use a later timestamp from another shipment', async () => {
  const otherTime = '2026-12-14T02:01:35.000Z';
  get({
    ...arrival,
    queriedCode: env,
    focusedDispatchCode: env,
    updatedAt: otherTime,
    dispatches: [shipment, { ...shipment, code: 'ENV-X7M2PA', confirmedAt: otherTime }],
    timeline: [{ code: 'ENV-X7M2PA', type: 'RECEPCION_CONFORME', at: otherTime }],
  });
  render(<PublicTracking code={env} search="" />);
  await screen.findByRole('heading', { level: 2, name: 'Carga retirada' });
  expect(screen.getByTitle(/Último registro/).querySelector('time')?.dateTime).toBe(at);
  expect(screen.queryByText('ENV-X7M2PA')).toBeNull();
});
