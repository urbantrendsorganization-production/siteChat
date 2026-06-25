/**
 * Visitor keypair persistence in IndexedDB, scoped to the site origin.
 *
 * The secret key lives here and only here on the client — it is never sent to
 * the server (the server only ever receives the public key). IndexedDB is used
 * per the Crypto Spec; the browser already scopes it to the origin.
 */
import type { KeyPair } from "./crypto";

const DB_NAME = "sitechat";
const STORE = "keys";
const KEYPAIR_KEY = "visitor-keypair";
const VISITOR_ID_KEY = "visitor-id";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function tx<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const request = run(db.transaction(STORE, mode).objectStore(STORE));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      }),
  );
}

export async function loadKeyPair(): Promise<KeyPair | null> {
  const value = await tx<KeyPair | undefined>("readonly", (store) =>
    store.get(KEYPAIR_KEY),
  );
  return value ?? null;
}

export async function saveKeyPair(keyPair: KeyPair): Promise<void> {
  await tx("readwrite", (store) => store.put(keyPair, KEYPAIR_KEY));
}

export async function loadVisitorId(): Promise<string | null> {
  const value = await tx<string | undefined>("readonly", (store) =>
    store.get(VISITOR_ID_KEY),
  );
  return value ?? null;
}

export async function saveVisitorId(visitorId: string): Promise<void> {
  await tx("readwrite", (store) => store.put(visitorId, VISITOR_ID_KEY));
}
