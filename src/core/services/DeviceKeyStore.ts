// services/DeviceKeyStore.ts — this browser's own key for a wallet with a pass-phrase (see KeyVault).
//
// The key is made here with WebCrypto as non-extractable and kept in IndexedDB, in its own database
// (not the cache, which may be cleared to free space). Nothing outside this browser profile can use
// it. It is one of two keys that open the wallet day to day with the PIN; when it is gone (site data
// cleared), the pass-phrase opens the wallet and a new key is made.
//
// Some browsers can't keep a key here (no IndexedDB in some private modes and in-app browsers, or a
// key that doesn't come back usable): `create` then gives null and the wallet is kept without one.

/** IndexedDB can't be opened right now: the key may still be there, nothing should be changed. */
export class DeviceKeyStoreUnavailableError extends Error {
    constructor(cause?: unknown) {
        super('device key store unavailable');
        this.name = 'DeviceKeyStoreUnavailableError';
        if (cause !== undefined) (this as { cause?: unknown }).cause = cause;
    }
}

export interface DeviceKeyStore {
    /** The key kept for wallet `id`, or null when there is none. Rejects with
     *  DeviceKeyStoreUnavailableError when the store can't be read. */
    get(id: string): Promise<CryptoKey | null>;
    /** Make and keep a new key for wallet `id` (replacing any), checked by reading it back and
     *  using it. Null when this browser can't keep one. */
    create(id: string): Promise<CryptoKey | null>;
    /** Drop the keys of every wallet but `id` (null: all of them). Never rejects. */
    keepOnly(id: string | null): Promise<void>;
}

const DB_NAME = 'cold-wallet-keys';
const STORE = 'device';

function newKey(): Promise<CryptoKey> {
    return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']) as Promise<CryptoKey>;
}

/** A key that came back from storage must still work: encrypt and decrypt a few bytes with it. */
async function works(key: CryptoKey): Promise<boolean> {
    try {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const probe = crypto.getRandomValues(new Uint8Array(16));
        const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, probe);
        const back = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct));
        return back.length === probe.length && back.every((b, i) => b === probe[i]);
    } catch {
        return false;
    }
}

// A connection is opened for each call and closed after it: calls are rare (unlock, PIN or
// pass-phrase changes), and a connection kept open can be dropped by the browser meanwhile.
function openDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        try {
            if (typeof indexedDB === 'undefined' || !indexedDB) { reject(new DeviceKeyStoreUnavailableError()); return; }
            const req = indexedDB.open(DB_NAME, 1);
            req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(new DeviceKeyStoreUnavailableError(req.error));
            req.onblocked = () => reject(new DeviceKeyStoreUnavailableError());
        } catch (e) {
            reject(new DeviceKeyStoreUnavailableError(e));
        }
    });
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest | null): Promise<T> {
    const db = await openDb();
    try {
        return await new Promise<T>((resolve, reject) => {
            const tx = db.transaction(STORE, mode);
            const req = run(tx.objectStore(STORE));
            let result: T;
            if (req) req.onsuccess = () => { result = req.result as T; };
            tx.oncomplete = () => resolve(result);
            tx.onerror = () => reject(new DeviceKeyStoreUnavailableError(tx.error));
            tx.onabort = () => reject(new DeviceKeyStoreUnavailableError(tx.error));
        });
    } finally {
        db.close();
    }
}

export const indexedDbDeviceKeyStore: DeviceKeyStore = {
    async get(id) {
        let value: unknown;
        try {
            value = await withStore<unknown>('readonly', (s) => s.get(id));
        } catch (e) {
            throw e instanceof DeviceKeyStoreUnavailableError ? e : new DeviceKeyStoreUnavailableError(e);
        }
        const key = value as CryptoKey | undefined;
        return key && typeof key === 'object' && key.type === 'secret' && !!key.algorithm ? key : null;
    },
    async create(id) {
        try {
            const key = await newKey();
            await withStore('readwrite', (s) => s.put(key, id));
            const back = await this.get(id);
            if (back && await works(back)) return back;
        } catch {
            // falls through: this browser can't keep the key
        }
        await withStore('readwrite', (s) => s.delete(id)).catch(() => undefined);
        return null;
    },
    async keepOnly(id) {
        try {
            const keys = await withStore<IDBValidKey[]>('readonly', (s) => s.getAllKeys());
            const drop = (keys ?? []).filter((k) => k !== id);
            if (drop.length) await withStore('readwrite', (s) => { drop.forEach((k) => s.delete(k)); return null; });
        } catch {
            // nothing to clean up, or the store can't be opened: the keys of replaced wallets are harmless
        }
    },
};

/** Keeps keys in memory: the demo, and tests (the real ones are made and used the same way). */
export function memoryDeviceKeyStore(): DeviceKeyStore & { keys: Map<string, CryptoKey>; failCreate?: boolean; unavailable?: boolean } {
    const keys = new Map<string, CryptoKey>();
    const store = {
        keys,
        failCreate: false,
        unavailable: false,
        async get(id: string) {
            if (store.unavailable) throw new DeviceKeyStoreUnavailableError();
            return keys.get(id) ?? null;
        },
        async create(id: string) {
            if (store.failCreate || store.unavailable) return null;
            const key = await newKey();
            keys.set(id, key);
            return key;
        },
        async keepOnly(id: string | null) {
            [...keys.keys()].filter((k) => k !== id).forEach((k) => keys.delete(k));
        },
    };
    return store;
}

let current: DeviceKeyStore = indexedDbDeviceKeyStore;

export const deviceKeyStore = (): DeviceKeyStore => current;

/** Tests only: where device keys are kept (undefined: IndexedDB). */
export function setDeviceKeyStoreForTests(store: DeviceKeyStore | undefined) {
    current = store ?? indexedDbDeviceKeyStore;
}
