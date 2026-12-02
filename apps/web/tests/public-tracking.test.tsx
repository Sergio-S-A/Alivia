// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import PublicTracking from '../src/PublicTracking';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const code = 'ALV-7K9M2P';
const items = [
  {
    productId: 'carpa',
    name: 'Carpa familiar',
    unit: 'unidades',
    requested: 8,
    committed: 6,
    withdrawn: 6,
    confirmed: 3,
    differences: 1,
    pending: 5,
  },
];

it('distinguishes a partial reception from the amount requested or in transit', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith('/api/public/cases?')) {
        return Response.json({
          items: [],
          facets: { countsByStage: {}, emergencies: [] },
          pagination: { page: 1, pageSize: 12, total: 0, totalPages: 1 },
        });
      }
      expect(url).toBe('/api/public/track/' + code);
      return Response.json({
        code,
        communeName: 'Sector El Arenal',
        zone: 'Castilla',
        stage: 5,
        stageLabel: 'Recepción parcial · falta confirmación final',
        state: 'PARCIAL',
        progressPercent: 80,
        unitsDelivered: 3,
        unitsRequested: 8,
        items,
        dispatches: [],
        steps: [],
      });
    }),
  );

  render(<PublicTracking code={code.toLowerCase()} search="" />);

  expect(await screen.findByText('Recepción parcial · falta confirmación final')).toBeTruthy();
  expect(
    screen.getByRole('heading', { name: 'Detalle de insumos (3 de 8 confirmados)' }),
  ).toBeTruthy();
  expect(screen.getByText('Diferencias registradas: 1 unidades.')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Ver movimientos' }).getAttribute('href')).toBe(
    '/transacciones?q=' + code,
  );
  expect(
    (
      screen.getByRole('searchbox', {
        name: 'Buscar por zona, producto o código',
      }) as HTMLInputElement
    ).value,
  ).toBe('');
});
