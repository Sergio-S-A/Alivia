// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import LandingPage from '../src/landing/LandingPage';
import { configureNavigation } from '../src/ui';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  configureNavigation((path, replace) => {
    window.history[replace ? 'replaceState' : 'pushState']({}, '', path);
  });
});

it('presents what Alivia is, how it works, who it is for, who we are, and clear actions', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        totals: {
          requestsTotal: 0,
          deliveriesConfirmed: 0,
          unitsCommitted: 0,
          unitsDelivered: 0,
          communitiesReached: 0,
          organizationsActive: 0,
          brigadesActive: 0,
          transactionsTotal: 0,
        },
      }),
    ),
  );

  render(<LandingPage />);

  expect(
    screen.getByRole('heading', { level: 1, name: /La ayuda encuentra su camino/i }),
  ).toBeTruthy();
  expect(
    screen.getByRole('heading', { name: /Cuatro pasos, sin entregas supuestas/i }),
  ).toBeTruthy();
  expect(screen.getByRole('heading', { name: /Elige tu rol y empieza/i })).toBeTruthy();
  expect(screen.getByRole('heading', { name: /Tecnología cívica hecha en Piura/i })).toBeTruthy();

  expect(screen.getByRole('link', { name: /Alivía · Inicio/i }).getAttribute('href')).toBe('/');
  expect(
    screen
      .getAllByRole('link')
      .some((link) => (link.getAttribute('href') ?? '').includes('/landing')),
  ).toBe(false);
  expect(screen.getByRole('link', { name: /Registrar comunidad/i }).getAttribute('href')).toBe(
    '/registro?tipo=COM',
  );
  expect(screen.getByRole('link', { name: /Participar como ONG/i }).getAttribute('href')).toBe(
    '/registro?tipo=ONG',
  );
  expect(screen.getByRole('link', { name: /Unirme como brigada/i }).getAttribute('href')).toBe(
    '/registro?tipo=BRI',
  );
  expect(screen.getByRole('link', { name: /Rastrear entrega/i }).getAttribute('href')).toBe(
    '/rastrear',
  );
  expect(screen.getByRole('link', { name: /Libro de transacciones/i }).getAttribute('href')).toBe(
    '/transacciones',
  );

  expect(screen.getByText('Código único')).toBeTruthy();
  expect(screen.queryByText('Actividad pública registrada')).toBeNull();
  expect(screen.getByRole('link', { name: /Ingresar como comunidad/i }).getAttribute('href')).toBe(
    '/login?acceso=comunidad',
  );
  expect(screen.getByRole('link', { name: /Ingresar como ONG/i }).getAttribute('href')).toBe(
    '/login?acceso=aporte',
  );
  expect(screen.getByRole('link', { name: /Ingresar como brigada/i }).getAttribute('href')).toBe(
    '/login?acceso=traslado',
  );
  expect(screen.getByText(/¿Qué pasa si llega menos cantidad de la comprometida\?/i)).toBeTruthy();
  expect(screen.getByText(/¿Funciona si se va la señal en terreno\?/i)).toBeTruthy();
});

it('shows only non-zero live public metrics without exposing a sample case code link', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        totals: {
          requestsTotal: 3,
          deliveriesConfirmed: 0,
          unitsCommitted: 22,
          unitsDelivered: 0,
          communitiesReached: 3,
          organizationsActive: 2,
          brigadesActive: 2,
          transactionsTotal: 21,
        },
        recentCases: [{ code: 'ALV-CQADRM' }],
      }),
    ),
  );

  render(<LandingPage />);

  expect(await screen.findByText('Actividad pública registrada')).toBeTruthy();
  expect(screen.getByText('22')).toBeTruthy();
  expect(screen.queryByText('Entregas confirmadas')).toBeNull();
  expect(screen.queryByRole('link', { name: /Ver ejemplo/i })).toBeNull();
});

it('navigates to the normalized public tracking path when submitting a code', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise(() => {})),
  );
  const go = vi.fn();
  configureNavigation(go);

  render(<LandingPage />);

  const input = screen.getByLabelText('Código de seguimiento');
  fireEvent.change(input, { target: { value: ' alv-7k9m2p ' } });
  fireEvent.submit(input.closest('form')!);

  expect(go).toHaveBeenCalledWith('/rastrear/ALV-7K9M2P', false);
});
