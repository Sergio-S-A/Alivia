export interface CommandContext {
  workspace: string;
  emergency?: string;
  screen?: string;
}
export interface PendingCommand {
  key: string;
  type: string;
  createdAt: string;
  context?: CommandContext;
  draftKeys?: string[];
  fingerprint?: string;
  signature?: string;
  payload?: unknown;
  stored?: boolean;
}
export interface CommandStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
const keyFor = (userId: string, operationId?: string) =>
  `alivia:pending-command:${userId}${operationId ? ':' + operationId : ''}`;
const retryAge = 7 * 24 * 60 * 60_000;

let browserStorage: CommandStorage | undefined;
export function configureCommandStorage(storage: CommandStorage) {
  browserStorage = storage;
}
export function commandStorage(): CommandStorage | null {
  if (browserStorage) return browserStorage;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readPending(
  storage: CommandStorage | null,
  userId: string,
  operationId?: string,
): PendingCommand | null {
  if (!storage) return null;
  let value;
  try {
    value = storage.getItem(keyFor(userId, operationId));
  } catch {
    return null;
  }
  if (!value) return null;
  const pending = JSON.parse(value) as PendingCommand;
  if (
    !pending ||
    !/^[a-zA-Z0-9-]{8,100}$/.test(pending.key) ||
    typeof pending.type !== 'string' ||
    !Number.isFinite(Date.parse(pending.createdAt)) ||
    !(
      (typeof pending.fingerprint === 'string' && /^[a-f0-9]{64}$/.test(pending.fingerprint)) ||
      pending.signature === JSON.stringify({ type: pending.type, payload: pending.payload })
    )
  )
    throw new Error(
      'No pudimos leer el envío guardado. Solicita revisión antes de registrarlo otra vez.',
    );
  return { ...pending, stored: true };
}

export function matchesCommandContext(pending: PendingCommand, context: CommandContext) {
  return (
    pending.context?.workspace === context.workspace &&
    pending.context.emergency === context.emergency
  );
}

export function canRetryCommand(pending: PendingCommand) {
  return Date.now() - Date.parse(pending.createdAt) < retryAge;
}

export async function prepareCommand(
  storage: CommandStorage | null,
  userId: string,
  type: string,
  payload: unknown,
  draftKeys: string[] = [],
  operationId?: string,
  context?: CommandContext,
  inMemory?: PendingCommand | null,
  persistPayload = false,
): Promise<PendingCommand> {
  const serialized = JSON.stringify({ type, payload });
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(serialized));
  const fingerprint = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  const previous = readPending(storage, userId, operationId) ?? inMemory;
  if (previous) {
    if (
      !(previous.fingerprint
        ? previous.fingerprint === fingerprint
        : previous.signature === serialized)
    )
      throw new Error('Comprueba el envío pendiente antes de iniciar otra operación.');
    if (context && !matchesCommandContext(previous, context))
      throw new Error('Vuelve al espacio y a la emergencia originales para reenviar la operación.');
    if (!canRetryCommand(previous))
      throw new Error('El envío pendiente requiere revisión por su antigüedad.');
  }
  const metadata = {
    key: previous?.key ?? crypto.randomUUID(),
    type,
    fingerprint,
    createdAt: previous?.createdAt ?? new Date().toISOString(),
    context: previous?.context ?? context,
    draftKeys: previous?.draftKeys ?? draftKeys,
  };
  let stored = false;
  if (storage)
    try {
      storage.setItem(
        keyFor(userId, operationId),
        JSON.stringify(persistPayload ? { ...metadata, payload } : metadata),
      );
      stored = true;
    } catch {
      /* The key remains available in this tab for online recovery. */
    }
  return { ...metadata, payload, stored };
}

export function clearPending(
  storage: CommandStorage | null,
  userId: string,
  operationId?: string,
  expectedKey?: string,
) {
  try {
    if (!storage || (expectedKey && readPending(storage, userId, operationId)?.key !== expectedKey))
      return;
    storage.removeItem(keyFor(userId, operationId));
  } catch {
    /* A confirmed result must remain confirmed even when storage fails. */
  }
}

export function completePending(
  storage: CommandStorage | null,
  userId: string,
  command: PendingCommand,
  operationId?: string,
) {
  if (storage)
    for (const key of command.draftKeys ?? []) {
      if (!key.startsWith(`alivia:draft:${userId}:`)) continue;
      try {
        const saved = storage.getItem(key);
        if (saved && Date.parse(JSON.parse(saved).savedAt) > Date.parse(command.createdAt))
          continue;
        storage.removeItem(key);
      } catch {
        /* Preserve unreadable or inaccessible drafts. */
      }
    }
  clearPending(storage, userId, operationId, command.key);
}

export function recoveredDestination(
  type: string,
  result: { id?: string },
  role: string,
): string | undefined {
  if (type === 'CREATE_REQUEST' && result.id && role === 'COM') return '/comuna/dashboard';
  if (type === 'COMMIT_SUPPORT' && result.id && role === 'ONG')
    return `/ong/asignaciones/${encodeURIComponent(result.id)}`;
  if (type === 'CLAIM_DELIVERY' && result.id && role === 'BRI')
    return `/brigada/despachos/${encodeURIComponent(result.id)}`;
  if (type === 'RECEIVE' && result.id && role === 'COM')
    return `/comuna/recepciones/${encodeURIComponent(result.id)}`;
  if ((type === 'ADD_STOCK' || type === 'ADD_STOCK_BATCH') && role === 'ONG')
    return '/ong/inventario';
}
