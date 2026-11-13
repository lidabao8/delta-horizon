/**
 * A small promise wrapper around IndexedDB. One database holds everything
 * the game keeps on the player's computer; each kind of record has a store.
 */

const DATABASE_NAME = 'delta-horizon';
const DATABASE_VERSION = 2;

export const DESIGN_STORE = 'designs';
export const GAME_STORE = 'games';
export const SAVE_STORE = 'saves';

let opening: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      for (const store of [DESIGN_STORE, GAME_STORE, SAVE_STORE]) {
        if (!database.objectStoreNames.contains(store)) database.createObjectStore(store, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open browser storage.'));
    request.onblocked = () => reject(new Error('Browser storage is in use by another tab of the game.'));
  });
  return opening;
}

function run<T>(store: string, mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDatabase().then(
    (database) =>
      new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(store, mode);
        const request = action(transaction.objectStore(store));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onerror = () => reject(transaction.error ?? new Error('A browser storage request failed.'));
        transaction.onabort = () => reject(transaction.error ?? new Error('A browser storage request was cancelled.'));
      }),
  );
}

export const getRecord = <T>(store: string, id: string): Promise<T | undefined> =>
  run<T | undefined>(store, 'readonly', (s) => s.get(id));

export const getAllRecords = <T>(store: string): Promise<T[]> => run<T[]>(store, 'readonly', (s) => s.getAll());

export const putRecord = <T extends { readonly id: string }>(store: string, record: T): Promise<unknown> =>
  run(store, 'readwrite', (s) => s.put(record));

export const deleteRecord = (store: string, id: string): Promise<unknown> =>
  run(store, 'readwrite', (s) => s.delete(id));

/** Asks the browser not to clear the game's storage when space runs low. It may say no; that is not an error. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}
