// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import LoginRoute from '../src/LoginRoute';
import { SESSION_NOTICE_KEY } from '../src/landing/home-path';
import { pollIntervalForConnection } from '../src/useWorkspaceUpdates';

const navigateMock = vi.hoisted(() => vi.fn());
const preloadWorkspaceMock = vi.hoisted(() => vi.fn(() => Promise.resolve()));

vi.mock('../src/navigation', async () => {
  const actual = await vi.importActual<typeof import('../src/navigation')>('../src/navigation');
  return { ...actual, navigate: navigateMock };
});

vi.mock('../src/app-preload', () => ({
  preloadAppWorkspace: preloadWorkspaceMock,
  ensureOperationalStorage: vi.fn(() => Promise.resolve()),
  loadAppShell: vi.fn(() => Promise.resolve({})),
}));

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  navigateMock.mockReset();
  preloadWorkspaceMock.mockClear();
});

describe('LoginRoute ligero y polling adaptativo', () => {
  it('muestra el formulario de acceso de inmediato sin esperar /api/session y consume el aviso de sesión expirada', async () => {
    sessionStorage.setItem(SESSION_NOTICE_KEY, '1');
    const neverResolvingSession = new Promise<Response>(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/session') return neverResolvingSession;
        if (url === '/api/public-status') {
          return Promise.resolve(
            Response.json({
              usernameAccess: true,
              registrationEnabled: true,
              setupPending: false,
            }),
          );
        }
        return Promise.resolve(new Response('{}', { status: 404 }));
      }),
    );

    render(<LoginRoute search="" />);

    expect(screen.getByRole('heading', { level: 1, name: 'Iniciar sesión' })).toBeTruthy();
    expect(screen.getByLabelText('Usuario')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('Tu sesión terminó');
    expect(sessionStorage.getItem(SESSION_NOTICE_KEY)).toBeNull();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('redirige automáticamente a su espacio cuando ya existe sesión activa en /login', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/session') {
          return Promise.resolve(
            Response.json({
              user: { id: 'u-1', name: 'Ana', username: 'ana', role: 'COM' },
            }),
          );
        }
        if (url === '/api/public-status') {
          return Promise.resolve(
            Response.json({
              usernameAccess: true,
              registrationEnabled: true,
              setupPending: false,
            }),
          );
        }
        return Promise.resolve(new Response('{}', { status: 404 }));
      }),
    );

    render(<LoginRoute search="" />);

    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/comuna/dashboard', true));
    expect(preloadWorkspaceMock).toHaveBeenCalledTimes(1);
  });

  it('espacia el polling según el tipo de red o modo ahorro de datos', () => {
    expect(pollIntervalForConnection(undefined)).toBe(30_000);
    expect(pollIntervalForConnection({ effectiveType: '4g', saveData: false })).toBe(30_000);
    expect(pollIntervalForConnection({ effectiveType: '3g', saveData: false })).toBe(60_000);
    expect(pollIntervalForConnection({ effectiveType: '2g', saveData: false })).toBe(120_000);
    expect(pollIntervalForConnection({ effectiveType: 'slow-2g', saveData: false })).toBe(120_000);
    expect(pollIntervalForConnection({ effectiveType: '4g', saveData: true })).toBe(120_000);
  });
});
