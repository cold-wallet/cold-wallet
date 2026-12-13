import {Dispatch, SetStateAction} from "react";

export default interface StorageFactory {

    createStorageNullable<T>(key: string): [T | null, Dispatch<SetStateAction<T | null>>]

    createStorage<T>(key: string, initializer: () => T): [T, Dispatch<SetStateAction<T>>]

    /**
     * A big cached value (megabytes), read only once `enabled` turns true and without blocking the
     * page; the third item says the read is done. Optional: without it, createStorageNullable is used.
     */
    createLargeStorageNullable?<T>(key: string, enabled: boolean): [T | null, Dispatch<SetStateAction<T | null>>, boolean]

    /**
     * Values only the open wallet may read (its exchange balances, its addresses), kept encrypted with
     * the wallet's own cache key (`UserData.cacheKey`, stored inside the encrypted wallet data). A hook:
     * call it on every render. Without a key (locked) the values live in memory only, and what is saved
     * doesn't change; a setter from before a lock (an answer that came late) does nothing. `owner` is the
     * wallet's id: a new key for the same wallet saves its values again with that key. Optional: a
     * store without it (in memory, the demo) is used as it is.
     */
    createWalletCache?(cacheKey: string | null, owner?: string | null): WalletCache

}

export interface WalletCache {
    /** the store to read and write the wallet's values with */
    storage: StorageFactory;
    /** the values saved for this key are read (false while there is no key, or it is being read) */
    ready: boolean;
    /** removes all the wallet's values, locked or not: another wallet takes its place */
    clear: () => void;
}
