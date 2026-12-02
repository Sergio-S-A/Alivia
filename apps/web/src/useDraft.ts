import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import {
  draftStorageKey,
  hasPendingDraft,
  readStoredDraft,
  retireStoredDraft,
} from './draft-storage';
import { operationalStorage } from './operational-storage';

type LegacyDraft<T> = { legacyKey: string; accepts: (value: T) => boolean };
type DraftState<T> = {
  key: string;
  value: T;
  restored: boolean;
  dirty: boolean;
  savedAt: string | null;
  warning: string;
  raw?: string;
  cleanup?: { source: string; raw: string; migrate?: boolean };
};

function parseSavedAt(raw?: string): string | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { savedAt?: unknown };
    return typeof parsed?.savedAt === 'string' ? parsed.savedAt : null;
  } catch {
    return null;
  }
}

function restoreDraft<T>(
  userId: string,
  key: string,
  initial: T,
  legacy?: LegacyDraft<T>,
): DraftState<T> {
  const storageKey = draftStorageKey(key);
  const empty: DraftState<T> = {
    key: storageKey,
    value: initial,
    restored: false,
    dirty: false,
    savedAt: null,
    warning: '',
  };
  if (typeof window === 'undefined') return empty;
  try {
    const storage = operationalStorage;
    const saved = readStoredDraft<T>(storage, userId, storageKey);
    if (saved.status === 'ready')
      return {
        ...empty,
        value: saved.value,
        raw: saved.raw,
        savedAt: parseSavedAt(saved.raw),
        restored: true,
        dirty: true,
      };
    if (saved.status === 'unreadable')
      return { ...empty, warning: 'No se pudo abrir el borrador guardado en este dispositivo.' };
    if (saved.status === 'expired')
      return {
        ...empty,
        warning: 'El borrador caducó tras siete días sin cambios. Puedes iniciar uno nuevo.',
        cleanup: { source: storageKey, raw: saved.raw },
      };
    if (legacy && legacy.legacyKey.startsWith(userId + ':') && legacy.legacyKey !== key) {
      const source = draftStorageKey(legacy.legacyKey);
      const previous = readStoredDraft<T>(storage, userId, source);
      if (
        (previous.status === 'ready' || previous.status === 'expired') &&
        !previous.protected &&
        legacy.accepts(previous.value)
      ) {
        if (previous.status === 'expired')
          return {
            ...empty,
            warning:
              'El borrador anterior caducó tras siete días sin cambios. Puedes iniciar uno nuevo.',
            cleanup: { source, raw: previous.raw },
          };
        return {
          ...empty,
          value: previous.value,
          raw: previous.raw,
          savedAt: parseSavedAt(previous.raw),
          restored: true,
          dirty: true,
          cleanup: { source, raw: previous.raw, migrate: true },
        };
      }
    }
    return empty;
  } catch {
    return { ...empty, warning: 'Este dispositivo no permite abrir borradores guardados.' };
  }
}

export function useDraft<T>(
  key: string,
  initial: T,
  legacy?: LegacyDraft<T>,
): [
  T,
  Dispatch<SetStateAction<T>>,
  () => void,
  string,
  {
    restored: boolean;
    dirty: boolean;
    savedAt: string | null;
    saveNow: () => void;
    discard: () => void;
    storageKeys: string[];
  },
] {
  const storageKey = draftStorageKey(key),
    userId = key.split(':', 1)[0];
  const [saved, setSaved] = useState(() => restoreDraft(userId, key, initial, legacy));
  // The previous form's state must never be shown under a different key.
  const current = saved.key === storageKey ? saved : restoreDraft(userId, key, initial, legacy);
  if (current !== saved) setSaved(current);
  const latest = useRef(current);
  useLayoutEffect(() => {
    latest.current = current;
  }, [current]);
  const getCurrent = () => (latest.current.key === storageKey ? latest.current : current);

  useEffect(() => {
    const cleanup = current.cleanup;
    if (!cleanup) return;
    try {
      retireStoredDraft(
        operationalStorage,
        userId,
        cleanup.source,
        cleanup.raw,
        cleanup.migrate ? storageKey : undefined,
      );
    } catch {
      /* Keep the original when a copy or cleanup cannot complete. */
    }
  }, [current.cleanup, storageKey, userId]);

  function change(entry: DraftState<T>) {
    latest.current = entry;
    setSaved(entry);
  }
  function persist(value: T, previous: DraftState<T>) {
    let warning = '',
      raw = previous.raw,
      savedAt = previous.savedAt;
    try {
      const storage = operationalStorage;
      if (hasPendingDraft(storage, userId, storageKey))
        warning = 'Comprueba el envío pendiente antes de volver a guardar este borrador.';
      else {
        const timestamp = new Date().toISOString();
        const serialized = JSON.stringify({ value, savedAt: timestamp });
        storage.setItem(storageKey, serialized);
        raw = serialized;
        savedAt = timestamp;
      }
    } catch {
      warning =
        'No se pudo guardar el borrador en este dispositivo. Mantén la pantalla abierta hasta confirmar.';
    }
    change({ ...previous, value, raw, savedAt, warning, restored: false, dirty: true });
  }
  const update: Dispatch<SetStateAction<T>> = (next) => {
    const previous = getCurrent();
    const value = next instanceof Function ? next(previous.value) : next;
    persist(value, previous);
  };
  const saveNow = () => {
    const previous = getCurrent();
    persist(previous.value, previous);
  };
  const cleanup = current.cleanup;
  const storageKeys = cleanup?.migrate ? [storageKey, cleanup.source] : [storageKey];
  function finish(discard: boolean) {
    const previous = getCurrent();
    let warning = '';
    try {
      const storage = operationalStorage;
      if (storageKeys.some((key) => hasPendingDraft(storage, userId, key))) {
        change({
          ...previous,
          warning: 'Comprueba el envío pendiente antes de retirar este borrador.',
        });
        return;
      }
      if (cleanup?.migrate) retireStoredDraft(storage, userId, cleanup.source, cleanup.raw);
      if (storage.getItem(storageKey) === previous.raw) storage.removeItem(storageKey);
    } catch {
      warning = 'No se pudo retirar el borrador de este dispositivo.';
    }
    change({
      key: storageKey,
      value: discard ? initial : previous.value,
      warning,
      savedAt: null,
      restored: false,
      dirty: false,
    });
  }
  const clear = () => finish(false);
  const discard = () => finish(true);
  return [
    current.value,
    update,
    clear,
    current.warning,
    {
      restored: current.restored,
      dirty: current.dirty,
      savedAt: current.savedAt,
      saveNow,
      discard,
      storageKeys,
    },
  ];
}
