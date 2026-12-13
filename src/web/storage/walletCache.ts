// walletCache — the open wallet's own values (exchange balances, MetaMask addresses and balances),
// kept in browser storage encrypted with the wallet's cache key. The key is stored inside the
// wallet's encrypted data (UserData.cacheKey), so these values can be read only while the wallet is
// open, whatever locks it (a PIN, a pass-phrase).
//
// Reading is asynchronous (WebCrypto): when a key arrives, every value the app asked for is read and
// decrypted at once, and only then is the key "ready". Until then (and while locked) values live in
// memory only. A value that doesn't open with the key (another wallet's, or damaged) is removed.
//
// A locked wallet doesn't change: nothing set while there is no key touches what is saved, and what was
// asked for while the wallet was open lands only in that opening of it (a setter belongs to the opening it
// was rendered in; once it is locked, or another wallet is open, it does nothing). Only `clear` removes the
// values of a wallet that is locked: another one takes its place.
// A value saved in plain JSON by an earlier version is taken over and saved again, encrypted.
import {Dispatch, SetStateAction, useCallback, useEffect, useMemo, useRef, useState} from "react";
import StorageFactory, {WalletCache} from "../../core/domain/StorageFactory";

const PREFIX = 'cwc1.';
const IV_BYTES = 12;

function toB64(bytes: Uint8Array): string {
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
}

function fromB64(b64: string): Uint8Array<ArrayBuffer> {
    const s = atob(b64);
    const out = new Uint8Array(new ArrayBuffer(s.length));
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
}

export async function importCacheKey(cacheKey: string): Promise<CryptoKey> {
    const raw = fromB64(cacheKey);
    if (raw.length !== 32) throw new Error('cache key: wrong length');
    try {
        return await crypto.subtle.importKey('raw', raw, {name: 'AES-GCM'}, false, ['encrypt', 'decrypt']);
    } finally {
        raw.fill(0);
    }
}

// the value's name is bound to it: a value can't be moved under another name
const aad = (name: string) => new TextEncoder().encode(`${PREFIX}|${name}`);

export async function encryptCached(key: CryptoKey, name: string, value: unknown): Promise<string> {
    const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
    const ct = new Uint8Array(await crypto.subtle.encrypt(
        {name: 'AES-GCM', iv, additionalData: aad(name)}, key, new TextEncoder().encode(JSON.stringify(value))));
    const out = new Uint8Array(iv.length + ct.length);
    out.set(iv);
    out.set(ct, iv.length);
    return PREFIX + toB64(out);
}

/** Throws when the value doesn't open with `key`. */
export async function decryptCached(key: CryptoKey, name: string, stored: string): Promise<unknown> {
    if (!stored.startsWith(PREFIX)) throw new Error('cache: not encrypted');
    const bytes = fromB64(stored.slice(PREFIX.length));
    const plain = await crypto.subtle.decrypt(
        {name: 'AES-GCM', iv: bytes.subarray(0, IV_BYTES), additionalData: aad(name)}, key, bytes.subarray(IV_BYTES));
    return JSON.parse(new TextDecoder().decode(plain));
}

const read = (storage: Storage, name: string): string | null => {
    try { return storage.getItem(name); } catch { return null; }
};
const remove = (storage: Storage, name: string) => {
    try { storage.removeItem(name); } catch { /* storage unavailable */ }
};
const write = (storage: Storage, name: string, value: string) => {
    try {
        storage.setItem(name, value);
    } catch (e) {
        // storage full or disabled: the value stays in memory for the session
        console.warn(`storage: could not persist "${name}"`, e);
    }
};

/** The values read for one key; published only once all of them are read. */
interface Session {
    cacheKey: string;
    /** null: the browser couldn't use the key; values then live in memory only */
    key: CryptoKey | null;
    values: Map<string, unknown>;
}

interface Shared {
    storage: Storage;
    /** every name asked for (registered while rendering, before any reading starts) */
    names: Set<string>;
    /** bumped on each change of a value: a read or a write that started before it doesn't count */
    changes: Map<string, number>;
    /** the opening of the wallet (or the time it is locked) that setters belong to: another one begins with
     *  each key or wallet, and when the values are cleared */
    opening: number;
    /** the key in use: published, or still being read */
    cacheKey: string | null;
    /** whose key it is (the wallet's id): a new key for the same wallet keeps its values */
    owner: string | null;
    /** the latest value of each name while a key is in use (for a new key of the same wallet) */
    latest: Map<string, unknown>;
    /** the session values are written with now (null: no key, or one still being read) */
    session: Session | null;
    /** values set while the key is still being read: saved (and shown) once it is */
    waiting: Map<string, unknown>;
}

function changeOf(shared: Shared, name: string): number {
    return shared.changes.get(name) ?? 0;
}

function save(shared: Shared, name: string, value: unknown) {
    if (!shared.cacheKey) return; // locked: in memory only, what is saved stays
    const change = changeOf(shared, name) + 1;
    shared.changes.set(name, change);
    const session = shared.session;
    shared.waiting.delete(name);
    if (value == null) shared.latest.delete(name);
    else shared.latest.set(name, value);
    // nothing to keep, or no key to keep it with: what was saved before no longer holds
    if (value == null || !session?.key) {
        remove(shared.storage, name);
        if (value != null && !session) shared.waiting.set(name, value);
        return;
    }
    void encryptCached(session.key, name, value).then((stored) => {
        // a later change, a lock or another wallet came meanwhile
        if (changeOf(shared, name) !== change || shared.session !== session) return;
        write(shared.storage, name, stored);
    }, (e) => console.warn(`storage: could not encrypt "${name}"`, e));
}

// (capitalised like the other storage repositories: React treats it as a hook-using function)
function CachedValue<T>(shared: Shared, session: Session | null, opening: number, name: string, initializer: () => T)
    : [T, Dispatch<SetStateAction<T>>] {
    shared.names.add(name);
    // a value set in this session (or with no session); any other session's is not shown, nor one cleared since
    const [own, setOwn] = useState<{ opening: number, session: Session | null, value: T } | null>(null);
    const isOwn = !!own && own.session === session && own.opening === opening;
    const empty = useRef<{ value: T } | null>(null);

    let value: T;
    if (own && isOwn) {
        value = own.value;
    } else if (session) {
        if (!session.values.has(name)) session.values.set(name, initializer()); // the same object each render
        value = session.values.get(name) as T;
    } else {
        empty.current ??= {value: initializer()};
        value = empty.current.value;
    }
    const latest = useRef(value);
    latest.current = value;

    // the values of a closed session don't stay in memory
    useEffect(() => {
        if (own && !isOwn) setOwn(null);
    }, [own, isOwn]);

    const set = useCallback((action: SetStateAction<T>) => {
        if (shared.opening !== opening) return; // the wallet it was asked for in was closed since
        const next = typeof action === 'function' ? (action as (prev: T) => T)(latest.current) : action;
        // nothing changes; but null set while the saved values are being read still has to remove what is
        // saved (the value only looks empty: nothing was read yet)
        if (Object.is(next, latest.current) && !(next == null && !shared.session)) return;
        latest.current = next;
        setOwn({opening, session: shared.session, value: next});
        save(shared, name, next);
    }, [shared, opening, name]);

    return [value, set];
}

export default function useWalletCache(storage: Storage, cacheKey: string | null, owner: string | null = null): WalletCache {
    const shared = useRef<Shared>({
        storage, names: new Set(), changes: new Map(), opening: 0, cacheKey: null, owner: null, latest: new Map(),
        session: null, waiting: new Map(),
    }).current;
    const [published, setPublished] = useState<Session | null>(null);
    // only this key's values: another wallet's are gone as soon as its key changes (here, not in
    // the effect below, so that nothing set in between is written with the previous key)
    const session = published && published.cacheKey === cacheKey ? published : null;
    if (shared.cacheKey !== cacheKey || shared.owner !== owner) {
        // The same wallet with another key (taken from another tab, which made its own): its
        // values are saved again with that key. Anything else starts from what that key reads.
        const sameWallet = !!cacheKey && !!shared.cacheKey && !!owner && shared.owner === owner;
        const kept = sameWallet ? [...shared.latest] : [];
        if (!sameWallet) shared.opening++;
        shared.cacheKey = cacheKey;
        shared.owner = owner;
        shared.session = null;
        shared.latest.clear(); // nothing of a closed wallet stays in memory
        shared.waiting = new Map(kept);
        kept.forEach(([n, v]) => shared.latest.set(n, v));
    }

    useEffect(() => {
        setPublished(null);
        if (!cacheKey) return;
        let cancelled = false;
        void (async () => {
            const key = await importCacheKey(cacheKey).catch((e) => {
                // a key this browser can't use: the values stay in memory only, loading still goes on
                console.warn('storage: could not use the wallet cache key', e);
                return null;
            });
            const names = [...shared.names];
            const startedAt = new Map(names.map((n) => [n, changeOf(shared, n)]));
            const values = new Map<string, unknown>();
            const plainOnes: string[] = [];
            const unreadable: string[] = [];
            for (const name of names) {
                const stored = read(storage, name);
                if (stored == null || !key) continue;
                if (stored.startsWith(PREFIX)) {
                    try {
                        values.set(name, await decryptCached(key, name, stored));
                    } catch {
                        unreadable.push(name);
                    }
                } else {
                    try {
                        values.set(name, JSON.parse(stored));
                        plainOnes.push(name);
                    } catch {
                        unreadable.push(name);
                    }
                }
            }
            if (cancelled || shared.cacheKey !== cacheKey) return;
            // a value changed while it was being read: the change is newer
            const unchanged = (n: string) => changeOf(shared, n) === startedAt.get(n);
            names.filter((n) => !unchanged(n)).forEach((n) => values.delete(n));
            const waiting = [...shared.waiting];
            waiting.forEach(([n, v]) => values.set(n, v));
            const opened: Session = {cacheKey, key, values};
            shared.session = opened;
            values.forEach((v, n) => { if (v != null) shared.latest.set(n, v); });
            setPublished(opened);
            unreadable.filter(unchanged).forEach((n) => remove(storage, n));
            plainOnes.filter(unchanged).forEach((n) => save(shared, n, values.get(n)));
            waiting.forEach(([n, v]) => save(shared, n, v));
        })().catch((e) => console.warn('storage: could not open the wallet cache', e));
        return () => { cancelled = true; };
    }, [cacheKey]); // eslint-disable-line react-hooks/exhaustive-deps

    const [, setCleared] = useState(0);
    const clear = useCallback(() => {
        shared.opening++;
        shared.names.forEach((name) => {
            shared.changes.set(name, changeOf(shared, name) + 1); // (one being read or encrypted doesn't come back)
            shared.waiting.delete(name);
            shared.latest.delete(name);
            shared.session?.values.delete(name);
            remove(storage, name);
        });
        setCleared(shared.opening); // rendered anew: empty, with the setters of this opening
    }, [shared, storage]);

    const opening = shared.opening;
    const factory = useMemo<StorageFactory>(() => ({
        createStorage: <T,>(name: string, initializer: () => T) => CachedValue<T>(shared, session, opening, name, initializer),
        createStorageNullable: <T,>(name: string) => CachedValue<T | null>(shared, session, opening, name, () => null),
    }), [shared, session, opening]);
    return {storage: factory, ready: !!session, clear};
}
