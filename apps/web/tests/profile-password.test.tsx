// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Data, PageProps, Role } from '../src/types';

const apiMock = vi.hoisted(() => vi.fn());
const postMock = vi.hoisted(() => vi.fn());

vi.mock('../src/api', async () => {
  const actual = await vi.importActual<typeof import('../src/api')>('../src/api');
  return {
    ...actual,
    api: apiMock,
    post: postMock,
  };
});

import { ApiError } from '../src/api';
import ProfilePage from '../src/ProfilePage';

function makeProps(role: Role, overrides: Partial<Data['user']> = {}): PageProps {
  const data = {
    user: {
      id: 'u-1',
      name: 'Sergio Admin',
      username: 'sergio.admin',
      role,
      adminLevel: role === 'ADMIN' ? 'ROOT' : null,
      entityId: role === 'COM' ? 'com-1' : null,
      ...overrides,
    },
    workspace: {
      screen:
        role === 'ADMIN'
          ? '/admin/perfil'
          : role === 'PENDING'
            ? '/cuenta/perfil'
            : '/comuna/perfil',
      pagination: {},
      summary: { requests: 0, pendingReceipts: 0 },
    },
    communes:
      role === 'COM'
        ? [{ id: 'com-1', name: 'Comunidad San Martín', position: [-5.19, -80.63] }]
        : [],
    ngos: [],
    brigades: [],
    loginAccesses: [],
  } as unknown as Data;

  return {
    data,
    busy: false,
    command: vi.fn(),
  };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const defaultPrefs = {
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
  ownDepartmentCode: null,
  ownDepartmentName: null,
  emailEnabled: false,
  emailAddress: null,
  emailMode: 'smart',
  mailChannelAvailable: false,
  pushChannelAvailable: false,
};

describe('ProfilePage cambio de contraseña web', () => {
  it('renderiza perfil de Superadmin con política de 12 caracteres y actualiza contraseña', async () => {
    apiMock.mockResolvedValue(defaultPrefs);
    postMock.mockResolvedValue({
      ok: true,
      revokedOtherSessions: 1,
      message: 'Contraseña actualizada. Se cerró 1 sesión en otro dispositivo.',
    });

    render(
      <MemoryRouter>
        <ProfilePage {...makeProps('ADMIN')} />
      </MemoryRouter>,
    );

    expect(screen.getByText('@sergio.admin')).toBeTruthy();
    expect(screen.getByText(/Mínimo 12 caracteres/i)).toBeTruthy();

    const currentInput = screen.getByLabelText('Contraseña actual') as HTMLInputElement;
    const newInput = screen.getByLabelText('Nueva contraseña') as HTMLInputElement;
    expect(currentInput.getAttribute('autocomplete')).toBe('current-password');
    expect(newInput.getAttribute('autocomplete')).toBe('new-password');
    expect(currentInput.getAttribute('aria-invalid')).toBe('false');
    expect(newInput.getAttribute('aria-invalid')).toBe('false');

    const toggleNew = screen.getByRole('button', { name: 'Mostrar nueva contraseña' });
    expect(toggleNew.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggleNew);
    expect(newInput.type).toBe('text');
    expect(toggleNew.getAttribute('aria-pressed')).toBe('true');

    fireEvent.change(currentInput, { target: { value: 'ClaveActualSuper123!' } });
    fireEvent.change(newInput, { target: { value: 'Corta123' } });
    fireEvent.blur(newInput);
    expect(screen.getByText(/Usa al menos 12 caracteres/i)).toBeTruthy();
    expect(newInput.getAttribute('aria-invalid')).toBe('true');

    fireEvent.change(newInput, { target: { value: 'NuevaClaveSegura2026!' } });
    expect(screen.getByText(/Longitud lista/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Actualizar contraseña/i }));

    await waitFor(() => {
      expect(postMock).toHaveBeenCalledWith('/account/password', {
        currentPassword: 'ClaveActualSuper123!',
        newPassword: 'NuevaClaveSegura2026!',
      });
    });

    expect(
      await screen.findByText('Contraseña actualizada. Se cerró 1 sesión en otro dispositivo.'),
    ).toBeTruthy();
    expect(currentInput.value).toBe('');
    expect(newInput.value).toBe('');
    expect(newInput.type).toBe('password');
  });

  it('muestra error de campo del servidor y enfoca contraseña actual cuando falla', async () => {
    apiMock.mockResolvedValue(defaultPrefs);
    postMock.mockRejectedValue(
      new ApiError('La contraseña actual no es correcta.', 422, {
        currentPassword: 'La contraseña actual no es correcta.',
      }),
    );

    render(
      <MemoryRouter>
        <ProfilePage {...makeProps('PENDING', { username: 'maria.quispe', name: 'María' })} />
      </MemoryRouter>,
    );

    expect(screen.getByText(/Mínimo 8 caracteres/i)).toBeTruthy();
    const currentInput = screen.getByLabelText('Contraseña actual') as HTMLInputElement;
    const newInput = screen.getByLabelText('Nueva contraseña') as HTMLInputElement;

    fireEvent.change(currentInput, { target: { value: 'Incorrecta9' } });
    fireEvent.change(newInput, { target: { value: 'ValidaNueva99' } });
    fireEvent.click(screen.getByRole('button', { name: /Actualizar contraseña/i }));

    expect(await screen.findByText('La contraseña actual no es correcta.')).toBeTruthy();
    expect(document.activeElement).toBe(currentInput);
    expect(currentInput.getAttribute('aria-invalid')).toBe('true');
  });

  it('redirige el foco al primer campo inválido al enviar vacío', () => {
    apiMock.mockResolvedValue(defaultPrefs);
    render(
      <MemoryRouter>
        <ProfilePage {...makeProps('ADMIN', { adminLevel: 'OPERATOR' })} />
      </MemoryRouter>,
    );

    const currentInput = screen.getByLabelText('Contraseña actual') as HTMLInputElement;
    fireEvent.click(screen.getByRole('button', { name: /Actualizar contraseña/i }));

    expect(screen.getByText('Ingresa tu contraseña actual.')).toBeTruthy();
    expect(document.activeElement).toBe(currentInput);
    expect(postMock).not.toHaveBeenCalled();
  });
});
