export const draftRetentionMs = 7 * 24 * 60 * 60 * 1000;
export const draftStorageKey = (key: string) => 'alivia:draft:' + key;
type LocalDraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;
type StoredDraft<T> = { value: T; raw: string };
type DraftRead<T> =
  | { status: 'empty' | 'unreadable' }
  | ({ status: 'ready' | 'expired'; protected: boolean } & StoredDraft<T>);

export function hasPendingDraft(storage: LocalDraftStorage, userId: string, key: string) {
  const prefix = 'alivia:pending-command:' + userId;
  for (let index = 0; index < storage.length; index++) {
    const candidate = storage.key(index);
    if (!candidate || (candidate !== prefix && !candidate.startsWith(prefix + ':'))) continue;
    const raw = storage.getItem(candidate);
    if (!raw) continue;
    try {
      const pending: { draftKeys?: string[] } | null = JSON.parse(raw);
      if (!pending || pending.draftKeys?.includes(key)) return true;
    } catch {
      return true;
    }
  }
  return false;
}

export function readStoredDraft<T>(
  storage: LocalDraftStorage,
  userId: string,
  key: string,
  now = Date.now(),
): DraftRead<T> {
  const raw = storage.getItem(key);
  if (raw === null) return { status: 'empty' };
  try {
    const parsed = JSON.parse(raw) as { value: T; savedAt: string };
    if (!parsed || !Object.hasOwn(parsed, 'value') || typeof parsed.savedAt !== 'string')
      return { status: 'unreadable' };
    const savedAt = Date.parse(parsed.savedAt);
    if (!Number.isFinite(savedAt)) return { status: 'unreadable' };
    const protectedDraft = hasPendingDraft(storage, userId, key);
    return {
      status: !protectedDraft && now - savedAt >= draftRetentionMs ? 'expired' : 'ready',
      value: parsed.value,
      raw,
      protected: protectedDraft,
    };
  } catch {
    return { status: 'unreadable' };
  }
}

export function retireStoredDraft(
  storage: LocalDraftStorage,
  userId: string,
  source: string,
  raw: string,
  destination?: string,
) {
  if (storage.getItem(source) !== raw || hasPendingDraft(storage, userId, source)) return;
  if (destination) {
    if (storage.getItem(destination) !== null) return;
    storage.setItem(destination, raw);
  }
  storage.removeItem(source);
}
