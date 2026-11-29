// largeValueStore — big cached values (the 16k-coin CoinGecko directory) kept in IndexedDB instead of
// localStorage. localStorage is synchronous: reading such a value at start-up parsed megabytes of
// JSON on the main thread while the PIN was being typed, and every save serialised it again. Here a
// value is read only when it's asked for (after unlocking) and saved without JSON.
//
// Values in localStorage (saved by an earlier version, or by this one while IndexedDB couldn't be
// used) are moved over on their first read. Where IndexedDB can't be opened (some private modes,
// some in-app browsers), localStorage is used as before.
import {Dispatch, SetStateAction, useEffect, useRef, useState} from "react";

const DB_NAME = 'cold-wallet-cache';
const STORE = 'values';

let opening: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
    if (opening) return opening;
    opening = new Promise((resolve) => {
        try {
            if (typeof indexedDB === 'undefined') { resolve(null); return; }
            const req = indexedDB.open(DB_NAME, 1);
            req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => resolve(null);
            req.onblocked = () => resolve(null);
        } catch {
            resolve(null);
        }
    });
    return opening;
}

/** One request in its own transaction. Done once the transaction is: a write counts only once it
 *  is kept (a full disk can abort it at that point, after the request itself went through). */
function run<T>(db: IDBDatabase, mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest): Promise<T> {
    return new Promise((resolve, reject) => {
        try {
            const tx = db.transaction(STORE, mode);
            const req = op(tx.objectStore(STORE));
            tx.oncomplete = () => resolve(req.result as T);
            tx.onabort = () => reject(tx.error || req.error || new Error('IndexedDB transaction aborted'));
            tx.onerror = () => reject(tx.error || req.error);
        } catch (e) {
            reject(e);
        }
    });
}

function readLocal<T>(key: string): T | null {
    try {
        const raw = localStorage.getItem(key);
        return raw == null ? null : JSON.parse(raw) as T;
    } catch {
        return null;
    }
}

function writeLocal(key: string, value: unknown): void {
    try {
        if (value == null) localStorage.removeItem(key);
        else localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
        // quota or storage disabled: the value stays in memory for this session
        console.warn(`storage: could not persist "${key}"`, e);
    }
}

export async function readLarge<T>(key: string): Promise<T | null> {
    const db = await openDb();
    if (!db) return readLocal<T>(key);
    // A copy in localStorage is the newer one: an earlier version saved it there, or this one did
    // while IndexedDB couldn't be used (a failed write takes its IndexedDB copy away, see writeLarge).
    // It is moved over (if that fails it stays, and is read from there).
    const local = readLocal<T>(key);
    if (local != null) {
        try {
            await run(db, 'readwrite', (s) => s.put(local, key));
            localStorage.removeItem(key);
        } catch { /* keep it where it is */ }
        return local;
    }
    try {
        return (await run<T | undefined>(db, 'readonly', (s) => s.get(key))) ?? null;
    } catch {
        return null;
    }
}

export async function writeLarge(key: string, value: unknown): Promise<void> {
    const db = await openDb();
    if (!db) { writeLocal(key, value); return; }
    try {
        await run(db, 'readwrite', (s) => value == null ? s.delete(key) : s.put(value, key));
    } catch {
        // kept in localStorage instead: the older copy in IndexedDB must not be read in its place
        try { await run(db, 'readwrite', (s) => s.delete(key)); } catch { /* nothing more to do */ }
        writeLocal(key, value);
    }
}

/**
 * A big cached value, read from storage once `enabled` turns true (not before: the read costs the
 * main thread a moment). `ready` turns true once that read is done; a value set before then is kept
 * over the stored one. Every later change is saved; null removes it.
 */
export function useLargeValue<T>(key: string, enabled: boolean): [T | null, Dispatch<SetStateAction<T | null>>, boolean] {
    const [value, setValue] = useState<T | null>(null);
    const [ready, setReady] = useState(false);
    const started = useRef(false);
    // the value as it came from storage: no need to save it back
    const stored = useRef<T | null | undefined>(undefined);

    useEffect(() => {
        if (!enabled || started.current) return;
        started.current = true;
        void readLarge<T>(key).then((v) => {
            stored.current = v;
            if (v != null) setValue((prev) => prev ?? v);
            setReady(true);
        });
    }, [enabled, key]);

    useEffect(() => {
        if (!ready || value === stored.current) return;
        stored.current = value;
        void writeLarge(key, value);
    }, [ready, value, key]);

    return [value, setValue, ready];
}
