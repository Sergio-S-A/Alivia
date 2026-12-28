// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import LandingPage from '../src/landing/LandingPage';
import { PlaceFields } from '../src/CommunityForms';
import {
  isConstrainedNetwork,
  syncNetworkDocumentFlag,
  type NetworkInfo,
} from '../src/network-profile';
import { cachedRead, clearReadCache, invalidateWorkspace, peekReadCache } from '../src/read-cache';

vi.mock('../src/LocationPicker', () => ({
  default: () => <div data-testid="mock-location-picker">Mapa cargado</div>,
}));

function setConnection(connection: NetworkInfo | undefined) {
  Object.defineProperty(navigator, 'connection', {
    configurable: true,
    value: connection,
  });
}

afterEach(() => {
  cleanup();
  clearReadCache();
  sessionStorage.clear();
  setConnection(undefined);
  delete document.documentElement.dataset.saveData;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('modo ahorro 2G / Save-Data y SWR persistente de sesión (Fase 2)', () => {
  it('activa data-save-data en html solo en 2g, slow-2g o saveData para omitir la fuente web', () => {
    setConnection({ effectiveType: '4g', saveData: false });
    syncNetworkDocumentFlag();
    expect(isConstrainedNetwork()).toBe(false);
    expect(document.documentElement.dataset.saveData).toBeUndefined();

    setConnection({ effectiveType: '2g', saveData: false });
    syncNetworkDocumentFlag();
    expect(isConstrainedNetwork()).toBe(true);
    expect(document.documentElement.dataset.saveData).toBe('1');

    setConnection({ effectiveType: '4g', saveData: true });
    syncNetworkDocumentFlag();
    expect(document.documentElement.dataset.saveData).toBe('1');
  });

  it('portada omite la imagen hero en conexión 2g o saveData conservando búsqueda y accesos', () => {
    setConnection({ effectiveType: '2g', saveData: false });
    render(<LandingPage />);

    expect(document.querySelector('img.lp-panorama')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 })).toBeTruthy();
    expect(screen.getByLabelText('Código de seguimiento')).toBeTruthy();
  });

  it('PlaceFields colapsa el mapa en 2g pero mantiene GPS directo y apertura bajo demanda', async () => {
    setConnection({ effectiveType: 'slow-2g', saveData: false });
    render(
      <PlaceFields
        alwaysVisible
        value={{ latitude: '', longitude: '', reference: '', locationConfirmed: false }}
        onChange={() => {}}
        map={{ tileUrl: '', attribution: '' }}
      />,
    );

    expect(screen.queryByTestId('mock-location-picker')).toBeNull();
    expect(screen.getByRole('button', { name: /Usar mi ubicación/ })).toBeTruthy();
    const openMap = screen.getByRole('button', { name: 'Seleccionar en el mapa' });
    fireEvent.click(openMap);
    expect(await screen.findByTestId('mock-location-picker')).toBeTruthy();
  });

  it('read-cache hidrata snapshot y ETag desde sessionStorage tras recarga y lo borra en logout/mutación', async () => {
    const screenUrl = '/api/workspace?screen=%2Fcomuna%2Fdashboard';
    sessionStorage.setItem(
      `alivia:view:${screenUrl}`,
      JSON.stringify({
        value: { ok: true, requests: 3 },
        etag: '"etag-previo"',
        at: Date.now(),
      }),
    );

    expect(peekReadCache<{ ok: boolean; requests: number }>(screenUrl)).toEqual({
      ok: true,
      requests: 3,
    });

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      expect(headers['If-None-Match']).toBe('"etag-previo"');
      return new Response(null, { status: 304 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const validated = await cachedRead<{ ok: boolean; requests: number }>(screenUrl);
    expect(validated).toEqual({ ok: true, requests: 3 });

    invalidateWorkspace();
    expect(sessionStorage.getItem(`alivia:view:${screenUrl}`)).toBeNull();

    sessionStorage.setItem(
      `alivia:view:${screenUrl}`,
      JSON.stringify({ value: { ok: true }, etag: '"e2"', at: Date.now() }),
    );
    clearReadCache();
    expect(sessionStorage.getItem(`alivia:view:${screenUrl}`)).toBeNull();
  });
});
