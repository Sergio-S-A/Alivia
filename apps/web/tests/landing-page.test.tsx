// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import LandingPage from '../src/landing/LandingPage';
import { configureNavigation } from '../src/ui';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  configureNavigation((path, replace) => {
    window.history[replace ? 'replaceState' : 'pushState']({}, '', path);
  });
});

it('presents what Alivia is, how it works, who it is for, who we are, and clear actions', () => {
  render(<LandingPage />);

  expect(
    screen.getByRole('heading', { level: 1, name: /La ayuda encuentra su camino/i }),
  ).toBeTruthy();
  expect(screen.getByRole('heading', { name: /Llegó toda el agua/i })).toBeTruthy();
  expect(screen.getByRole('heading', { name: /Quieres participar/i })).toBeTruthy();
  expect(screen.getByRole('heading', { name: /Hecha en Piura/i })).toBeTruthy();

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
  expect(
    screen.getByRole('link', { name: /Ver solicitudes sin código/i }).getAttribute('href'),
  ).toBe('/rastrear');
  expect(screen.getByRole('link', { name: /Registro de movimientos/i }).getAttribute('href')).toBe(
    '/movimientos',
  );

  expect(screen.getByRole('textbox', { name: 'Código de seguimiento' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Rastrear ayuda' })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Solicitar acceso' }).getAttribute('href')).toBe(
    '/registro',
  );
  expect(screen.getByRole('link', { name: 'Iniciar sesión' }).getAttribute('href')).toBe('/login');
  expect(screen.getByRole('link', { name: 'contacto@alivia-peru.com' }).getAttribute('href')).toBe(
    'mailto:contacto@alivia-peru.com',
  );
  expect(screen.getByRole('link', { name: 'Instagram' }).getAttribute('href')).toBe(
    'https://www.instagram.com/aliviaperu.oficial/',
  );
  expect(screen.getByRole('link', { name: 'Facebook' }).getAttribute('href')).toBe(
    'https://www.facebook.com/aliviaperu.oficial',
  );
  expect(screen.getByRole('link', { name: 'TikTok' }).getAttribute('href')).toBe(
    'https://www.tiktok.com/@aliva.per',
  );
  expect(screen.getByRole('button', { name: 'Aviso de privacidad' })).toBeTruthy();
  expect(screen.getByText('Ejemplo ilustrativo')).toBeTruthy();
  expect(screen.getByText(/envía 50 botellas/)).toBeTruthy();
  expect(screen.getByText(/recibió 40/)).toBeTruthy();
  expect(screen.getByText(/Faltaron 10 botellas/)).toBeTruthy();
  expect(screen.getByText(/la entrega fue parcial/)).toBeTruthy();
  expect(screen.getByText(/No somos una ONG/)).toBeTruthy();
  expect(screen.getByText(/no garantiza una entrega/i)).toBeTruthy();
  expect(screen.getByRole('link', { name: /Ingresar como comunidad/i }).getAttribute('href')).toBe(
    '/login?acceso=comunidad',
  );
  expect(screen.getByRole('link', { name: /Ingresar como ONG/i }).getAttribute('href')).toBe(
    '/login?acceso=aporte',
  );
  expect(screen.getByRole('link', { name: /Ingresar como brigada/i }).getAttribute('href')).toBe(
    '/login?acceso=traslado',
  );
  expect(screen.getByText(/¿Qué pasa si llega menos de lo acordado\?/i)).toBeTruthy();
  expect(screen.getByText(/¿Qué pasa si se va la señal\?/i)).toBeTruthy();
});

it('does not request or show public activity on the landing page', () => {
  const fetchSummary = vi.fn(async () =>
    Response.json({ totals: { requestsTotal: 2, unitsCommitted: 6, transactionsTotal: 7 } }),
  );
  vi.stubGlobal('fetch', fetchSummary);

  render(<LandingPage />);

  expect(fetchSummary).not.toHaveBeenCalled();
  expect(screen.queryByText('Actividad pública registrada')).toBeNull();
  expect(screen.queryByText('Unidades comprometidas')).toBeNull();
  expect(screen.getByText('Ejemplo ilustrativo')).toBeTruthy();
  expect(screen.queryByRole('link', { name: /Ver ejemplo/i })).toBeNull();
});

it.each([
  [' alv-7k9m2p ', '/rastrear/ALV-7K9M2P'],
  [' env-7k9m2p ', '/rastrear/ENV-7K9M2P'],
  ['  ', '/rastrear'],
  [' x/y? ', '/rastrear/X%2FY%3F'],
])('navigates from %s to %s using the tracking form', (code, path) => {
  const go = vi.fn();
  configureNavigation(go);

  render(<LandingPage />);

  const input = screen.getByLabelText('Código de seguimiento');
  fireEvent.change(input, { target: { value: code } });
  fireEvent.submit(input.closest('form')!);

  expect(go).toHaveBeenCalledWith(path, false);
});

it('keeps tracking, the illustration and the offline FAQ available', () => {
  render(<LandingPage />);
  expect(screen.getByRole('button', { name: 'Rastrear ayuda' })).toBeTruthy();
  expect(screen.getByText('Ejemplo ilustrativo')).toBeTruthy();
  const faq = screen.getByText('¿Qué pasa si se va la señal?');
  fireEvent.click(faq);
  expect(faq.closest('details')?.open).toBe(true);
  expect(screen.getByText(/necesitas recuperar la conexión/)).toBeTruthy();
});

it('marks the current example step in either direction on small screens', () => {
  let mobile = true;
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return mobile;
    },
  }));
  let frame: FrameRequestCallback;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frame = cb;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  render(<LandingPage />);
  const items = Array.from(
    screen.getByRole('region', { name: /Llegó toda el agua/ }).querySelectorAll('li'),
  );
  vi.stubGlobal('innerHeight', 800);
  let firstTop = 800;
  const offsets = [0, 130, 210, 360];
  items.forEach((item, i) => {
    vi.spyOn(item.querySelector('.lp-stop')!, 'getBoundingClientRect').mockImplementation(() =>
      DOMRect.fromRect({ y: firstTop + offsets[i], height: 40 }),
    );
  });
  function scrollToTop(top: number) {
    firstTop = top;
    fireEvent.scroll(window);
    act(() => frame(0));
    return items.findIndex((item) => item.hasAttribute('aria-current'));
  }
  // A 40px marker is centered at the 440px reading line when its top reaches 420px.
  expect(scrollToTop(421)).toBe(-1);
  expect(scrollToTop(420)).toBe(0);
  expect(scrollToTop(355)).toBe(0);
  expect(parseFloat(items[0].style.getPropertyValue('--lp-fill'))).toBeCloseTo(50, 0);
  for (const [top, index] of [
    [291, 0],
    [290, 1],
    [211, 1],
    [210, 2],
    [61, 2],
    [60, 3],
    [61, 2],
    [211, 1],
    [291, 0],
    [-270, 3],
    [355, 0],
  ]) {
    expect(scrollToTop(top)).toBe(index);
    expect(items.filter((item) => item.classList.contains('lp-past'))).toHaveLength(index);
  }
  expect(parseFloat(items[0].style.getPropertyValue('--lp-fill'))).toBeCloseTo(50, 0);
  expect(items[1].style.getPropertyValue('--lp-fill')).toBe('0%');
  expect(scrollToTop(421)).toBe(-1);
  mobile = false;
  fireEvent.resize(window);
  act(() => frame(0));
  expect(items.some((item) => item.hasAttribute('aria-current'))).toBe(false);
  expect(screen.getByText(/Faltaron 10 botellas/)).toBeTruthy();
});

it('carries the same active step across a horizontal row and back as the page scrolls', () => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('min-width: 64rem') }));
  vi.stubGlobal('innerHeight', 800);
  let frame: FrameRequestCallback;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frame = cb;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  render(<LandingPage />);
  const panel = screen.getByRole('region', { name: /Llegó toda el agua/ });
  const stages = Array.from(panel.querySelectorAll('li'));
  const main = screen.getByRole('main');
  main.style.top = '120px';
  let top = 121;
  // The row stays in place while its containing track keeps scrolling.
  vi.spyOn(main.parentElement!, 'getBoundingClientRect').mockImplementation(() =>
    DOMRect.fromRect({ y: top, height: 1172 }),
  );
  vi.spyOn(main, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ y: 120, height: 500 }),
  );
  for (const [position, active] of [
    [121, -1],
    [120, 0],
    [-71, 0],
    [-72, 1],
    [-168, 1],
    [-264, 2],
    [-456, 3],
    [-551, 3],
    [-455, 2],
    [-168, 1],
    [121, -1],
  ]) {
    top = position;
    fireEvent.scroll(window);
    act(() => frame(0));
    expect(stages.findIndex((stage) => stage.hasAttribute('aria-current'))).toBe(active);
    expect(stages.filter((stage) => stage.classList.contains('lp-past'))).toHaveLength(
      Math.max(0, active),
    );
    if (top === -168) {
      const fill = stages.map((stage) => parseFloat(stage.style.getPropertyValue('--lp-fill')));
      expect(fill[0]).toBe(100);
      expect(fill[1]).toBeCloseTo(50);
      expect(fill[2]).toBe(0);
    }
  }
});

it('renders a clickable mailto link in the privacy notice when contact is an email address', () => {
  vi.stubEnv('VITE_PRIVACY_CONTACT', 'privacidad@alivia-peru.com');
  render(<LandingPage />);

  const link = screen.getByRole('link', { name: 'privacidad@alivia-peru.com', hidden: true });
  expect(link.getAttribute('href')).toBe('mailto:privacidad@alivia-peru.com');
  expect(link.classList.contains('privacy-mailto')).toBe(true);
});
