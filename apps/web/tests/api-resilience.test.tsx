// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, post } from '../src/api';

describe('api.ts resiliencia ante micro-cortes de despliegue', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('reintenta una vez de forma silenciosa en GET ante 502 HTML del proxy y resuelve bien', async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response('<html>502 Bad Gateway</html>', {
          status: 502,
          headers: { 'Content-Type': 'text/html' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ unreadCount: 3 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    const pending = api<{ unreadCount: number }>('/notifications/summary');
    await vi.advanceTimersByTimeAsync(600);
    const data = await pending;

    expect(data).toEqual({ unreadCount: 3 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('no reintenta POST ante 502 y entrega mensaje claro conservando el formulario', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response('<html>502 Bad Gateway</html>', {
        status: 502,
        headers: { 'Content-Type': 'text/html' },
      }),
    );

    await expect(post('/register', { username: 'test_user' })).rejects.toMatchObject({
      status: 502,
      message: expect.stringMatching(/actualización breve/i),
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('preserva mensajes JSON explícitos del backend en 503 sin reintentar', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ error: 'Hay varias descargas en curso. Espera unos segundos.' }),
        {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        },
      ),
    );

    let caught: unknown;
    try {
      await api('/public/transactions?format=pdf');
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ApiError);
    expect((caught as ApiError).status).toBe(503);
    expect((caught as ApiError).message).toBe(
      'Hay varias descargas en curso. Espera unos segundos.',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('tras agotar el reintento GET ante 503 de pasarela devuelve mensaje claro de actualización', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('Service Unavailable', { status: 503 }))
      .mockResolvedValueOnce(new Response('Service Unavailable', { status: 503 }));

    const pending = api('/public-status').catch((err: unknown) => err);
    await vi.advanceTimersByTimeAsync(600);
    const caught = await pending;

    expect(caught).toBeInstanceOf(ApiError);
    expect((caught as ApiError).status).toBe(503);
    expect((caught as ApiError).message).toMatch(/actualización breve/i);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
