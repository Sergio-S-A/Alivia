// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import PublicTransactions from '../src/PublicTransactions';
import { configureNavigation } from '../src/navigation';
import { presetFromDate } from '../src/public-tracking';

const sampleMovements = {
  items: [
    {
      id: '902:agua',
      at: '2026-12-15T02:07:12.351Z',
      category: 'entregas',
      categoryLabel: 'Entrega',
      type: 'RECEPCION_CON_OBSERVACIONES',
      actionLabel: 'Con observaciones',
      code: 'ENV-00000001',
      trackCode: 'ALV-00000001',
      communityName: 'Comunidad San Jacinto',
      communeName: 'LA UNION',
      provinceName: 'PIURA',
      departmentName: 'PIURA',
      productName: 'Agua potable',
      productUnit: 'bidón de 20 L',
      quantity: 17,
      expectedQuantity: 20,
      observations: 3,
      releasedQuantity: 0,
      summary: '17 Agua potable recibidos · 3 con observaciones',
      units: 17,
      status: 'Con observaciones',
      hasDifference: true,
    },
    {
      id: '901:agua',
      at: '2026-12-14T22:15:00.000Z',
      category: 'entregas',
      categoryLabel: 'Entrega',
      type: 'RECEPCION_PARCIAL',
      actionLabel: 'En verificación',
      code: 'ENV-00000002',
      trackCode: 'ALV-00000001',
      communityName: 'Comunidad San Jacinto',
      communeName: 'LA UNION',
      provinceName: 'PIURA',
      departmentName: 'PIURA',
      productName: 'Agua potable',
      productUnit: 'bidón de 20 L',
      quantity: 12,
      expectedQuantity: 20,
      observations: 0,
      releasedQuantity: 0,
      summary: '12 de 20 Agua potable verificados',
      units: 12,
      status: 'En verificación',
      hasDifference: false,
    },
    {
      id: '900:kit-alimentario',
      at: '2026-12-14T18:10:00.000Z',
      category: 'solicitudes',
      categoryLabel: 'Solicitud',
      type: 'SOLICITUD_PRESENTADA',
      actionLabel: 'Pedido registrado',
      code: 'ALV-00000001',
      trackCode: 'ALV-00000001',
      communityName: 'Comunidad San José',
      communeName: 'CHULUCANAS',
      provinceName: 'MORROPON',
      departmentName: 'PIURA',
      productName: 'Kit alimentario',
      productUnit: 'kit',
      quantity: 40,
      expectedQuantity: null,
      observations: 0,
      releasedQuantity: 0,
      summary: '40 Kit alimentario',
      units: 40,
      status: 'Pedido registrado',
      hasDifference: false,
    },
  ],
  filteredTotal: 3,
  pagination: { page: 1, pageSize: 12, total: 3, totalPages: 1, from: 1, to: 3 },
  facets: { countsByCategory: { all: 3, entregas: 2, solicitudes: 1 } },
};

const stubFetch = (data: unknown) =>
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

it('renders 1-row-per-product read-only movement log with Peru timestamp, Reservas filter, top nav, copy code button, and CSV export', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  });
  stubFetch(sampleMovements);
  render(<PublicTransactions search="" />);

  expect(
    await screen.findByRole('heading', { level: 1, name: /Registro de movimientos/ }),
  ).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Movimientos (3)' })).toBeTruthy();
  expect(screen.getByRole('radio', { name: 'Reservas' })).toBeTruthy();

  const topNav = screen.getByRole('navigation', { name: 'Navegación principal' });
  expect(within(topNav).getByRole('link', { name: 'Inicio' }).getAttribute('href')).toBe('/');
  expect(within(topNav).getByRole('link', { name: 'Solicitudes' }).getAttribute('href')).toBe(
    '/rastrear',
  );
  const activeNav = within(topNav).getByRole('link', { name: 'Movimientos' });
  expect(activeNav.getAttribute('href')).toBe('/movimientos');
  expect(activeNav.getAttribute('aria-current')).toBe('page');

  const list = screen.getByRole('list', { name: /Movimientos/ });
  expect(within(list).queryAllByRole('link')).toHaveLength(0);

  const headCols = Array.from(document.querySelectorAll('.mv-head span')).map((el) =>
    el.textContent?.trim(),
  );
  expect(headCols).toEqual(['Movimiento', 'Comunidad', 'Producto', 'Código', 'Fecha (Perú)']);

  const [deliveryRow, partialRow, requestRow] = within(list).getAllByRole('article');
  expect(deliveryRow.textContent).toContain('Con observaciones');
  expect(deliveryRow.textContent).toContain('Comunidad San Jacinto');
  expect(deliveryRow.textContent).toContain('La Union, Piura');
  expect(deliveryRow.textContent).toContain('Agua potable');
  expect(deliveryRow.textContent).toContain('bidón de 20 L');
  expect(deliveryRow.textContent).toContain('17 recibidos');
  expect(deliveryRow.textContent).toContain('3 con observaciones');
  expect(deliveryRow.textContent).toContain('ENV-00000001');
  expect(deliveryRow.textContent).toMatch(/14 dic.*21:07/);

  expect(partialRow.textContent).toContain('En verificación');
  expect(partialRow.textContent).toContain('12 de 20 verificados');

  expect(requestRow.textContent).toContain('Pedido registrado');
  expect(requestRow.textContent).toContain('Chulucanas, Morropon · Piura');
  expect(requestRow.textContent).toContain('40 Kit alimentario');
  expect(requestRow.textContent).not.toContain('· kit');
  expect(requestRow.textContent).toContain('ALV-00000001');

  const copyBtn = within(requestRow).getByRole('button', {
    name: 'Copiar código ALV-00000001',
  });
  await act(async () => {
    fireEvent.click(copyBtn);
  });
  expect(writeText).toHaveBeenCalledWith('ALV-00000001');
  expect(copyBtn.textContent).toContain('Copiado');

  const csvLink = screen.getByRole('link', { name: 'Exportar CSV' });
  expect(csvLink.getAttribute('href')).toBe('/api/public/transactions?format=csv');
  expect(screen.queryByRole('link', { name: 'Reiniciar filtros' })).toBeNull();
});

it('navigates cleanly on category, sort, floating date popover, mobile sheet, and carries filters into CSV export', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-15T15:00:00Z'));
  stubFetch(sampleMovements);
  const go = vi.fn();
  configureNavigation(go);

  render(
    <PublicTransactions search="?category=entregas&q=San&sort=oldest&from=2026-12-06&to=2026-12-10" />,
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });

  expect(fetch).toHaveBeenCalledWith(
    '/api/public/transactions?category=entregas&q=San&sort=oldest&from=2026-12-06&to=2026-12-10&pageSize=12',
    expect.anything(),
  );

  expect(screen.getByRole('link', { name: 'Exportar CSV' }).getAttribute('href')).toBe(
    '/api/public/transactions?format=csv&category=entregas&q=San&sort=oldest&from=2026-12-06&to=2026-12-10',
  );
  expect(screen.getByRole('link', { name: 'Reiniciar filtros' }).getAttribute('href')).toBe(
    '/movimientos',
  );

  fireEvent.click(screen.getByRole('radio', { name: 'Incidencias' }));
  expect(go).toHaveBeenLastCalledWith(
    '/movimientos?category=incidencias&q=San&sort=oldest&from=2026-12-06&to=2026-12-10',
    false,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Filtrar movimientos por fecha' }));
  fireEvent.click(screen.getByRole('button', { name: 'Últimos 7 días' }));
  expect(go).toHaveBeenLastCalledWith(
    `/movimientos?category=entregas&q=San&sort=oldest&from=${presetFromDate('7d')}`,
    false,
  );

  const toggle = screen.getByRole('button', { name: /Orden y fecha/ });
  expect(toggle.textContent).toContain('2');
  fireEvent.click(toggle);
  const dialog = screen.getByRole('dialog', { name: 'Ordenar y filtrar por fecha' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Más recientes' }));
  expect(go).toHaveBeenLastCalledWith(
    '/movimientos?category=entregas&q=San&from=2026-12-06&to=2026-12-10',
    false,
  );
  fireEvent.click(within(dialog).getByRole('button', { name: 'Listo' }));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('keeps previous movements visible without white flash while switching filters', async () => {
  let resolveSecond!: (response: Response) => void;
  const second = new Promise<Response>((resolve) => {
    resolveSecond = resolve;
  });
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValueOnce(Response.json(sampleMovements)).mockReturnValueOnce(second),
  );

  const { rerender } = render(<PublicTransactions search="" />);
  const initialSearch = await screen.findByRole('searchbox');

  rerender(<PublicTransactions search="?category=solicitudes" />);

  expect(screen.getByRole('searchbox')).toBe(initialSearch);
  expect(screen.getAllByText('Comunidad San Jacinto').length).toBeGreaterThan(0);
  expect(document.querySelector('.rt-cases-table')?.getAttribute('aria-busy')).toBe('true');

  await act(async () => {
    resolveSecond(
      Response.json({
        ...sampleMovements,
        items: [sampleMovements.items[2]],
        pagination: { ...sampleMovements.pagination, total: 1, to: 1 },
      }),
    );
    await second;
  });

  expect(await screen.findByRole('heading', { name: 'Movimientos (1)' })).toBeTruthy();
  expect(document.querySelector('.rt-cases-table')?.getAttribute('aria-busy')).toBeNull();
});

it('clears previous movements when switching filters offline', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(sampleMovements)));
  const { rerender } = render(<PublicTransactions search="" />);
  expect(await screen.findByRole('heading', { name: 'Movimientos (3)' })).toBeTruthy();

  const onLineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  rerender(<PublicTransactions search="?category=solicitudes" />);

  expect(await screen.findByText('Búsqueda pendiente de conexión.')).toBeTruthy();
  expect(screen.queryByText('Comunidad San Jacinto')).toBeNull();
  onLineSpy.mockRestore();
});

it('returns focus after accepting the desktop date filters and choosing a preset', async () => {
  stubFetch(sampleMovements);
  render(<PublicTransactions search="" />);
  await screen.findByRole('heading', { name: 'Movimientos (3)' });
  const trigger = screen.getByRole('button', { name: 'Filtrar movimientos por fecha' });

  fireEvent.click(trigger);
  let group = screen.getByRole('group', { name: 'Opciones de fecha' });
  let action = within(group).getByRole('button', { name: 'Listo' });
  action.focus();
  fireEvent.click(action);
  expect(screen.queryByRole('group', { name: 'Opciones de fecha' })).toBeNull();
  expect(document.activeElement).toBe(trigger);

  fireEvent.click(trigger);
  group = screen.getByRole('group', { name: 'Opciones de fecha' });
  action = within(group).getAllByRole('button', { pressed: true })[0];
  action.focus();
  fireEvent.click(action);
  expect(screen.queryByRole('group', { name: 'Opciones de fecha' })).toBeNull();
  expect(document.activeElement).toBe(trigger);
});

it('warns before a partial CSV could be downloaded', async () => {
  stubFetch({
    ...sampleMovements,
    pagination: { ...sampleMovements.pagination, total: 5001, totalPages: 417 },
  });
  render(<PublicTransactions search="" />);
  expect(await screen.findByText(/El CSV admite/)).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Exportar CSV' })).toBeNull();
});

it('shows clear quantity verbs, partial observations, zero-conforming deliveries, and code kind labels', async () => {
  const base = sampleMovements.items[0];
  stubFetch({
    ...sampleMovements,
    items: [
      {
        ...base,
        id: '101:botiquin',
        type: 'RECEPCION_CON_OBSERVACIONES',
        actionLabel: 'Con observaciones',
        code: 'ENV-00000010',
        productName: 'Botiquín básico',
        productUnit: 'unidad',
        quantity: 0,
        expectedQuantity: 12,
        observations: 12,
      },
      {
        ...base,
        id: '102:frazada',
        type: 'RECEPCION_PARCIAL',
        actionLabel: 'En verificación',
        code: 'ENV-00000011',
        productName: 'Frazada',
        productUnit: 'unidad',
        quantity: 3,
        expectedQuantity: 6,
        observations: 1,
      },
      {
        ...base,
        id: '103:agua',
        type: 'RECEPCION_CONFORME',
        actionLabel: 'Recibida conforme',
        code: 'ENV-00000012',
        productName: 'Agua potable',
        productUnit: 'bidón de 20 L',
        quantity: 20,
        expectedQuantity: 20,
        observations: 0,
      },
      {
        ...base,
        id: '104:repelente',
        category: 'incidencias',
        categoryLabel: 'Incidencia',
        type: 'ACCEPT_RETURN',
        actionLabel: 'Ayuda devuelta al almacén',
        code: 'ENV-00000013',
        productName: 'Repelente',
        productUnit: 'frasco',
        quantity: 8,
        expectedQuantity: null,
        observations: 0,
      },
      {
        ...base,
        id: '105:kit',
        category: 'incidencias',
        categoryLabel: 'Incidencia',
        type: 'RESERVA_LIBERADA',
        actionLabel: 'Reserva cancelada',
        code: 'ALV-00000014',
        productName: 'Kit alimentario',
        productUnit: 'kit',
        quantity: 5,
        expectedQuantity: null,
        observations: 0,
      },
    ],
    filteredTotal: 5,
    pagination: { page: 1, pageSize: 12, total: 5, totalPages: 1, from: 1, to: 5 },
  });
  render(<PublicTransactions search="" />);

  const rows = await screen.findAllByRole('article');
  expect(rows[0].textContent).toContain('0 recibidos');
  expect(rows[0].textContent).toContain('12 con observaciones');
  expect(rows[0].querySelector('.mv-ok')).toBeNull();
  expect(rows[0].querySelector('.mv-code-kind')?.textContent).toBe('Envío');

  expect(rows[1].textContent).toContain('3 de 6 verificados');
  expect(rows[1].textContent).toContain('1 con observaciones');

  expect(rows[2].textContent).toContain('20 recibidos');
  expect(rows[2].querySelector('.mv-ok')?.textContent).toBe('20 recibidos');

  expect(rows[3].textContent).toContain('8 devueltos');

  expect(rows[4].textContent).toContain('5 vuelven a faltar');
  expect(rows[4].querySelector('.mv-code-kind')?.textContent).toBe('Solicitud');
});
