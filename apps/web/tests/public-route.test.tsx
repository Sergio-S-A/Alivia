// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import PublicRoute from '../src/PublicRoute';

const loaders = vi.hoisted(() => ({
  PublicTracking: vi.fn<() => Promise<void>>(),
  PublicTransactions: vi.fn<() => Promise<void>>(),
}));

vi.mock('../src/deferred-page', () => ({
  deferredPage(name: keyof typeof loaders) {
    return Object.assign(
      ({ code, search }: { code?: string; search: string }) => (
        <main id="main" tabIndex={-1}>
          {name}:{code}
          {search}
        </main>
      ),
      { preload: loaders[name] },
    );
  },
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

it('ignora una carga tardía de otra ruta y no vuelve a pedir el módulo al filtrar', async () => {
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('requestAnimationFrame', () => 0);
  let release!: () => void;
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  loaders.PublicTracking.mockReturnValueOnce(delayed);
  loaders.PublicTransactions.mockResolvedValue(undefined);

  const { rerender } = render(<PublicRoute path="/rastrear/ALV-00000007" search="" />);
  expect(screen.getByRole('status')).toBeTruthy();
  rerender(<PublicRoute path="/movimientos" search="?page=1" />);
  expect(await screen.findByText('PublicTransactions:?page=1')).toBeTruthy();
  await act(async () => {
    release();
    await delayed;
  });
  rerender(<PublicRoute path="/movimientos" search="?page=2" />);
  expect(screen.getByText('PublicTransactions:?page=2')).toBeTruthy();
  expect(loaders.PublicTransactions).toHaveBeenCalledTimes(1);
  expect(loaders.PublicTracking).toHaveBeenCalledTimes(1);
});

it('ofrece recuperación si falla la carga diferida sin montar la vista', async () => {
  loaders.PublicTracking.mockRejectedValueOnce(new Error('desconectado'));
  render(<PublicRoute path="/rastrear" search="" />);
  expect((await screen.findByRole('alert')).textContent).toContain('Recargar aplicación');
  expect(screen.queryByRole('main')).toBeNull();
});
