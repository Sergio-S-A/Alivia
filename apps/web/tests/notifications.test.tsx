// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Data, PageProps, Role } from '../src/types';

const apiMock = vi.hoisted(() => vi.fn());
const postMock = vi.hoisted(() => vi.fn());
const navigateMock = vi.hoisted(() => vi.fn());

vi.mock('../src/api', async () => {
  const actual = await vi.importActual<typeof import('../src/api')>('../src/api');
  return {
    ...actual,
    api: apiMock,
    post: postMock,
  };
});

vi.mock('../src/ui', async () => {
  const actual = await vi.importActual<typeof import('../src/ui')>('../src/ui');
  return {
    ...actual,
    navigate: navigateMock,
  };
});

import NotificationBell from '../src/NotificationBell';
import ProfilePage from '../src/ProfilePage';

function makeData(role: Role): Data {
  return {
    user: {
      id: 'u-1',
      name: 'Elena Coordinadora',
      username: 'elena.ong',
      role,
      adminLevel: role === 'ADMIN' ? 'ROOT' : null,
      entityId:
        role === 'ONG' ? 'ngo-1' : role === 'COM' ? 'com-1' : role === 'BRI' ? 'bri-1' : null,
    },
    workspace: {
      screen:
        role === 'ONG' ? '/ong/dashboard' : role === 'COM' ? '/comuna/dashboard' : '/admin/perfil',
      revision: 'rev-1',
      pagination: {},
      summary: { requests: 0, pendingReceipts: 0 },
    },
    communes:
      role === 'COM' ? [{ id: 'com-1', name: 'Avifap Piura', position: [-5.19, -80.63] }] : [],
    ngos: role === 'ONG' ? [{ id: 'ngo-1', name: 'Abbacol Perú', active: true }] : [],
    brigades: role === 'BRI' ? [{ id: 'bri-1', name: 'Brigada Norte', active: true }] : [],
    loginAccesses: [],
  } as unknown as Data;
}

function makeProfileProps(role: Role): PageProps {
  return {
    data: makeData(role),
    busy: false,
    command: vi.fn(),
  };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('NotificationBell', () => {
  it('muestra badge de no leídas, abre bandeja, navega al pulsar y marca todas leídas', async () => {
    apiMock.mockImplementation(async (path: string) => {
      if (path === '/notifications/summary') {
        return { unreadCount: 2, latestId: 'n-1', latestAt: new Date().toISOString() };
      }
      if (path.startsWith('/notifications')) {
        return {
          unreadCount: 2,
          items: [
            {
              id: 'n-1',
              roleScope: 'ONG',
              organizationId: 'ngo-1',
              category: 'newRequests',
              tone: 'info',
              title: 'Nueva solicitud en Piura',
              body: 'Avifap Piura (Piura, Piura · Piura) · 2 productos · ALV-00000001',
              href: '/ong/solicitudes/req-1',
              readAt: null,
              createdAt: new Date().toISOString(),
            },
            {
              id: 'n-2',
              roleScope: 'ONG',
              organizationId: 'ngo-1',
              category: 'incidents',
              tone: 'urgent',
              title: 'Incidencia en ruta (DES-00000001)',
              body: 'Brigada Norte reportó una incidencia.',
              href: '/ong/despachos/disp-1',
              readAt: null,
              createdAt: new Date().toISOString(),
            },
          ],
        };
      }
      return {};
    });
    postMock.mockResolvedValue({ ok: true, unreadCount: 0 });

    render(
      <MemoryRouter>
        <NotificationBell data={makeData('ONG')} />
      </MemoryRouter>,
    );

    const trigger = await screen.findByRole('button', { name: /Notificaciones \(2 sin leer\)/i });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    const itemBtn = await screen.findByRole('button', { name: /Nueva solicitud en Piura/i });
    expect(
      screen.getByRole('link', { name: /Configurar notificaciones/i }).getAttribute('href'),
    ).toBe('/ong/perfil#notificaciones');

    // Clicking mark-all marks everything read
    fireEvent.click(screen.getByRole('button', { name: /Marcar leídas/i }));
    await waitFor(() => {
      expect(postMock).toHaveBeenCalledWith('/notifications/read-all', {});
    });

    // Clicking Escape closes panel and returns focus to trigger
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger);

    // Reopen and click an unread item to verify mark-read + navigate
    fireEvent.click(trigger);
    const secondBtn = await screen.findByRole('button', { name: /Nueva solicitud en Piura/i });
    fireEvent.click(secondBtn);
    await waitFor(() => {
      expect(navigateMock).toHaveBeenCalledWith('/ong/solicitudes/req-1');
    });
    expect(itemBtn).toBeTruthy();
  });
});

describe('ProfilePage preferencias de notificaciones', () => {
  it('permite a una ONG elegir alcance territorial y guarda sin checkbox falso de correo', async () => {
    const initialPrefs = {
      categories: {
        newRequests: true,
        supportUpdates: true,
        deliveryUpdates: true,
        incidents: true,
        availablePickups: true,
        handoffs: true,
        admissions: true,
        accountUpdates: true,
      },
      departments: [],
      ownDepartmentCode: '20',
      ownDepartmentName: 'Piura',
      emailEnabled: false,
      emailAddress: null,
      emailMode: 'smart',
      mailChannelAvailable: false,
      pushChannelAvailable: false,
    };
    apiMock.mockResolvedValue(initialPrefs);
    postMock.mockResolvedValue({
      ok: true,
      preferences: { ...initialPrefs, departments: ['08', '20'] },
      message: 'Preferencias de notificaciones guardadas.',
    });

    render(
      <MemoryRouter>
        <ProfilePage {...makeProfileProps('ONG')} />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/Solo mi departamento \(Piura\)/i)).toBeTruthy();
    expect(screen.getByText(/sin compartir tu correo con terceros/i)).toBeTruthy();
    expect(screen.queryByLabelText(/Recibir también avisos por correo/i)).toBeNull();

    // Switch to custom departments and add Cusco
    fireEvent.click(screen.getByLabelText(/Elegir departamentos específicos/i));
    fireEvent.click(screen.getByRole('button', { name: 'Cusco' }));

    fireEvent.click(screen.getByRole('button', { name: /Guardar preferencias/i }));

    await waitFor(() => {
      expect(postMock).toHaveBeenCalledWith(
        '/account/notification-preferences',
        expect.objectContaining({
          departments: ['20', '08'],
          emailEnabled: false,
        }),
      );
    });
    expect(await screen.findByText('Preferencias de notificaciones guardadas.')).toBeTruthy();
  });

  it('muestra opciones específicas para Comunidad sin selector territorial de ONG/Brigada', async () => {
    apiMock.mockResolvedValue({
      categories: {
        newRequests: true,
        supportUpdates: true,
        deliveryUpdates: true,
        incidents: true,
        availablePickups: true,
        handoffs: true,
        admissions: true,
        accountUpdates: true,
      },
      departments: [],
      ownDepartmentCode: '20',
      ownDepartmentName: 'Piura',
      emailEnabled: false,
      emailAddress: null,
      emailMode: 'smart',
      mailChannelAvailable: false,
      pushChannelAvailable: false,
    });

    render(
      <MemoryRouter>
        <ProfilePage {...makeProfileProps('COM')} />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/Apoyos comprometidos y preparados/i)).toBeTruthy();
    expect(screen.getByText(/Salida y llegada de envíos hacia mi comunidad/i)).toBeTruthy();
    expect(screen.queryByText(/Todo el Perú \(25 departamentos\)/i)).toBeNull();
  });
});
