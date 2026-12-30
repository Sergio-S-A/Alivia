// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import PublicTracking from '../src/PublicTracking';
import { configureNavigation } from '../src/navigation';
import {
  buildAidSummaries,
  buildProductTracks,
  detectDatePreset,
  directoryFilters,
  formatDateRangeChip,
  presetFromDate,
  suffix,
  type Shipment,
  type Tracking,
} from '../src/public-tracking';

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

const cargoRows = () =>
  Array.from(document.querySelectorAll('.rt-cargo .rt-quantities > li'), (row) => ({
    qty: row.querySelector('strong')?.textContent ?? '',
    sub: row.querySelector('.rt-qty-sub')?.textContent ?? null,
  }));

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
  const rowLink = await screen.findByRole('link', { name: /Distrito de Castilla/ });
  const row = rowLink.closest('article')!;
  expect(rowLink.getAttribute('href')).toBe(
    '/rastrear/' + alv + '?stage=transit&q=Castilla&page=2&pageSize=24',
  );
  expect(screen.getByRole('heading', { name: 'Resultados (1)' })).toBeTruthy();
  expect(row.textContent).not.toContain('Agua');
  expect(row.querySelector('time')?.dateTime).toBe('2026-12-12T22:37:29.061Z');
  expect(row.textContent).not.toMatch(/ENV-|20:02|Ver más detalles/);
  expect(row.textContent).toMatch(/Ayuda solicitada: 12 dic.*17:37/);
  expect(within(row).getByRole('button', { name: `Copiar código ${alv}` })).toBeTruthy();
  expect(rowLink.contains(within(row).getByRole('button', { name: `Copiar código ${alv}` }))).toBe(
    false,
  );
  expect(row.querySelector('.rt-milestones')).toBeNull();
  expect(screen.queryByText(/Todas \(7\)/)).toBeNull();
  expect((screen.getByRole('radio', { name: 'En curso' }) as HTMLInputElement).checked).toBe(true);
  expect(screen.getByRole('radio', { name: 'Pendientes' })).toBeTruthy();
});

it('switches stage filters via native segmented radios and shows unified filter reset only when filters are active', async () => {
  get(directory);
  const go = vi.fn();
  configureNavigation(go);
  const { rerender } = render(<PublicTracking search="" />);
  await screen.findByText('Llegó · por confirmar');
  expect(screen.queryByRole('link', { name: 'Reiniciar filtros' })).toBeNull();
  fireEvent.click(screen.getByRole('radio', { name: 'Completadas' }));
  expect(go).toHaveBeenCalledWith('/rastrear?stage=delivered', false);

  rerender(<PublicTracking search="?stage=open" />);
  await screen.findByText('Llegó · por confirmar');
  expect(screen.getByRole('link', { name: 'Reiniciar filtros' }).getAttribute('href')).toBe(
    '/rastrear',
  );
});

it('shows search chip and unified Reiniciar filtros when text search and stage are active', async () => {
  get(directory);
  render(<PublicTracking search="?q=Castilla&stage=transit" />);
  await screen.findByText('Llegó · por confirmar');
  expect(screen.getByText('«Castilla»')).toBeTruthy();
  const reset = screen.getByRole('link', { name: 'Reiniciar filtros' });
  expect(reset.getAttribute('href')).toBe('/rastrear');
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

it('renders request Nivel 1 with clean community needs and committed aid summary cards', async () => {
  get(arrival);
  render(<PublicTracking code={alv} search="?q=Castilla&stage=transit&page=2" />);
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Distrito de Castilla' }),
  ).toBeTruthy();
  expect(screen.getByText(/Ayuda solicitada:/).textContent).toMatch(
    /12 dic.*20:02 \(hora de Perú\)/,
  );
  expect(screen.queryByText(/Solicitud de ayuda/)).toBeNull();
  expect(document.querySelector('.rt-status-panel')).toBeNull();
  expect(document.querySelector('.rt-stepper')).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Historial del recorrido' })).toBeNull();
  const needsTab = screen.getByRole('tab', { name: /Necesidades/ });
  const aidsTab = screen.getByRole('tab', { name: /Ayudas/ });
  expect(needsTab.getAttribute('aria-selected')).toBe('true');
  expect(aidsTab.getAttribute('aria-selected')).toBe('false');
  expect(screen.getByRole('progressbar', { name: /Agua/ })).toBeTruthy();
  fireEvent.click(aidsTab);
  expect(aidsTab.getAttribute('aria-selected')).toBe('true');
  expect(document.querySelector('.rt-request-view')?.getAttribute('data-tab')).toBe('aids');
  const aidLink = screen.getByRole('link', { name: /50 Agua/ });
  expect(aidLink.getAttribute('href')).toBe(
    '/rastrear/' + env + '?stage=transit&q=Castilla&page=2',
  );
  expect(aidLink.textContent).toContain(env);
  expect(aidLink.textContent).toContain('Llegó · por confirmar');
  expect(aidLink.textContent).toContain('Ver más');
  expect(aidLink.textContent).not.toMatch(/Organización aliada|Paso \d de 5/);
  expect(screen.getByRole('link', { name: /Volver a resultados/ }).getAttribute('href')).toBe(
    '/rastrear?stage=transit&q=Castilla&page=2',
  );
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith('/api/public/track/' + alv, expect.anything());
});

it('does not turn a partial count into a final receipt or infer a difference', async () => {
  get({
    ...arrival,
    state: 'PARCIAL',
    dispatches: [
      {
        ...shipment,
        receiptState: 'PARCIAL',
        stateLabel: 'Conteo parcial registrado',
        lines: [{ productId: 'agua', name: 'Agua', unit: 'botella', quantity: 50, confirmed: 40 }],
      },
    ],
    items: [{ ...product, confirmed: 40 }],
  });
  render(<PublicTracking code={alv} search="" />);
  expect(await screen.findByText('50 en curso')).toBeTruthy();
  expect(screen.getByLabelText('0 de 50')).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: /Ayudas/ }));
  expect(screen.getByText('Verificando entrega')).toBeTruthy();
  expect(screen.queryByText(/observacion|diferencia/i)).toBeNull();
  expect(screen.queryByText('Recibido completo')).toBeNull();
});

it.each([
  [40, 10],
  [0, 50],
])(
  'shows %i received and only the documented observations of %i',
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
        name: 'Recibido con observaciones',
      }),
    ).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Productos enviados' })).toBeTruthy();
    expect(cargoRows()).toEqual([
      { qty: '50', sub: `${confirmed} recibidos · ${differences} con observaciones` },
    ]);
  },
);

it('keeps a reservation distinct from a shipment and links it as a first-class committed aid', async () => {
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
  expect(await screen.findByText('40 en curso')).toBeTruthy();
  expect(screen.getByText('faltan 10')).toBeTruthy();
  expect(document.querySelector('.rt-stepper')).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: /Ayudas/ }));
  const aidLink = screen.getByRole('link', { name: /40 Agua/ });
  expect(aidLink.getAttribute('href')).toBe('/rastrear/' + alv + '?ayuda=pending-reserve');
  expect(aidLink.textContent).toContain('Reservado');
  expect(aidLink.querySelector('.rt-aid-code')).toBeNull();
  expect(aidLink.textContent).toContain('Ver más');
  expect(screen.queryByText(/observacion|diferencia/i)).toBeNull();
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
  expect(await screen.findByText('Envío cerrado sin entrega')).toBeTruthy();
  expect(screen.getByLabelText('0 de 50')).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: /Ayudas/ }));
  const aidLink = screen.getByRole('link', { name: /50 Agua/ });
  expect(aidLink.textContent).toContain('Devuelto al almacén');
  expect(screen.queryByText(/observacion|diferencia/i)).toBeNull();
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
  await screen.findByText('Productos por recoger');
  expect(screen.getByRole('heading', { level: 2, name: 'Listo para recoger' })).toBeTruthy();
  expect(screen.queryByText('Llegó · por confirmar')).toBeNull();
});

it('does not report zero received for products not yet verified', async () => {
  get({
    ...arrival,
    queriedCode: env,
    focusedDispatchCode: env,
    state: 'PARCIAL',
    dispatches: [{ ...shipment, receiptState: 'PARCIAL' }],
  });
  render(<PublicTracking code={env} search="" />);
  expect(await screen.findByText('Por verificar')).toBeTruthy();
  expect(cargoRows()).toEqual([{ qty: '50', sub: 'Por verificar' }]);
  expect(screen.queryByText(/0 recibidos/)).toBeNull();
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
  await screen.findByRole('heading', { level: 2, name: 'Llegó · por confirmar' });
  expect(screen.getByRole('heading', { level: 1, name: 'Distrito de Castilla' })).toBeTruthy();
  expect(screen.getByText(env)).toBeTruthy();
  expect(screen.getByRole('link', { name: /Volver a la solicitud ALV/ }).getAttribute('href')).toBe(
    '/rastrear/' + alv + '?q=Castilla',
  );
  expect(screen.getByRole('heading', { level: 2, name: 'Productos enviados' })).toBeTruthy();
  expect(cargoRows()).toEqual([{ qty: '50', sub: null }]);
  expect(screen.queryByText('25')).toBeNull();
  expect(screen.queryByText('ENV-X7M2PA')).toBeNull();
  expect(document.querySelector('a[href^="/movimientos"]')).toBeNull();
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
  expect(screen.getByRole('link', { name: 'Reiniciar filtros' }).getAttribute('href')).toBe(
    '/rastrear',
  );
  expect(screen.getByRole('link', { name: 'Ver todas las solicitudes' }).getAttribute('href')).toBe(
    '/rastrear',
  );
});

it('retains previously read information during an outage and refreshes after reconnecting', async () => {
  get(arrival);
  render(<PublicTracking code={alv} search="" />);
  await screen.findByRole('tab', { name: /Necesidades/ });
  fireEvent(window, new Event('offline'));
  expect(screen.getByRole('alert').textContent).toMatch(/Sin conexión/);
  expect(screen.getByText(/Ayuda solicitada:/).textContent).toContain('20:02');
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
  await screen.findByRole('heading', { level: 2, name: 'Verificando entrega' });
  expect(cargoRows()).toEqual([{ qty: '6', sub: '3 verificados · 1 con observaciones' }]);
  expect(document.querySelector('a[href^="/movimientos"]')).toBeNull();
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
  expect(await screen.findByText('Recibido completo')).toBeTruthy();
  expect(screen.getByText('50 en curso')).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: /Ayudas/ }));
  expect(screen.getByRole('link', { name: /50 Agua/ }).textContent).toContain('Recibido');
  expect(screen.getByRole('link', { name: /50 Frazada/ }).textContent).toContain(
    'Llegó · por confirmar',
  );
  expect(screen.queryByRole('heading', { name: 'Historial del recorrido' })).toBeNull();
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
  const back = screen.getByRole('link', { name: 'Todas las solicitudes' });
  back.focus();
  expect(screen.queryByRole('button', { name: 'Actualizar' })).toBeNull();
  await tick(59_999);
  expect(query).toHaveBeenCalledTimes(1);
  await tick(1);
  expect(query).toHaveBeenCalledTimes(2);
  expect(document.activeElement).toBe(back);
  expect(screen.getByText('Verificando entrega')).toBeTruthy();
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
  expect(screen.getByTitle(/Actualizado/).textContent).toContain('20:02');
  expect(cargoRows()[0].qty).toBe('50');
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
  expect(document.querySelectorAll('header a.rt-brand[href="/"]')).toHaveLength(1);
  expect(document.querySelectorAll('header nav a[href="/"]')).toHaveLength(1);
  expect(screen.getByRole('navigation', { name: 'Secciones públicas' })).toBeTruthy();
  fireEvent.submit(screen.getByRole('search'));
  expect(go).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Resultados (1)' }));
});

it('marks Solicitudes active in desktop top nav and mobile thumb bar, returning to search on tap', async () => {
  get(directory);
  window.scrollTo = vi.fn();
  render(<PublicTracking search="" />);
  await screen.findByText('Llegó · por confirmar');

  const topNav = screen.getByRole('navigation', { name: 'Navegación principal' });
  expect(within(topNav).getByRole('link', { name: 'Inicio' }).getAttribute('href')).toBe('/');
  const activeTop = within(topNav).getByRole('link', { name: 'Solicitudes' });
  expect(activeTop.getAttribute('href')).toBe('/rastrear');
  expect(activeTop.getAttribute('aria-current')).toBe('page');
  expect(within(topNav).getByRole('link', { name: 'Movimientos' }).getAttribute('href')).toBe(
    '/movimientos',
  );

  const thumbNav = screen.getByRole('navigation', { name: 'Secciones públicas' });
  expect(within(thumbNav).getByRole('link', { name: 'Inicio' }).getAttribute('href')).toBe('/');
  expect(within(thumbNav).getByRole('link', { name: 'Movimientos' }).getAttribute('href')).toBe(
    '/movimientos',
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
  const sameDepRow = (await screen.findByRole('link', { name: /Comunidad San Pablo/ })).closest(
    'article',
  )!;
  expect(within(sameDepRow).getByRole('heading', { name: 'Comunidad San Pablo' })).toBeTruthy();
  expect(sameDepRow.querySelector('.rt-meta')?.textContent).toBe('Catacaos, Piura · Piura');
  expect(sameDepRow.textContent).not.toMatch(/Agua|Frazada/);

  const multiTierRow = screen.getByRole('link', { name: /Comunidad Andina/ }).closest('article')!;
  expect(within(multiTierRow).getByRole('heading', { name: 'Comunidad Andina' })).toBeTruthy();
  expect(multiTierRow.querySelector('.rt-meta')?.textContent).toBe('Chulucanas, Morropón · Piura');
});

it('orders products with differences first in needs and surfaces problematic aids first below', async () => {
  const items = Array.from({ length: 9 }, (_, i) => ({
    ...product,
    productId: 'p' + i,
    name: 'Producto ' + i,
    confirmed: i < 4 ? 50 : i === 8 ? 46 : 0,
    differences: i === 8 ? 4 : 0,
  }));
  const lines = items.map(({ name, unit, productId, confirmed, differences }) => ({
    name,
    unit,
    productId,
    quantity: 50,
    confirmed,
    differences,
  }));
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
        lines: lines.slice(4, 8).map(({ productId, name, unit, quantity }) => ({
          productId,
          name,
          unit,
          quantity,
        })),
      },
    ],
  });
  render(<PublicTracking code={alv} search="" />);
  await screen.findByLabelText('46 de 50');
  const rowsPage1 = Array.from(document.querySelectorAll('.rt-needs-list > .rt-need-row'));
  expect(rowsPage1).toHaveLength(8);
  expect(rowsPage1[0].textContent).toContain('Producto 8');
  expect(rowsPage1[0].textContent).toContain('faltan 4');
  fireEvent.click(screen.getByRole('button', { name: '2' }));
  expect(document.querySelectorAll('.rt-needs-list > .rt-need-row')).toHaveLength(1);
  expect(document.querySelector('.rt-status-panel')).toBeNull();
  expect(document.querySelector('.rt-stepper')).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: /Ayudas/ }));
  const aidCards = Array.from(document.querySelectorAll('.rt-aid-list .rt-aid-card'));
  expect(aidCards).toHaveLength(2);
  expect(aidCards[0].textContent).toContain(env);
  expect(aidCards[0].textContent).toContain('Recibido con observaciones');
  expect(aidCards[1].textContent).toContain('ENV-X7M2PA');
  expect(aidCards[1].textContent).toContain('En camino');
  expect(fetch).toHaveBeenCalledTimes(1);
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
  ['PRESENTADA', 'open', 'start', 'Solicitud registrada'],
  ['EN_ATENCION', 'open', 'start', 'Ayuda reservada'],
  ['PREPARADA', 'transit', 'moving', 'Listo para recoger'],
  ['EN_TRANSITO', 'transit', 'moving', 'Ayuda en camino'],
  ['LLEGADA_REGISTRADA', 'transit', 'moving', 'Llegó · por confirmar'],
  ['INTERRUMPIDO', 'transit', 'attention', 'Traslado detenido'],
  ['PARCIAL', 'transit', 'attention', 'Verificando entrega'],
  ['PARCIAL', 'delivered', 'attention', 'Entregada parcialmente'],
  ['CON_OBSERVACIONES', 'delivered', 'attention', 'Con observaciones'],
  ['SIN_CONFIRMACION', 'open', 'attention', 'Entrega no completada'],
  ['ENTREGADA', 'delivered', 'attention', 'Entrega registrada'],
  ['ENTREGADA', 'delivered', 'confirmed', 'Entrega completa'],
])(
  'shows consistent status without fake milestone bars for %s (%s)',
  async (state, stageBucket, tone, label) => {
    const item = {
      ...directory.items[0],
      state,
      stageBucket,
      dispatchCodes: [env, 'ENV-8RJPQM'],
      receiptConfirmedAt: tone === 'confirmed' ? '2026-12-13T00:45:00Z' : null,
    };
    get({ ...directory, items: [item] });
    render(<PublicTracking search="" />);
    const row = (await screen.findByRole('link', { name: /Distrito de Castilla/ })).closest(
      'article',
    )!;
    expect(within(row).getByText(label)).toBeTruthy();
    expect(row.querySelector('.rt-milestones')).toBeNull();
    expect(row.querySelector('.rt-state')?.getAttribute('data-tone')).toBe(tone);
    expect(row.textContent).not.toMatch(/%|Cierre|20:02/);
    expect(row.querySelectorAll('time')).toHaveLength(tone === 'confirmed' ? 2 : 1);
    if (tone === 'confirmed') expect(row.textContent).toMatch(/Ayuda entregada: 12 dic.*19:45/);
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
  const row = (await screen.findByRole('link', { name: /Distrito de Paita/ })).closest('article')!;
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
  const row = (await screen.findByRole('link', { name: /Distrito de Castilla/ })).closest(
    'article',
  )!;
  expect(row.querySelectorAll('time')).toHaveLength(1);
  expect(row.querySelector('.rt-state')?.getAttribute('data-tone')).toBe('attention');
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
      name: 'Recibido con observaciones',
    }),
  ).toBeTruthy();
  expect(screen.getByText(/bidón de 20 L/)).toBeTruthy();
  expect(screen.queryByRole('table')).toBeNull();
  expect(cargoRows()).toEqual([{ qty: '50', sub: '40 recibidos · 10 con observaciones' }]);
  expect(screen.getByTitle(/Actualizado/).textContent).toMatch(/12 dic.*20:02/);
  expect(document.body.textContent).not.toMatch(/perdid|extraviad|faltaron|Comunidad Demo/i);
  expect(screen.getByText('Distrito de Castilla')).toBeTruthy();
  expect(document.querySelector('.rt-cargo')?.closest('details')).toBeNull();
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
  await screen.findByText('Producto 0');
  expect(cargoRows()).toHaveLength(8);
  fireEvent.click(screen.getByRole('button', { name: '2' }));
  expect(screen.getByText('Producto 8')).toBeTruthy();
  expect(cargoRows()).toHaveLength(1);
  expect(screen.queryByText(/observacion|diferencia/i)).toBeNull();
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
  expect(await screen.findByLabelText('50 de 80')).toBeTruthy();
  expect(screen.getByText('faltan 30')).toBeTruthy();
  expect(screen.getByText('Sin ayuda aún')).toBeTruthy();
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
    const start = await screen.findByText(/Ayuda solicitada:/);
    expect(start.textContent).toBe('Ayuda solicitada: Sin fecha registrada');
    expect(start.querySelector('time')).toBeNull();
  },
);

it('does not close a product based on an aggregate status when another shipment remains open', async () => {
  get({
    ...arrival,
    state: 'ENTREGADA',
    items: [{ ...product, requested: 100, committed: 100, withdrawn: 100, confirmed: 50 }],
    dispatches: [
      { ...shipment, confirmedAt: at, receiptState: 'CONFORME' },
      { ...shipment, code: 'ENV-X7M2PA', state: 'EN_TRANSITO', arrivedAt: null },
    ],
  });
  render(<PublicTracking code={alv} search="" />);
  expect(await screen.findByLabelText('50 de 100')).toBeTruthy();
  expect(screen.getByText('50 en curso')).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: /Ayudas/ }));
  const aidCards = Array.from(document.querySelectorAll('.rt-aid-list .rt-aid-card'));
  expect(aidCards).toHaveLength(2);
  expect(aidCards[0].textContent).toContain('En camino');
  expect(aidCards[1].textContent).toContain('Recibido');
});

it.each([
  [
    'PRESENTADA',
    'Reservado',
    'Productos de esta ayuda',
    ['current', 'pending', 'pending', 'pending', 'pending'],
  ],
  [
    'PREPARADA',
    'Listo para recoger',
    'Productos listos para recoger',
    ['done', 'current', 'pending', 'pending', 'pending'],
  ],
  [
    'ENTREGADA',
    'Reservado',
    'Productos de esta ayuda',
    ['current', 'pending', 'pending', 'pending', 'pending'],
  ],
] as const)(
  'opens a reservation commitment in Nivel 2 with a 5-step stepper starting at Reservado for %s',
  async (state, expectedStatus, cargoHeading, expectedLevels) => {
    get({ ...arrival, state, dispatches: [], items: [{ ...product, withdrawn: 0 }] });
    render(<PublicTracking code={alv} search="?ayuda=pending-reserve&q=Castilla" />);
    expect(await screen.findByRole('heading', { level: 2, name: expectedStatus })).toBeTruthy();
    expect(screen.getByText('Ayuda comprometida · Piura')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: cargoHeading })).toBeTruthy();
    const stepper = screen.getByRole('list', { name: 'Etapas de la ayuda' });
    const statuses = Array.from(stepper.querySelectorAll('.rt-step'), (el) =>
      el.getAttribute('data-status'),
    );
    expect(statuses).toEqual(expectedLevels);
    expect(
      screen.getByRole('link', { name: /Volver a la solicitud ALV/ }).getAttribute('href'),
    ).toBe('/rastrear/' + alv + '?q=Castilla');
  },
);

it.each([
  ['CONFORME', 50, 0, 'Recibido completo', 'Recibido'],
  ['CON_OBSERVACIONES', 40, 10, 'faltan 10', 'Recibido con observaciones'],
  ['CON_OBSERVACIONES', 0, 50, 'faltan 50', 'Recibido con observaciones'],
] as const)(
  'only reports complete delivery for conforming receipt: %s %i',
  async (receiptState, confirmed, differences, summaryToken, aidPill) => {
    get({
      ...arrival,
      state: 'ENTREGADA',
      dispatches: [{ ...shipment, receiptState, confirmedAt: at }],
      items: [{ ...product, confirmed, differences }],
    });
    render(<PublicTracking code={alv} search="" />);
    expect((await screen.findAllByText(summaryToken)).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('tab', { name: /Ayudas/ }));
    expect(screen.getAllByText(aidPill).length).toBeGreaterThan(0);
  },
);

it.each([
  ['DEVUELTO', 'Devuelto al almacén'],
  ['RETIRO_IMPOSIBLE', 'No se pudo retirar'],
  ['CANCELADO', 'Traslado cancelado'],
  ['CONCILIADO', 'Cerrado sin entrega'],
])('explains %s at step 3 alert in Nivel 2 shipment detail', async (state, reason) => {
  get({
    ...arrival,
    queriedCode: env,
    focusedDispatchCode: env,
    dispatches: [{ ...shipment, state, arrivedAt: null }],
  });
  render(<PublicTracking code={env} search="" />);
  const stepper = await screen.findByRole('list', { name: 'Etapas del envío' });
  const statuses = Array.from(stepper.querySelectorAll('.rt-step'), (el) =>
    el.getAttribute('data-status'),
  );
  expect(statuses).toEqual(['done', 'done', 'alert', 'pending', 'pending']);
  expect(stepper.querySelector('[data-status="alert"] strong')?.textContent).toBe(reason);
});

it('shows separate aid summary cards for arrival and in-transit loads within the same request', async () => {
  get({
    ...arrival,
    items: [{ ...product, requested: 100, committed: 100, withdrawn: 100 }],
    dispatches: [
      shipment,
      { ...shipment, code: 'ENV-X7M2PA', state: 'EN_TRANSITO', arrivedAt: null },
    ],
  });
  render(<PublicTracking code={alv} search="" />);
  expect(await screen.findByText('100 en curso')).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: /Ayudas/ }));
  const links = Array.from(
    document.querySelectorAll<HTMLAnchorElement>('.rt-aid-list .rt-aid-card'),
  );
  expect(links).toHaveLength(2);
  expect(links.map((a) => a.getAttribute('href'))).toEqual([
    '/rastrear/' + env,
    '/rastrear/ENV-X7M2PA',
  ]);
  expect(links[0].textContent).toContain('Llegó · por confirmar');
  expect(links[1].textContent).toContain('En camino');
});

it.each([
  ['INTERRUMPIDO', null, 'RUTA_BLOQUEADA', 'Acceso bloqueado', 'Acceso bloqueado', 2],
  ['LLEGADA_REGISTRADA', 'PARCIAL', null, 'Verificando entrega', 'En verificación', 4],
] as const)(
  'surfaces %s as alert step in Nivel 2 shipment detail',
  async (state, receiptState, incidentKind, expectedHeading, expectedStepLabel, alertIndex) => {
    get({
      ...arrival,
      queriedCode: 'ENV-X7M2PA',
      focusedDispatchCode: 'ENV-X7M2PA',
      items: [{ ...product, requested: 100, committed: 100, withdrawn: 100, confirmed: 50 }],
      dispatches: [
        { ...shipment, confirmedAt: at, receiptState: 'CONFORME' },
        { ...shipment, code: 'ENV-X7M2PA', state, receiptState, incidentKind },
      ],
    });
    render(<PublicTracking code="ENV-X7M2PA" search="" />);
    expect(await screen.findByRole('heading', { level: 2, name: expectedHeading })).toBeTruthy();
    const stepper = screen.getByRole('list', { name: 'Etapas del envío' });
    const steps = Array.from(stepper.querySelectorAll('.rt-step'));
    expect(steps[alertIndex].getAttribute('data-status')).toBe('alert');
    expect(steps[alertIndex].querySelector('strong')?.textContent).toBe(expectedStepLabel);
  },
);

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
  await screen.findByRole('heading', { level: 2, name: 'Productos enviados' });
  expect(screen.getByTitle(/Actualizado/).querySelector('time')?.dateTime).toBe(at);
  expect(screen.queryByText('ENV-X7M2PA')).toBeNull();
});

it('renders Nivel 1 two-section layout with needs progress and all committed aids including active reservations', async () => {
  get({
    ...arrival,
    communityName: 'Comunidad San José',
    communeName: 'CHULUCANAS',
    provinceName: 'MORROPÓN',
    departmentName: 'PIURA',
    state: 'CON_OBSERVACIONES',
    commitments: [
      {
        id: 'res-1',
        state: 'RESERVADA',
        committedAt: at,
        preparedAt: null,
        lines: [{ productId: 'agua', name: 'Agua', unit: 'botella', quantity: 10 }],
      },
    ],
    dispatches: [
      {
        ...shipment,
        confirmedAt: at,
        receiptState: 'CON_OBSERVACIONES',
        lines: [
          {
            productId: 'agua',
            name: 'Agua',
            unit: 'botella',
            quantity: 35,
            confirmed: 30,
            differences: 5,
          },
          {
            productId: 'frazada',
            name: 'Frazada',
            unit: 'unidad',
            quantity: 30,
            confirmed: 30,
            differences: 0,
          },
        ],
      },
      {
        ...shipment,
        code: 'ENV-X7M2PA',
        state: 'EN_TRANSITO',
        arrivedAt: null,
        lines: [{ productId: 'agua', name: 'Agua', unit: 'botella', quantity: 25 }],
      },
    ],
    items: [
      {
        productId: 'agua',
        name: 'Agua',
        unit: 'botella',
        requested: 100,
        committed: 70,
        withdrawn: 60,
        confirmed: 30,
        differences: 5,
      },
      {
        productId: 'kit',
        name: 'Kit alimentario',
        unit: 'kit',
        requested: 40,
        committed: 0,
        withdrawn: 0,
        confirmed: 0,
        differences: 0,
      },
      {
        productId: 'frazada',
        name: 'Frazada',
        unit: 'unidad',
        requested: 30,
        committed: 30,
        withdrawn: 30,
        confirmed: 30,
        differences: 0,
      },
    ],
  });
  render(<PublicTracking code={alv} search="" />);
  expect(await screen.findByRole('heading', { level: 1, name: 'Comunidad San José' })).toBeTruthy();
  expect(document.querySelector('.rt-stepper')).toBeNull();

  // Needs list: 3 clean tabular rows showing only real received / in-course / missing coverage
  const needRows = Array.from(document.querySelectorAll('.rt-needs-list > .rt-need-row'));
  expect(needRows).toHaveLength(3);
  expect(needRows[0].textContent).toContain('Agua');
  expect(needRows[0].textContent).toContain('30 / 100');
  expect(needRows[0].textContent).toContain('35 en curso');
  expect(needRows[0].textContent).toContain('faltan 35');
  expect(needRows[0].textContent).not.toContain('observaciones');
  expect(needRows[1].textContent).toContain('Kit alimentario');
  expect(needRows[1].textContent).toContain('Sin ayuda aún');
  expect(needRows[2].textContent).toContain('Frazada');
  expect(needRows[2].textContent).toContain('Recibido completo');

  // Switch to Ayudas tab: 2 dispatches + 1 active reservation, compact without filler
  fireEvent.click(screen.getByRole('tab', { name: /Ayudas/ }));
  const aidLinks = Array.from(
    document.querySelectorAll<HTMLAnchorElement>('.rt-aid-list .rt-aid-card'),
  );
  expect(aidLinks).toHaveLength(3);
  expect(aidLinks[0].getAttribute('href')).toBe('/rastrear/' + env);
  expect(aidLinks[0].textContent).toContain('35 Agua · 30 Frazada');
  expect(aidLinks[0].textContent).toContain('Recibido con observaciones');
  expect(aidLinks[0].textContent).toContain('Ver más');
  expect(aidLinks[1].getAttribute('href')).toBe('/rastrear/ENV-X7M2PA');
  expect(aidLinks[1].textContent).toContain('25 Agua');
  expect(aidLinks[1].textContent).toContain('En camino');
  expect(aidLinks[2].getAttribute('href')).toBe('/rastrear/' + alv + '?ayuda=res-1');
  expect(aidLinks[2].textContent).toContain('10 Agua');
  expect(aidLinks[2].textContent).toContain('Reservado');
  expect(aidLinks[2].querySelector('.rt-aid-code')).toBeNull();
  expect(aidLinks[2].textContent).toContain('Ver más');
});

it('shows a clear empty state in Ayudas when no organization has reserved yet', async () => {
  get({
    ...arrival,
    state: 'PRESENTADA',
    dispatches: [],
    commitments: [],
    items: [{ ...product, committed: 0, withdrawn: 0 }],
  });
  render(<PublicTracking code={alv} search="" />);
  fireEvent.click(await screen.findByRole('tab', { name: /Ayudas/ }));
  expect(screen.getByText('Sin ayudas comprometidas aún.')).toBeTruthy();
  expect(document.querySelector('.rt-aid-list')).toBeNull();
});

it('paginates Necesidades and Ayudas at most 8 items per page', async () => {
  const manyItems = Array.from({ length: 10 }, (_, i) => ({
    ...product,
    productId: `p-${i}`,
    name: `Producto ${i + 1}`,
  }));
  const codes = [
    'ENV-AA2232',
    'ENV-AA2233',
    'ENV-AA2234',
    'ENV-AA2235',
    'ENV-AA2236',
    'ENV-AA2237',
    'ENV-AA2238',
    'ENV-AA2239',
    'ENV-AA2242',
    'ENV-AA2243',
  ];
  const manyDispatches = codes.map((dispatchCode) => ({
    ...shipment,
    code: dispatchCode,
    lines: [{ productId: 'p-0', name: 'Producto 1', unit: 'botella', quantity: 5 }],
  }));
  get({ ...arrival, items: manyItems, dispatches: manyDispatches });
  render(<PublicTracking code={alv} search="" />);
  await screen.findByRole('tab', { name: /Necesidades/ });
  expect(document.querySelectorAll('.rt-needs-list > .rt-need-row')).toHaveLength(8);
  fireEvent.click(screen.getByRole('button', { name: '2' }));
  expect(document.querySelectorAll('.rt-needs-list > .rt-need-row')).toHaveLength(2);

  fireEvent.click(screen.getByRole('tab', { name: /Ayudas/ }));
  expect(document.querySelectorAll('.rt-aid-list .rt-aid-card')).toHaveLength(8);
  fireEvent.click(screen.getByRole('button', { name: '2' }));
  expect(document.querySelectorAll('.rt-aid-list .rt-aid-card')).toHaveLength(2);
});

it('renders the 5-step circular stepper starting at Reservado for individual ENV shipments', async () => {
  get({
    ...arrival,
    queriedCode: env,
    focusedDispatchCode: env,
    communityName: 'Comunidad de revisión',
    provinceName: 'PIURA',
    departmentName: 'PIURA',
  });
  render(<PublicTracking code={env} search="" />);
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Comunidad de revisión' }),
  ).toBeTruthy();
  expect(screen.getByText('Envío de ayuda · Castilla, Piura · Piura')).toBeTruthy();
  const stepper = screen.getByRole('list', { name: 'Etapas del envío' });
  const labels = Array.from(stepper.querySelectorAll('.rt-step strong'), (el) => el.textContent);
  expect(labels).toEqual(['Reservado', 'Preparado', 'En camino', 'En destino', 'Confirmado']);
  expect(screen.queryByRole('heading', { name: 'Historial del recorrido' })).toBeNull();
});

it('shows per-line receipt status on partial ENV cargo without leaking other shipments', async () => {
  get({
    ...arrival,
    queriedCode: env,
    focusedDispatchCode: env,
    state: 'CON_OBSERVACIONES',
    dispatches: [
      {
        ...shipment,
        confirmedAt: at,
        receiptState: 'CON_OBSERVACIONES',
        lines: [
          {
            productId: 'agua',
            name: 'Agua',
            unit: 'botella',
            quantity: 35,
            confirmed: 30,
            differences: 5,
          },
          {
            productId: 'frazada',
            name: 'Frazada',
            unit: 'unidad',
            quantity: 30,
            confirmed: 30,
            differences: 0,
          },
        ],
      },
      {
        ...shipment,
        code: 'ENV-X7M2PA',
        state: 'EN_TRANSITO',
        arrivedAt: null,
        lines: [{ productId: 'agua', name: 'Agua', unit: 'botella', quantity: 25 }],
      },
    ],
    items: [
      { ...product, requested: 100, committed: 60, withdrawn: 60, confirmed: 30, differences: 5 },
      {
        productId: 'frazada',
        name: 'Frazada',
        unit: 'unidad',
        requested: 30,
        committed: 30,
        withdrawn: 30,
        confirmed: 30,
        differences: 0,
      },
    ],
  });
  render(<PublicTracking code={env} search="" />);
  expect(await screen.findByText('30 recibidos · 5 con observaciones')).toBeTruthy();
  expect(screen.getByText('30 recibidos')).toBeTruthy();
  expect(screen.queryByText('ENV-X7M2PA')).toBeNull();
  expect(screen.queryByText('100')).toBeNull();
});

it('computes exact 5-step product tracks and aid summaries including incidents and reservations', () => {
  const sample: Tracking = {
    ...arrival,
    state: 'PARCIAL',
    items: [
      {
        productId: 'agua',
        name: 'Agua',
        unit: 'botella',
        requested: 10,
        committed: 8,
        withdrawn: 6,
        confirmed: 0,
        differences: 0,
      },
    ],
    commitments: [
      {
        id: 'res-a',
        state: 'RESERVADA',
        committedAt: at,
        preparedAt: null,
        lines: [{ productId: 'agua', name: 'Agua', unit: 'botella', quantity: 2 }],
      },
    ],
    dispatches: [
      {
        ...shipment,
        state: 'INTERRUMPIDO',
        arrivedAt: null,
        incidentKind: 'RUTA_BLOQUEADA',
        lines: [{ productId: 'agua', name: 'Agua', unit: 'botella', quantity: 6 }],
      },
    ],
  };

  const productTracks = buildProductTracks(sample);
  expect(productTracks).toHaveLength(1);
  expect(productTracks[0].receivedCount).toBe(0);
  expect(productTracks[0].waiting).toBe(2);
  expect(productTracks[0].summaryParts.map((p) => p.text)).toEqual(['8 en curso', 'faltan 2']);

  const aids = buildAidSummaries(sample);
  expect(aids.map((a) => [a.kind, a.statusText, a.stepHint])).toEqual([
    ['dispatch', 'Acceso bloqueado', 'Paso 3 de 5'],
    ['commitment', 'Reservado', 'Paso 1 de 5'],
  ]);
  expect(aids[0].levels.map((l) => l.status)).toEqual([
    'done',
    'done',
    'alert',
    'pending',
    'pending',
  ]);
  expect(aids[1].levels.map((l) => l.status)).toEqual([
    'current',
    'pending',
    'pending',
    'pending',
    'pending',
  ]);
});

it('keeps finalized receipts, partial verification, and in-transit units distinct on the same product', () => {
  const sample: Tracking = {
    ...arrival,
    state: 'PARCIAL',
    items: [
      {
        productId: 'agua',
        name: 'Agua',
        unit: 'botella',
        requested: 100,
        committed: 80,
        withdrawn: 80,
        confirmed: 42,
        differences: 3,
      },
    ],
    dispatches: [
      {
        ...shipment,
        code: 'ENV-AA2233',
        confirmedAt: at,
        receiptState: 'CON_OBSERVACIONES',
        lines: [
          {
            productId: 'agua',
            name: 'Agua',
            unit: 'botella',
            quantity: 33,
            confirmed: 30,
            differences: 3,
          },
        ],
      },
      {
        ...shipment,
        code: 'ENV-BB2233',
        confirmedAt: null,
        receiptState: 'PARCIAL',
        lines: [
          {
            productId: 'agua',
            name: 'Agua',
            unit: 'botella',
            quantity: 20,
            confirmed: 12,
            differences: 0,
          },
        ],
      },
      {
        ...shipment,
        code: 'ENV-CC2233',
        state: 'EN_TRANSITO',
        arrivedAt: null,
        confirmedAt: null,
        receiptState: null,
        lines: [{ productId: 'agua', name: 'Agua', unit: 'botella', quantity: 27 }],
      },
    ],
  };

  const tracks = buildProductTracks(sample);
  expect(tracks[0].receivedCount).toBe(30);
  expect(tracks[0].ratioTone).toBe('confirmed');
  expect(tracks[0].summaryParts.map((p) => p.text)).toEqual(['47 en curso', 'faltan 23']);
  expect(tracks[0].progressSegments).toEqual([
    { tone: 'confirmed', units: 30, percent: 30 },
    { tone: 'active', units: 47, percent: 47 },
  ]);
  expect(tracks[0].progressPercent).toBe(30);
  expect(tracks[0].progressTone).toBe('confirmed');
});

it('renders 2-color coverage bars in Necesidades and shows the privacy note in Ayudas when observations exist', async () => {
  get({
    ...arrival,
    state: 'CON_OBSERVACIONES',
    items: [
      { ...product, requested: 100, committed: 85, withdrawn: 85, confirmed: 30, differences: 5 },
    ],
    dispatches: [
      {
        ...shipment,
        confirmedAt: at,
        receiptState: 'CON_OBSERVACIONES',
        lines: [
          {
            productId: 'agua',
            name: 'Agua',
            unit: 'botella',
            quantity: 35,
            confirmed: 30,
            differences: 5,
          },
        ],
      },
      {
        ...shipment,
        code: 'ENV-X7M2PA',
        state: 'EN_TRANSITO',
        arrivedAt: null,
        lines: [{ productId: 'agua', name: 'Agua', unit: 'botella', quantity: 50 }],
      },
    ],
  });
  render(<PublicTracking code={alv} search="" />);
  await screen.findByLabelText('30 de 100');
  const fills = Array.from(document.querySelectorAll('.rt-progress-fill'), (el) =>
    el.getAttribute('data-tone'),
  );
  expect(fills).toEqual(['confirmed', 'active']);
  expect(screen.getByText('50 en curso')).toBeTruthy();
  expect(screen.getByText('faltan 20')).toBeTruthy();
  const needsPanel = document.getElementById('rt-panel-needs')!;
  const aidsPanel = document.getElementById('rt-panel-aids')!;
  expect(within(needsPanel).queryByText(/Por privacidad/)).toBeNull();
  expect(aidsPanel.hasAttribute('hidden')).toBe(true);
  fireEvent.click(screen.getByRole('tab', { name: /Ayudas/ }));
  expect(aidsPanel.hasAttribute('hidden')).toBe(false);
  expect(
    within(aidsPanel).getByText(
      /Por privacidad, el detalle de observaciones y los datos de organizaciones/,
    ),
  ).toBeTruthy();
});

it('renders summed coverage bars and honest summaries in the /rastrear directory', async () => {
  get({
    ...directory,
    pagination: { ...directory.pagination, total: 3, to: 3 },
    items: [
      {
        ...directory.items[0],
        code: 'ALV-427D7F351E1B4A62B4069DA7C52643BB',
        communityName: 'Comunidad San José',
        unitsRequested: 170,
        unitsConfirmed: 60,
        unitsInAttention: 50,
        unitsDifferences: 5,
        unitsWaiting: 55,
        hasObservations: true,
      },
      {
        ...directory.items[0],
        code: 'ALV-2647718F499C4793A063F464D97477B3',
        communityName: 'Comunidad San Lucas',
        state: 'ENTREGADA',
        stageBucket: 'delivered',
        unitsRequested: 95,
        unitsConfirmed: 95,
        unitsWaiting: 0,
      },
      {
        ...directory.items[0],
        code: 'ALV-463A13645EAC47E58D76F181AA8DA8DC',
        communityName: 'Comunidad Pacaipampa',
        state: 'PRESENTADA',
        stageBucket: 'open',
        unitsRequested: 120,
        unitsConfirmed: 0,
        unitsWaiting: 120,
      },
    ],
  });
  render(<PublicTracking search="" />);
  expect(await screen.findByLabelText('60 de 170')).toBeTruthy();
  expect(screen.getByText('50 en curso')).toBeTruthy();
  expect(screen.getByText('faltan 60')).toBeTruthy();
  expect(screen.getByText('Ayuda completada')).toBeTruthy();
  expect(screen.getByText('Sin ayuda aún')).toBeTruthy();
  expect(screen.queryByText(/observacion/i)).toBeNull();
});

it('supports sorting, floating date popover, and mobile filter sheet while preserving URL context', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-15T15:00:00Z'));
  get(directory);
  const go = vi.fn();
  configureNavigation(go);

  const { unmount } = render(
    <PublicTracking search="?stage=transit&sort=oldest&from=2026-12-01&to=2026-12-10" />,
  );
  await tick(0);

  expect(fetch).toHaveBeenCalledWith(
    '/api/public/cases?stage=transit&sort=oldest&from=2026-12-01&to=2026-12-10',
    expect.anything(),
  );

  const row = screen.getByRole('link', { name: /Distrito de Castilla/ });
  expect(row.getAttribute('href')).toBe(
    '/rastrear/' + alv + '?stage=transit&sort=oldest&from=2026-12-01&to=2026-12-10',
  );

  expect(screen.getByRole('link', { name: 'Reiniciar filtros' }).getAttribute('href')).toBe(
    '/rastrear',
  );

  const sortSelect = screen.getByLabelText('Ordenar solicitudes por fecha') as HTMLSelectElement;
  expect(sortSelect.value).toBe('oldest');
  fireEvent.change(sortSelect, { target: { value: 'updated' } });
  expect(go).toHaveBeenLastCalledWith(
    '/rastrear?stage=transit&sort=updated&from=2026-12-01&to=2026-12-10',
    false,
  );

  // Desktop floating Fecha popover opens without inline range shifting layout.
  const dateBtn = screen.getByRole('button', { name: 'Filtrar solicitudes por fecha' });
  expect(dateBtn.getAttribute('aria-expanded')).toBe('false');
  expect(dateBtn.textContent).toMatch(/1 dic.*10 dic/);
  expect(screen.queryByLabelText('Desde')).toBeNull();

  fireEvent.click(dateBtn);
  expect(dateBtn.getAttribute('aria-expanded')).toBe('true');
  const popover = screen.getByRole('group', { name: 'Opciones de fecha' });
  expect((within(popover).getByLabelText('Desde') as HTMLInputElement).value).toBe('2026-12-01');
  expect((within(popover).getByLabelText('Hasta') as HTMLInputElement).value).toBe('2026-12-10');

  fireEvent.change(within(popover).getByLabelText('Desde'), { target: { value: '2026-12-05' } });
  expect(go).toHaveBeenLastCalledWith(
    '/rastrear?stage=transit&sort=oldest&from=2026-12-05&to=2026-12-10',
    false,
  );

  fireEvent.click(within(popover).getByRole('button', { name: 'Cualquier fecha' }));
  expect(go).toHaveBeenLastCalledWith('/rastrear?stage=transit&sort=oldest', false);
  expect(dateBtn.getAttribute('aria-expanded')).toBe('false');

  fireEvent.click(dateBtn);
  fireEvent.click(screen.getByRole('button', { name: 'Últimos 7 días' }));
  expect(go).toHaveBeenLastCalledWith(
    `/rastrear?stage=transit&sort=oldest&from=${presetFromDate('7d')}`,
    false,
  );

  // Mobile floating bottom sheet opens via Orden y fecha and closes with Escape or Listo.
  const toggle = screen.getByRole('button', { name: /Orden y fecha/ });
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(toggle.textContent).toContain('2');
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  const dialog = screen.getByRole('dialog', { name: 'Ordenar y filtrar por fecha' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Última actividad' }));
  expect(go).toHaveBeenLastCalledWith(
    '/rastrear?stage=transit&sort=updated&from=2026-12-01&to=2026-12-10',
    false,
  );
  fireEvent.click(within(dialog).getByRole('button', { name: 'Listo' }));
  expect(screen.queryByRole('dialog')).toBeNull();

  expect(presetFromDate('7d')).toBe('2026-12-09');
  expect(detectDatePreset('2026-12-09', '')).toBe('7d');
  expect(detectDatePreset('2026-12-01', '2026-12-10')).toBe('custom');
  expect(detectDatePreset('', '')).toBe('all');
  expect(formatDateRangeChip('2026-12-09', '')).toBe('Últimos 7 días');
  expect(formatDateRangeChip('2026-12-01', '2026-12-10')).toMatch(/1 dic.*10 dic/);
  expect(formatDateRangeChip('', '')).toBeNull();

  unmount();

  render(<PublicTracking search="" />);
  await tick(0);
  expect(screen.queryByRole('link', { name: 'Reiniciar filtros' })).toBeNull();
  expect(screen.queryByLabelText('Desde')).toBeNull();

  // Invalid date parameters are safely dropped from parsed filters.
  const sanitized = directoryFilters('?sort=bogus&from=2026-02-31&to=not-a-date');
  expect(sanitized.sort).toBe('recent');
  expect(sanitized.from).toBe('');
  expect(sanitized.to).toBe('');
  expect(suffix(sanitized)).toBe('');
});

it('keeps directory mounted and shows previous items without white flash while switching filters', async () => {
  let resolveSecond!: (response: Response) => void;
  const second = new Promise<Response>((resolve) => {
    resolveSecond = resolve;
  });
  const fetchSpy = vi
    .fn()
    .mockResolvedValueOnce(Response.json(directory))
    .mockReturnValueOnce(second);
  vi.stubGlobal('fetch', fetchSpy);

  const { rerender } = render(<PublicTracking search="" />);
  const initialHeading = await screen.findByRole('heading', { name: 'Solicitudes (1)' });
  const initialSearch = screen.getByRole('searchbox') as HTMLInputElement;

  rerender(<PublicTracking search="?stage=open" />);

  // Directory stays mounted (same DOM nodes) and previous row stays visible while pending.
  expect(screen.getByRole('searchbox')).toBe(initialSearch);
  expect(screen.getByRole('heading', { name: 'Solicitudes (1)' })).toBe(initialHeading);
  expect(screen.getByRole('link', { name: /Distrito de Castilla/ })).toBeTruthy();
  expect(document.querySelector('.rt-cases-table')?.getAttribute('aria-busy')).toBe('true');

  await act(async () => {
    resolveSecond(
      Response.json({
        ...directory,
        items: [{ ...directory.items[0], code: 'ALV-888888', communityName: 'Comunidad Nueva' }],
      }),
    );
    await second;
  });

  expect(await screen.findByRole('link', { name: /Comunidad Nueva/ })).toBeTruthy();
  expect(document.querySelector('.rt-cases-table')?.getAttribute('aria-busy')).toBeNull();
});

it('cycles the request tabs by keyboard while preserving their selection and focus', async () => {
  get(arrival);
  render(<PublicTracking code={alv} search="" />);
  const needs = await screen.findByRole('tab', { name: /Necesidades/ });
  const aids = screen.getByRole('tab', { name: /Ayudas/ });
  const history = screen.getByRole('tab', { name: /Historial/ });

  needs.focus();
  fireEvent.keyDown(needs, { key: 'ArrowRight' });
  expect(document.activeElement).toBe(aids);
  expect(aids.getAttribute('aria-selected')).toBe('true');

  fireEvent.keyDown(aids, { key: 'ArrowRight' });
  expect(document.activeElement).toBe(history);
  expect(history.getAttribute('aria-selected')).toBe('true');

  fireEvent.keyDown(history, { key: 'ArrowLeft' });
  expect(document.activeElement).toBe(aids);
  expect(aids.getAttribute('aria-selected')).toBe('true');

  fireEvent.keyDown(aids, { key: 'Home' });
  expect(document.activeElement).toBe(needs);
  expect(needs.getAttribute('aria-selected')).toBe('true');

  fireEvent.keyDown(needs, { key: 'End' });
  expect(document.activeElement).toBe(history);
  expect(history.getAttribute('aria-selected')).toBe('true');
});

it('keeps the mobile date filters in their dialog and returns keyboard focus on close', async () => {
  get(directory);
  render(<PublicTracking search="" />);
  const trigger = await screen.findByRole('button', { name: 'Orden y fecha' });
  fireEvent.click(trigger);
  const dialog = screen.getByRole('dialog', { name: 'Ordenar y filtrar por fecha' });
  const first = within(dialog).getByRole('button', { name: 'Cerrar' });
  const last = within(dialog).getByRole('button', { name: 'Listo' });

  expect(document.activeElement).toBe(first);
  fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
  expect(document.activeElement).toBe(last);
  fireEvent.keyDown(last, { key: 'Tab' });
  expect(document.activeElement).toBe(first);
  fireEvent.keyDown(first, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(trigger);
});

it('restores focus after resetting the mobile filters without changing the destination', async () => {
  get(directory);
  const go = vi.fn();
  configureNavigation(go);
  render(<PublicTracking search="?q=agua" />);
  const trigger = await screen.findByRole('button', { name: 'Orden y fecha' });
  fireEvent.click(trigger);
  const dialog = screen.getByRole('dialog', { name: 'Ordenar y filtrar por fecha' });
  const clear = within(dialog).getByRole('button', { name: 'Limpiar todo' });
  clear.focus();
  fireEvent.click(clear);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(trigger);
  expect(go).toHaveBeenCalledWith('/rastrear', false);
});

it('clears previous items when a filter change fails offline', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json(directory))
      .mockRejectedValueOnce(new TypeError('offline')),
  );
  const { rerender } = render(<PublicTracking search="" />);
  expect(await screen.findByRole('link', { name: /Distrito de Castilla/ })).toBeTruthy();

  const onLineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  rerender(<PublicTracking search="?q=sin-red" />);

  expect(await screen.findByText('Búsqueda pendiente de conexión.')).toBeTruthy();
  expect(screen.queryByRole('link', { name: /Distrito de Castilla/ })).toBeNull();
  onLineSpy.mockRestore();
});

it('opens a legacy shipment and shares its canonical code', async () => {
  const canonical = 'ENV-00000001';
  get({
    ...arrival,
    queriedCode: env,
    focusedDispatchCode: canonical,
    dispatches: [{ ...shipment, code: canonical }],
  });
  render(<PublicTracking code={env} search="" />);
  expect(await screen.findByText(canonical)).toBeTruthy();
  expect(screen.getByText('Productos enviados')).toBeTruthy();
});

it('copies the public tracking code from the directory column without navigating', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  });
  const go = vi.fn();
  configureNavigation(go);
  get({
    ...directory,
    items: [
      {
        ...directory.items[0],
        unitsRequested: 50,
        unitsConfirmed: 20,
        unitsWaiting: 30,
      },
    ],
  });
  render(<PublicTracking search="" />);

  const link = await screen.findByRole('link', { name: /Distrito de Castilla/ });
  const cols = Array.from(document.querySelectorAll('.rt-cases-head span')).map((el) =>
    el.textContent?.trim(),
  );
  expect(cols).toEqual(['Comunidad', 'Recibido', 'Estado', 'Código', '']);

  const copyBtn = screen.getByRole('button', { name: `Copiar código ${alv}` });
  expect(link.contains(copyBtn)).toBe(false);

  await act(async () => {
    fireEvent.click(copyBtn);
  });

  expect(writeText).toHaveBeenCalledWith(alv);
  expect(copyBtn.textContent).toContain('Copiado');
  expect(go).not.toHaveBeenCalled();
});

it('loads chronological case history on demand, groups multi-product steps, and toggles sort order', async () => {
  const sampleHistory = {
    requestCode: alv,
    dispatchCode: null,
    items: [
      {
        id: '10:agua',
        at: '2026-12-13T01:02:35.284Z',
        category: 'solicitudes',
        categoryLabel: 'Solicitud',
        type: 'SOLICITUD_PRESENTADA',
        actionLabel: 'Pedido registrado',
        code: alv,
        productName: 'Agua potable',
        productUnit: 'bidón de 20 L',
        quantity: 50,
        expectedQuantity: null,
        observations: 0,
        releasedQuantity: 0,
        summary: '50 Agua potable',
        units: 50,
        hasDifference: false,
      },
      {
        id: '10:frazada',
        at: '2026-12-13T01:02:35.284Z',
        category: 'solicitudes',
        categoryLabel: 'Solicitud',
        type: 'SOLICITUD_PRESENTADA',
        actionLabel: 'Pedido registrado',
        code: alv,
        productName: 'Frazada',
        productUnit: 'unidad',
        quantity: 20,
        expectedQuantity: null,
        observations: 0,
        releasedQuantity: 0,
        summary: '20 Frazada',
        units: 20,
        hasDifference: false,
      },
      {
        id: '15:agua',
        at: '2026-12-14T15:30:00.000Z',
        category: 'entregas',
        categoryLabel: 'Entrega',
        type: 'RECEPCION_CON_OBSERVACIONES',
        actionLabel: 'Con observaciones',
        code: env,
        productName: 'Agua potable',
        productUnit: 'bidón de 20 L',
        quantity: 40,
        expectedQuantity: 50,
        observations: 10,
        releasedQuantity: 0,
        summary: '40 Agua potable recibidos · 10 con observaciones',
        units: 40,
        hasDifference: true,
      },
    ],
    pagination: { page: 1, pageSize: 20, total: 3, totalPages: 1, from: 1, to: 3 },
  };
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/movements')) return Response.json(sampleHistory);
    return Response.json(arrival);
  });
  vi.stubGlobal('fetch', fetchMock);

  render(<PublicTracking code={alv} search="" />);
  await screen.findByRole('tab', { name: /Necesidades/ });
  expect(fetchMock).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole('tab', { name: /Historial/ }));
  expect(await screen.findByText('Pedido registrado')).toBeTruthy();
  expect(fetchMock).toHaveBeenCalledWith(
    `/api/public/track/${alv}/movements?sort=oldest&page=1&pageSize=20`,
    expect.anything(),
  );
  // Both request lines share seq 10 so they render under a single chronological step.
  expect(screen.getAllByText('Pedido registrado')).toHaveLength(1);
  expect(screen.getByText(/40 recibidos/)).toBeTruthy();
  expect(screen.getByText(/10 con observaciones/)).toBeTruthy();
  expect(screen.getByRole('link', { name: env }).getAttribute('href')).toBe(`/rastrear/${env}`);

  fireEvent.click(screen.getByRole('button', { name: 'Más recientes' }));
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/public/track/${alv}/movements?sort=recent&page=1&pageSize=20`,
      expect.anything(),
    ),
  );
});

it('loads shipment-scoped history only after expanding the disclosure on /rastrear/ENV', async () => {
  const dispatchHistory = {
    requestCode: alv,
    dispatchCode: env,
    items: [
      {
        id: '20:agua',
        at: '2026-12-13T01:02:35.284Z',
        category: 'traslados',
        categoryLabel: 'Traslado',
        type: 'RETIRO_COMPLETO_CONFIRMADO',
        actionLabel: 'Ayuda en camino',
        code: env,
        productName: 'Agua potable',
        productUnit: 'bidón de 20 L',
        quantity: 50,
        expectedQuantity: null,
        observations: 0,
        releasedQuantity: 0,
        summary: '50 Agua potable',
        units: 50,
        hasDifference: false,
      },
    ],
    pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1, from: 1, to: 1 },
  };
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/movements')) return Response.json(dispatchHistory);
    return Response.json({ ...arrival, queriedCode: env, focusedDispatchCode: env });
  });
  vi.stubGlobal('fetch', fetchMock);

  render(<PublicTracking code={env} search="" />);
  const summary = await screen.findByText('Bitácora de este envío');
  expect(fetchMock).toHaveBeenCalledTimes(1);

  const details = summary.closest('details')!;
  details.open = true;
  fireEvent(details, new Event('toggle'));

  expect(await screen.findByText('Ayuda en camino')).toBeTruthy();
  expect(fetchMock).toHaveBeenCalledWith(
    `/api/public/track/${alv}/movements?sort=oldest&page=1&pageSize=20&dispatch=${env}`,
    expect.anything(),
  );
});

it('exports PDF and Excel with QR from /rastrear/ALV and /rastrear/ENV and hides export on reservation detail', async () => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/export?format=pdf')) {
      return new Response('%PDF-1.4 mock', {
        status: 200,
        headers: {
          'content-type': 'application/pdf',
          'content-disposition': `attachment; filename="alivia-${alv}-2026-12-21.pdf"`,
        },
      });
    }
    if (url.includes('/export?format=xlsx')) {
      return new Response(new Uint8Array([80, 75, 3, 4]), {
        status: 200,
        headers: {
          'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'content-disposition': `attachment; filename="alivia-${env}-2026-12-21.xlsx"`,
        },
      });
    }
    if (url.includes('/api/public/track/' + env)) {
      return Response.json({ ...arrival, queriedCode: env, focusedDispatchCode: env });
    }
    return Response.json(arrival);
  });
  vi.stubGlobal('fetch', fetchMock);
  const createObjectURL = vi.fn(() => 'blob:export-test');
  const revokeObjectURL = vi.fn();
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }));
  const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

  const { unmount } = render(<PublicTracking code={alv} search="" />);
  const alvExportBtn = await screen.findByRole('button', { name: 'Exportar' });
  fireEvent.click(alvExportBtn);
  const alvPanel = screen.getByRole('group', { name: `Exportar solicitud ${alv}` });
  fireEvent.click(within(alvPanel).getByRole('button', { name: /^PDF/ }));
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith(`/api/public/track/${alv}/export?format=pdf`, {
      credentials: 'same-origin',
    }),
  );
  unmount();

  const envView = render(<PublicTracking code={env} search="" />);
  const envExportBtn = await screen.findByRole('button', { name: 'Exportar' });
  fireEvent.click(envExportBtn);
  const envPanel = screen.getByRole('group', { name: `Exportar envío ${env}` });
  fireEvent.click(within(envPanel).getByRole('button', { name: /^Excel \(\.xlsx\)/ }));
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith(`/api/public/track/${env}/export?format=xlsx`, {
      credentials: 'same-origin',
    }),
  );
  envView.unmount();

  // Reservation detail (?ayuda=...) has no canonical ENV code, so Exportar stays hidden.
  get({ ...arrival, state: 'PRESENTADA', dispatches: [], items: [{ ...product, withdrawn: 0 }] });
  render(<PublicTracking code={alv} search="?ayuda=pending-reserve" />);
  await screen.findByRole('heading', { level: 2, name: 'Reservado' });
  expect(screen.queryByRole('button', { name: 'Exportar' })).toBeNull();
  clickSpy.mockRestore();
});
