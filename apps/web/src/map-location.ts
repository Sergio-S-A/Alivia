import type { Point } from './types';

export interface DeviceLocation {
  position: Point;
  accuracy: number;
  capturedAt: number;
}

export function isMapPosition(value: unknown): value is Point {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every(Number.isFinite) &&
    Math.abs(value[0]) <= 90 &&
    Math.abs(value[1]) <= 180
  );
}

export function locationErrorMessage(error: { code?: number; name?: string }): string {
  if (error.code === 1 || error.name === 'SecurityError')
    return 'Permiso de ubicación denegado. Puedes habilitarlo en el navegador; el mapa sigue disponible.';
  if (error.code === 3)
    return 'La ubicación tardó demasiado. Puedes reintentar; el mapa sigue disponible.';
  return 'No se pudo obtener tu ubicación. Revisa la localización del dispositivo o reintenta; el mapa sigue disponible.';
}

export function requestCurrentLocation(
  geolocation: Pick<Geolocation, 'getCurrentPosition'> | undefined,
  secure: boolean,
  signal: AbortSignal,
): Promise<DeviceLocation> {
  if (!secure)
    return Promise.reject(
      new Error('Tu ubicación requiere HTTPS o localhost. El mapa sigue disponible.'),
    );
  if (!geolocation)
    return Promise.reject(
      new Error('Este navegador no ofrece geolocalización. El mapa sigue disponible.'),
    );
  if (signal.aborted) return Promise.reject(new DOMException('Solicitud cancelada.', 'AbortError'));

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error, location?: DeviceLocation) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      signal.removeEventListener('abort', cancel);
      if (error) reject(error);
      else resolve(location!);
    };
    const cancel = () => finish(new DOMException('Solicitud cancelada.', 'AbortError'));
    const timeout = setTimeout(() => finish(new Error(locationErrorMessage({ code: 3 }))), 15000);
    signal.addEventListener('abort', cancel, { once: true });
    try {
      geolocation.getCurrentPosition(
        (result) => {
          const position: Point = [result.coords.latitude, result.coords.longitude];
          if (
            !isMapPosition(position) ||
            !Number.isFinite(result.coords.accuracy) ||
            result.coords.accuracy < 0
          ) {
            finish(new Error(locationErrorMessage({ code: 2 })));
            return;
          }
          finish(undefined, {
            position,
            accuracy: result.coords.accuracy,
            capturedAt: result.timestamp,
          });
        },
        (error) => finish(new Error(locationErrorMessage(error))),
        { enableHighAccuracy: false, timeout: 12000, maximumAge: 0 },
      );
    } catch (error) {
      finish(new Error(locationErrorMessage(error as { name?: string })));
    }
  });
}
