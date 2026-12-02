import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { requestCurrentLocation, type DeviceLocation } from './map-location';

type LocationState = {
  location: DeviceLocation | null;
  locating: boolean;
  message: string;
  error: boolean;
  requestLocation: () => Promise<void>;
  clearLocation: () => void;
};
const LocationContext = createContext<LocationState | null>(null);

export function LocationProvider({ children, enabled }: { children: ReactNode; enabled: boolean }) {
  const [location, setLocation] = useState<DeviceLocation | null>(null),
    [locating, setLocating] = useState(false),
    [message, setMessage] = useState(''),
    [error, setError] = useState(false);
  const request = useRef<AbortController | null>(null);

  const requestLocation = useCallback(async () => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLocating(true);
    setError(false);
    setMessage('Obteniendo tu ubicación. Puedes seguir utilizando la plataforma.');
    try {
      const result = await requestCurrentLocation(
        navigator.geolocation,
        window.isSecureContext,
        controller.signal,
      );
      if (!controller.signal.aborted) {
        setLocation(result);
        setMessage(
          `Ubicación del dispositivo · precisión aproximada ${Math.round(result.accuracy)} m.`,
        );
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setError(true);
        setMessage((error as Error).message);
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setLocating(false);
      }
    }
  }, []);

  const clearLocation = useCallback(() => {
    request.current?.abort();
    request.current = null;
    setLocation(null);
    setLocating(false);
    setError(false);
    setMessage('Ubicación retirada de esta sesión.');
  }, []);

  useEffect(() => {
    return () => {
      request.current?.abort();
    };
  }, [enabled, requestLocation]);

  return (
    <LocationContext.Provider
      value={{ location, locating, message, error, requestLocation, clearLocation }}
    >
      {children}
    </LocationContext.Provider>
  );
}

export function useDeviceLocation() {
  const context = useContext(LocationContext);
  if (!context) throw new Error('El mapa debe estar dentro de la sesión autenticada.');
  return context;
}
export function useOptionalDeviceLocation() {
  return useContext(LocationContext);
}
