// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import PublicTransactions from '../src/PublicTransactions';
import { configureNavigation } from '../src/navigation';
import { presetFromDate } from '../src/public-tracking';

const sampleMovements = {
  items: [
    {
      id: '901',
      at: '2026-12-15T02:07:12.351Z',
      category: 'entregas',
      categoryLabel: 'Entrega',
      type: 'RECEPCION_CON_OBSERVACIONES',
      actionLabel: 'Entrega con observaciones',
      code: 'ENV-FT7SFA',
      trackCode: 'ALV-64443D6F278B447C8DDD2A82DAA0F23D',
      communityName: 'Comunidad San Jacinto',
      communeName: 'LA UNION',
      provinceName: 'PIURA',
      departmentName: 'PIURA',
      summary: '20 Agua potable recibidos · 4 con observaciones, 15 Kit alimentario recibidos',
      units: 35,
      status: 'Entrega con observaciones',
      hasDifference: true,
    },
    {
      id: '900',
      at: '2026-12-14T18:10:00.000Z',
      category: 'solicitudes',
      categoryLabel: 'Solicitud',
      type: 'SOLICITUD_PRESENTADA',
      actionLabel: 'Solicitud registrada',
      code: 'ALV-64443D6F278B447C8DDD2A82DAA0F23D',
      trackCode: 'ALV-64443D6F278B447C8DDD2A82DAA0F23D',
      communityName: 'Comunidad San José',
      communeName: 'CHULUCANAS',
      provinceName: 'MORROPON',
      departmentName: 'PIURA',
      summary: '100 Agua potable, 40 Kit alimentario, 30 Frazada, 20 Carpa familiar',
      units: 190,
      status: 'Solicitud registrada',
      hasDifference: false,
    },
  ],
  filteredTotal: 2,
  pagination: { page: 1, pageSize: 12, total: 2, totalPages: 1, from: 1, to: 2 },
  facets: { countsByCategory: { all: 2, entregas: 1, solicitudes: 1 } },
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

it('renders read-only public movement log rows with community territory, Peru timestamp, standardized top nav, and CSV export', async () => {
  stubFetch(sampleMovements);
  render(<PublicTransactions search="" />);

  expect(
    await screen.findByRole('heading', { level: 1, name: /Registro de movimientos/ }),
  ).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Movimientos (2)' })).toBeTruthy();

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

  const [deliveryRow, requestRow] = within(list).getAllByRole('article');
  expect(deliveryRow.textContent).toContain('Entrega con observaciones');
  expect(deliveryRow.textContent).toContain('Comunidad San Jacinto');
  expect(deliveryRow.textContent).toContain('La Union, Piura');
  expect(deliveryRow.textContent).toContain('20 Agua potable recibidos · 4 con observaciones');
  expect(deliveryRow.textContent).toContain('ENV-FT7SFA');
  expect(deliveryRow.textContent).toMatch(/14 dic.*21:07/);

  expect(requestRow.textContent).toContain('Solicitud registrada');
  expect(requestRow.textContent).toContain('Chulucanas, Morropon · Piura');
  expect(requestRow.textContent).toContain('+1 más');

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
  expect(screen.getByText('Comunidad San Jacinto')).toBeTruthy();
  expect(document.querySelector('.rt-cases-table')?.getAttribute('aria-busy')).toBe('true');

  await act(async () => {
    resolveSecond(
      Response.json({
        ...sampleMovements,
        items: [sampleMovements.items[1]],
        pagination: { ...sampleMovements.pagination, total: 1, to: 1 },
      }),
    );
    await second;
  });

  expect(await screen.findByRole('heading', { name: 'Movimientos (1)' })).toBeTruthy();
  expect(document.querySelector('.rt-cases-table')?.getAttribute('aria-busy')).toBeNull();
});
