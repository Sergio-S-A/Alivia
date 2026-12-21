// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import Login from '../src/landing/Login';
import { isLoginRoute, sessionMatchesGuidedAccess } from '../src/landing/guided-access';

const okStatus = {
  usernameAccess: true,
  registrationEnabled: true,
  setupPending: false,
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('renders universal multi-role login with accessible password toggle, CapsLock warning, help disclosure, and compact privacy notice', async () => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === '/api/public-status') return Response.json(okStatus);
    if (url === '/api/login') {
      const body = JSON.parse(String(init?.body ?? '{}'));
      expect(body).toEqual({ username: 'maria.quispe', password: 'ClaveSegura123!' });
      return Response.json({
        user: { id: 'u1', name: 'María Quispe', username: 'maria.quispe', role: 'COM' },
      });
    }
    return new Response('{}', { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  const onLogin = vi.fn(async () => {});

  render(<Login onLogin={onLogin} search="" />);

  expect(document.title).toBe('Iniciar sesión · Alivía');
  expect(screen.getByRole('heading', { level: 1, name: 'Iniciar sesión' })).toBeTruthy();
  expect(screen.getByText(/Si participas en más de un rol/)).toBeTruthy();

  const userInput = screen.getByLabelText('Usuario') as HTMLInputElement;
  const passInput = screen.getByLabelText('Contraseña') as HTMLInputElement;
  expect(userInput.id).toBe('login-username');
  expect(userInput.name).toBe('username');
  expect(userInput.getAttribute('autocomplete')).toBe('username');
  expect(passInput.id).toBe('login-password');
  expect(passInput.name).toBe('password');
  expect(passInput.getAttribute('autocomplete')).toBe('current-password');
  expect(passInput.type).toBe('password');

  const toggle = screen.getByRole('button', { name: 'Mostrar contraseña' });
  expect(toggle.getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(toggle);
  expect(passInput.type).toBe('text');
  expect(toggle.getAttribute('aria-pressed')).toBe('true');
  expect(toggle.getAttribute('aria-label')).toBe('Ocultar contraseña');

  // CapsLock hint appears inline on label row only when CapsLock is active (zero layout shift)
  const capsOn = new KeyboardEvent('keydown', { key: 'A', bubbles: true });
  Object.defineProperty(capsOn, 'getModifierState', { value: (k: string) => k === 'CapsLock' });
  fireEvent(passInput, capsOn);
  expect(screen.getByText('Bloq Mayús activado')).toBeTruthy();
  fireEvent.blur(passInput);
  expect(screen.queryByText('Bloq Mayús activado')).toBeNull();

  // Compact privacy notice without layout-shifting accordions or unimplemented reset claims
  expect(screen.queryByText(/¿Problemas para ingresar\?/)).toBeNull();
  expect(screen.getByRole('button', { name: 'Aviso de privacidad' })).toBeTruthy();

  fireEvent.change(userInput, { target: { value: '  Maria.Quispe ' } });
  fireEvent.change(passInput, { target: { value: 'ClaveSegura123!' } });
  await act(async () => {
    fireEvent.submit(passInput.closest('form')!);
  });

  await waitFor(() => expect(onLogin).toHaveBeenCalledTimes(1));
  expect(passInput.type).toBe('password');
});

it('retires /acceso-admin and keeps multi-role sessions seamless on /login', () => {
  expect(isLoginRoute('/login')).toBe(true);
  expect(isLoginRoute('/acceso-admin')).toBe(false);
  expect(sessionMatchesGuidedAccess({ role: 'COM' }, '?acceso=traslado', '/login')).toBe(true);
  expect(sessionMatchesGuidedAccess({ role: 'ADMIN' }, '', '/login')).toBe(true);
  expect(sessionMatchesGuidedAccess(null, '', '/login')).toBe(false);
});

it('pre-fills registration link type from ?acceso without claiming a single-role login', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(okStatus)),
  );
  render(<Login onLogin={async () => {}} search="?acceso=traslado" />);

  expect(screen.getByRole('link', { name: 'Solicitar acceso' }).getAttribute('href')).toBe(
    '/registro?tipo=BRI',
  );
  expect(screen.queryByText(/Acceso para Brigada/)).toBeNull();
});

it('keeps form and username intact on credential error and separates /public-status recovery', async () => {
  let failStatus = true;
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === '/api/public-status') {
      if (failStatus) return new Response('error', { status: 503 });
      return Response.json(okStatus);
    }
    if (url === '/api/login') {
      return Response.json({ error: 'Usuario o contraseña incorrectos.' }, { status: 401 });
    }
    return new Response('{}', { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);

  render(<Login onLogin={async () => {}} search="" />);

  expect(await screen.findByText(/No pudimos cargar el acceso/)).toBeTruthy();
  expect(screen.queryByLabelText('Contraseña')).toBeNull();

  failStatus = false;
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

  const userInput = (await screen.findByLabelText('Usuario')) as HTMLInputElement;
  const passInput = screen.getByLabelText('Contraseña') as HTMLInputElement;
  fireEvent.change(userInput, { target: { value: 'brigada.sur' } });
  fireEvent.change(passInput, { target: { value: 'incorrecta' } });

  await act(async () => {
    fireEvent.submit(passInput.closest('form')!);
  });

  expect(await screen.findByText('Usuario o contraseña incorrectos.')).toBeTruthy();
  // Form and entered username stay intact on credential failure
  expect((screen.getByLabelText('Usuario') as HTMLInputElement).value).toBe('brigada.sur');

  // Typing clears previous submit error
  fireEvent.change(passInput, { target: { value: 'nueva' } });
  expect(screen.queryByText('Usuario o contraseña incorrectos.')).toBeNull();
});
