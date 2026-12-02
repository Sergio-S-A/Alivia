type Entry = { key: string; value: string };
type SyncMessage =
  | { kind: 'set'; key: string; value: string }
  | { kind: 'remove'; key: string }
  | { kind: 'clearAccount'; user: string };

const records = new Map<string, string>();
const storeName = 'operacion';
const supported = (key: string) =>
  key.startsWith('alivia:draft:') || key.startsWith('alivia:pending-command:');
let database: IDBDatabase | undefined;
let previousStorage: Storage | undefined;
let channel: BroadcastChannel | undefined;
let writes = Promise.resolve();

function entryTimestamp(raw: string): number {
  try {
    const parsed = JSON.parse(raw) as { savedAt?: unknown; createdAt?: unknown };
    const stamp = typeof parsed?.savedAt === 'string' ? parsed.savedAt : parsed?.createdAt;
    return typeof stamp === 'string' && Number.isFinite(Date.parse(stamp)) ? Date.parse(stamp) : 0;
  } catch {
    return 0;
  }
}

function belongsToUser(key: string, user: string) {
  const draft = 'alivia:draft:' + user + ':';
  const pending = 'alivia:pending-command:' + user;
  return key.startsWith(draft) || key === pending || key.startsWith(pending + ':');
}

function broadcast(message: SyncMessage) {
  try {
    channel?.postMessage(message);
  } catch {
    /* Optional cross-tab sync. */
  }
}

function setupChannel() {
  if (channel || typeof BroadcastChannel === 'undefined') return;
  try {
    channel = new BroadcastChannel('alivia-operacion');
    channel.onmessage = (event: MessageEvent<SyncMessage>) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.kind === 'set' && supported(msg.key)) records.set(msg.key, msg.value);
      else if (msg.kind === 'remove') records.delete(msg.key);
      else if (msg.kind === 'clearAccount') {
        for (const key of records.keys()) if (belongsToUser(key, msg.user)) records.delete(key);
      }
    };
  } catch {
    channel = undefined;
  }
}

function persist(work: (store: IDBObjectStore) => void) {
  if (!database) return Promise.resolve();
  const connected = database;
  return new Promise<void>((resolve, reject) => {
    try {
      const tx = connected.transaction(storeName, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
      work(tx.objectStore(storeName));
    } catch (error) {
      reject(error);
    }
  });
}

function schedule(work: (store: IDBObjectStore) => void, fallback: () => void) {
  writes = writes
    .then(() => persist(work))
    .catch(() => {
      try {
        fallback();
      } catch {
        /* The in-memory record remains available in the current tab. */
      }
    });
}

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    let settled = false;
    const request = indexedDB.open('alivia-operacion', 1);
    const timeout = window.setTimeout(() => {
      settled = true;
      reject(new Error('Almacenamiento local no disponible.'));
    }, 1200);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName, { keyPath: 'key' });
    request.onerror = () => {
      clearTimeout(timeout);
      if (!settled) {
        settled = true;
        reject(request.error);
      }
    };
    request.onblocked = () => {
      clearTimeout(timeout);
      if (!settled) {
        settled = true;
        reject(new Error('Almacenamiento local ocupado.'));
      }
    };
    request.onsuccess = () => {
      clearTimeout(timeout);
      if (settled) {
        request.result.close();
        return;
      }
      settled = true;
      resolve(request.result);
    };
  });
}

export const operationalStorage = {
  get length() {
    return records.size;
  },
  key(index: number) {
    return [...records.keys()][index] ?? null;
  },
  getItem(key: string) {
    return records.get(key) ?? null;
  },
  setItem(key: string, value: string) {
    if (!supported(key)) throw new Error('Clave operativa inválida.');
    records.set(key, value);
    broadcast({ kind: 'set', key, value });
    if (database)
      schedule(
        (store) => store.put({ key, value }),
        () => previousStorage?.setItem(key, value),
      );
    else if (previousStorage) previousStorage.setItem(key, value);
    else throw new Error('Almacenamiento persistente no disponible en este dispositivo.');
  },
  removeItem(key: string) {
    records.delete(key);
    broadcast({ kind: 'remove', key });
    try {
      previousStorage?.removeItem(key);
    } catch {
      /* Ignore storage removal errors. */
    }
    if (database)
      schedule(
        (store) => store.delete(key),
        () => {},
      );
  },
};

export async function initializeOperationalStorage() {
  setupChannel();
  const old: Entry[] = [];
  try {
    previousStorage = window.localStorage;
    for (let i = 0; i < previousStorage.length; i++) {
      const key = previousStorage.key(i);
      const value = key && previousStorage.getItem(key);
      if (key && value !== null && supported(key)) {
        old.push({ key, value });
        records.set(key, value);
      }
    }
  } catch {
    previousStorage = undefined;
  }
  if (typeof indexedDB === 'undefined') return;
  try {
    database = await openDatabase();
    const connected = database;
    const stored = await new Promise<Entry[]>((resolve, reject) => {
      const request = connected.transaction(storeName, 'readonly').objectStore(storeName).getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const indexedByKey = new Map(stored.map((entry) => [entry.key, entry.value]));
    const toMigrate: Entry[] = [];
    for (const { key, value } of stored) if (supported(key)) records.set(key, value);
    for (const entry of old) {
      const existing = indexedByKey.get(entry.key);
      if (existing === undefined || entryTimestamp(entry.value) >= entryTimestamp(existing)) {
        records.set(entry.key, entry.value);
        toMigrate.push(entry);
      }
    }
    if (toMigrate.length) {
      await persist((store) => {
        for (const entry of toMigrate) store.put(entry);
      });
    }
    for (const { key, value } of old)
      if (previousStorage?.getItem(key) === value) previousStorage.removeItem(key);
  } catch {
    database?.close();
    database = undefined;
  }
}

export function flushOperationalStorage() {
  return writes;
}

export async function clearOperationalAccount(user: string) {
  for (const key of records.keys()) if (belongsToUser(key, user)) records.delete(key);
  broadcast({ kind: 'clearAccount', user });
  if (previousStorage) {
    for (let i = previousStorage.length - 1; i >= 0; i--) {
      const key = previousStorage.key(i);
      if (key && belongsToUser(key, user)) previousStorage.removeItem(key);
    }
  }
  await writes;
  await persist((store) => {
    const request = store.openKeyCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      if (typeof cursor.key === 'string' && belongsToUser(cursor.key, user))
        store.delete(cursor.key);
      cursor.continue();
    };
  });
}
