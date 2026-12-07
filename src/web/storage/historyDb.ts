// historyDb — where balance history is kept: an IndexedDB of its own, a record for each wallet and month.
// The records are encrypted (see historyStore); a wallet is known here by a tag that says nothing about it.

import appClock from "../../core/utils/appClock";

export interface HistoryRecord {
    /** changes with every save, so that two tabs don't undo each other's */
    rev: string;
    /** when its points were last thinned out (ms) */
    thinnedAt: number;
    data: Uint8Array;
}

export interface HistoryDb {
    /** the record of `month` ("2026-12") */
    read(wallet: string, month: string): Promise<HistoryRecord | undefined>;

    /** every record of the wallet, the oldest month first */
    readAll(wallet: string): Promise<[month: string, record: HistoryRecord][]>;

    /** Saves the record in place of the one with `rev` (undefined: there was none). False when that isn't
     *  what is kept now: another tab saved meanwhile. Done once it is really kept. */
    replace(wallet: string, month: string, record: HistoryRecord, rev: string | undefined): Promise<boolean>;

    /** Removes the record of `month` if it is still the one with `rev`. */
    remove(wallet: string, month: string, rev: string): Promise<void>;

    /** the wallets with a history here, and when each was last saved */
    wallets(): Promise<[wallet: string, savedAt: number][]>;

    /** removes a wallet's history */
    drop(wallet: string): Promise<void>;
}

const DB_NAME = 'cold-wallet-history';
const RECORDS = 'records';
const WALLETS = 'wallets';

/** The connection is gone, not the data: closed by the browser, sometimes without saying so (Safari, after
 *  the page was in the background). Everything in the transaction was undone. */
const isConnectionLost = (e: unknown) =>
    ['InvalidStateError', 'UnknownError', 'AbortError'].includes((e as DOMException | null)?.name ?? '');

const ofWallet = (wallet: string) => IDBKeyRange.bound([wallet, ''], [wallet, '￿']);

/** This browser's. Every call rejects where there is no IndexedDB (some in-app browsers and private
 *  modes): there is no history then. */
export function browserHistoryDb(): HistoryDb {
    let opening: Promise<IDBDatabase> | null = null;

    function open(): Promise<IDBDatabase> {
        opening ??= new Promise<IDBDatabase>((resolve, reject) => {
            const req = indexedDB.open(DB_NAME, 1);
            req.onupgradeneeded = () => {
                req.result.createObjectStore(RECORDS);
                req.result.createObjectStore(WALLETS);
            };
            req.onsuccess = () => {
                const db = req.result;
                // closed by the browser (site data cleared), or in the way of a newer version in another
                // tab: the next call opens it again
                db.onclose = () => { opening = null; };
                db.onversionchange = () => { db.close(); opening = null; };
                resolve(db);
            };
            req.onerror = () => reject(req.error);
        }).catch((e) => {
            opening = null; // it may work next time
            throw e;
        });
        return opening;
    }

    /** `work` in one transaction: done once it is complete (a full disk can still undo it at that point).
     *  Once more, with a new connection, when this one turns out to be gone. */
    async function run<T>(mode: IDBTransactionMode, work: (tx: IDBTransaction, done: (value: T) => void) => void,
                          again = true): Promise<T> {
        const mine = open();
        const db = await mine;
        try {
            return await new Promise<T>((resolve, reject) => {
                const tx = db.transaction([RECORDS, WALLETS], mode);
                let result: T;
                tx.oncomplete = () => resolve(result);
                tx.onabort = () => reject(tx.error ?? new DOMException('IndexedDB: transaction aborted', 'AbortError'));
                work(tx, (value) => { result = value; });
            });
        } catch (e) {
            if (!isConnectionLost(e)) throw e;
            if (opening === mine) {
                opening = null;
                db.close();
            }
            if (!again) throw e;
            return run(mode, work, false);
        }
    }

    /** keys and values of one store, in the order of the keys */
    function entries<K, V>(store: IDBObjectStore, range: IDBKeyRange | undefined, done: (all: [K, V][]) => void) {
        const keys = store.getAllKeys(range);
        const values = store.getAll(range);
        // (requests of one transaction are answered in order)
        values.onsuccess = () => done(keys.result.map((k, i) => [k as unknown as K, values.result[i] as V]));
    }

    return {
        read: (wallet, month) => run<HistoryRecord | undefined>('readonly', (tx, done) => {
            const req = tx.objectStore(RECORDS).get([wallet, month]);
            req.onsuccess = () => done(req.result);
        }),
        readAll: (wallet) => run<[string, HistoryRecord][]>('readonly', (tx, done) =>
            entries<[string, string], HistoryRecord>(tx.objectStore(RECORDS), ofWallet(wallet),
                (all) => done(all.map(([[, month], record]) => [month, record])))),
        replace: (wallet, month, record, rev) => run<boolean>('readwrite', (tx, done) => {
            const records = tx.objectStore(RECORDS);
            const req = records.get([wallet, month]);
            req.onsuccess = () => {
                const same = (req.result as HistoryRecord | undefined)?.rev === rev;
                done(same);
                if (!same) return;
                records.put(record, [wallet, month]);
                tx.objectStore(WALLETS).put(appClock.now(), wallet);
            };
        }),
        remove: (wallet, month, rev) => run<void>('readwrite', (tx) => {
            const records = tx.objectStore(RECORDS);
            const req = records.get([wallet, month]);
            req.onsuccess = () => {
                if ((req.result as HistoryRecord | undefined)?.rev === rev) records.delete([wallet, month]);
            };
        }),
        wallets: () => run<[string, number][]>('readonly', (tx, done) => entries(tx.objectStore(WALLETS), undefined, done)),
        drop: (wallet) => run<void>('readwrite', (tx) => {
            tx.objectStore(RECORDS).delete(ofWallet(wallet));
            tx.objectStore(WALLETS).delete(wallet);
        }),
    };
}

/** In memory (tests). */
export function memoryHistoryDb(): HistoryDb {
    const records = new Map<string, Map<string, HistoryRecord>>();
    const saved = new Map<string, number>();
    return {
        read: async (wallet, month) => records.get(wallet)?.get(month),
        readAll: async (wallet) => [...records.get(wallet) ?? []].sort(([a], [b]) => a < b ? -1 : 1),
        replace: async (wallet, month, record, rev) => {
            const months = records.get(wallet) ?? new Map<string, HistoryRecord>();
            if (months.get(month)?.rev !== rev) return false;
            records.set(wallet, months.set(month, record));
            saved.set(wallet, appClock.now());
            return true;
        },
        remove: async (wallet, month, rev) => {
            if (records.get(wallet)?.get(month)?.rev === rev) records.get(wallet)?.delete(month);
        },
        wallets: async () => [...saved],
        drop: async (wallet) => {
            records.delete(wallet);
            saved.delete(wallet);
        },
    };
}
