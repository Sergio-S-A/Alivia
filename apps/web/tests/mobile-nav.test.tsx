// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Data, Role } from '../src/types';

const readWorkspaceMock = vi.hoisted(() => vi.fn());

vi.mock('../src/api', async () => {
  const actual = await vi.importActual<typeof import('../src/api')>('../src/api');
  return {
    ...actual,
    api: vi.fn(async (path: string) =>
      path.startsWith('/notifications/summary')
        ? { unreadCount: 0, latestId: null, latestAt: null }
        : { unreadCount: 0, items: [] },
    ),
    post: vi.fn(async () => ({ ok: true, unreadCount: 0 })),
  };
});

vi.mock('../src/workspace-query', () => ({
  readWorkspace: readWorkspaceMock,
  peekWorkspace: vi.fn(() => undefined),
  clearReadCache: vi.fn(),
  invalidateWorkspace: vi.fn(),
}));

vi.mock('../src/useWorkspaceUpdates', () => ({
  useWorkspaceUpdates: vi.fn(),
}));

vi.mock('../src/deferred-page', () => ({
  deferredPage(name: string) {
    return Object.assign(() => <section data-testid={`page-${name}`}>{name}</section>, {
      preload: () => Promise.resolve(),
    });
  },
}));

import App from '../src/App';

function makeWorkspace(role: Role, screenPath: string): Data {
  const isNgo = role === 'ONG';
  const isCom = role === 'COM';
  return {
    user: {
      id: 'u-1',
      username: 'usuario.test',
      name: 'Usuario Prueba',
      role,
      entityId: isNgo ? 'ngo-1' : isCom ? 'com-1' : null,
      permissions: isCom ? ['requests', 'receipts', 'centers', 'members'] : undefined,
      ngoPermissions: isNgo ? ['contributions', 'inventory', 'warehouses', 'members'] : undefined,
    },
    workspace: {
      screen: screenPath,
      pagination: {},
      summary: {
        requests: 0,
        pendingReceipts: isCom ? 2 : 0,
        assignments: 0,
        dispatches: 0,
        stock: 0,
      },
    },
    communityAccessVersion: 1,
    ngoAccessVersion: 1,
    responderAccessVersion: 1,
    identityAccessVersion: 1,
    emergencies: [],
    activeEmergencyId: null,
    products: [],
    communes: isCom
      ? [{ id: 'com-1', name: 'Comunidad San Martín de Piura', position: [-5.19, -80.63] }]
      : [],
    ngos: isNgo
      ? [{ id: 'ngo-1', name: 'Organización Solidaria Regional Piura', active: true }]
      : [],
    brigades: [],
    warehouses: [],
    centers: [],
    stock: [],
    requests: [],
    assignments: [],
    dispatches: [],
    receipts: [],
    events: [],
    map: { tileUrl: '', attribution: '' },
  } as unknown as Data;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('navegación móvil y consistencia de etiquetas (#6)', () => {
  it('ONG usa etiquetas consistentes entre menú lateral y barra inferior y botón de menú solo icono', async () => {
    window.history.replaceState({}, '', '/ong/dashboard');
    readWorkspaceMock.mockResolvedValue(makeWorkspace('ONG', '/ong/dashboard'));

    render(
      <MemoryRouter initialEntries={['/ong/dashboard']}>
        <App />
      </MemoryRouter>,
    );

    const sidebarNav = await screen.findByRole('navigation', { name: 'Secciones' });
    const bottomNav = screen.getByRole('navigation', { name: 'Accesos rápidos' });
    const menuButton = screen.getByRole('button', { name: 'Abrir menú' });

    expect(menuButton.textContent?.trim()).toBe('');
    expect(menuButton.getAttribute('aria-expanded')).toBe('false');

    for (const label of ['Inicio', 'Atender', 'Entregas', 'Inventario']) {
      expect(within(sidebarNav).getByRole('link', { name: label })).toBeTruthy();
      expect(within(bottomNav).getByRole('link', { name: label })).toBeTruthy();
    }
    expect(within(sidebarNav).queryByRole('link', { name: 'Seguimiento' })).toBeNull();
    expect(within(sidebarNav).queryByRole('link', { name: 'Solicitudes' })).toBeNull();
    expect(within(bottomNav).queryByRole('link', { name: 'Stock' })).toBeNull();

    fireEvent.click(menuButton);
    expect(menuButton.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('dialog', { name: 'Navegación principal' })).toBeTruthy();
  });

  it('Comunidad usa Recepciones tanto en menú lateral como en barra inferior', async () => {
    window.history.replaceState({}, '', '/comuna/dashboard');
    readWorkspaceMock.mockResolvedValue(makeWorkspace('COM', '/comuna/dashboard'));

    render(
      <MemoryRouter initialEntries={['/comuna/dashboard']}>
        <App />
      </MemoryRouter>,
    );

    const sidebarNav = await screen.findByRole('navigation', { name: 'Secciones' });
    const bottomNav = screen.getByRole('navigation', { name: 'Accesos rápidos' });

    expect(within(sidebarNav).getByRole('link', { name: /Recepciones/ })).toBeTruthy();
    expect(within(bottomNav).getByRole('link', { name: /Recepciones/ })).toBeTruthy();
    expect(within(bottomNav).queryByRole('link', { name: /Entregas/ })).toBeNull();
  });

  it('Superadmin y cuenta pendiente muestran acceso a Perfil en menú lateral', async () => {
    window.history.replaceState({}, '', '/admin/usuarios');
    readWorkspaceMock.mockResolvedValue(makeWorkspace('ADMIN', '/admin/usuarios'));

    render(
      <MemoryRouter initialEntries={['/admin/usuarios']}>
        <App />
      </MemoryRouter>,
    );

    const adminSidebar = await screen.findByRole('navigation', { name: 'Secciones' });
    const adminProfileLink = within(adminSidebar).getByRole('link', { name: 'Perfil' });
    expect(adminProfileLink.getAttribute('href')).toBe('/admin/perfil');

    cleanup();
    window.history.replaceState({}, '', '/cuenta/dashboard');
    readWorkspaceMock.mockResolvedValue(makeWorkspace('PENDING', '/cuenta/dashboard'));

    render(
      <MemoryRouter initialEntries={['/cuenta/dashboard']}>
        <App />
      </MemoryRouter>,
    );

    const pendingSidebar = await screen.findByRole('navigation', { name: 'Secciones' });
    const pendingProfileLink = within(pendingSidebar).getByRole('link', { name: 'Perfil' });
    expect(pendingProfileLink.getAttribute('href')).toBe('/cuenta/perfil');
  });
});
