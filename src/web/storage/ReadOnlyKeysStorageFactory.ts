// A store that shares another's values but leaves some of them as they are: those keys are read
// from `storage` once and then kept in memory only. The demo reads the saved prices of the coins
// this device's wallet holds (they make the page faster), but never writes them: its own coins'
// prices would take their place.
import {Dispatch, SetStateAction, useState} from "react";
import StorageFactory from "../../core/domain/StorageFactory";

function peek<T>(storage: Storage, key: string, initializer: () => T): T {
    try {
        const raw = storage.getItem(key);
        return raw == null ? initializer() : JSON.parse(raw) as T;
    } catch {
        return initializer(); // unreadable: left for its owner to deal with
    }
}

export default function ReadOnlyKeysStorageFactory(base: StorageFactory, storage: Storage, readOnly: string[]): StorageFactory {
    const kept = new Set(readOnly);
    return {
        createStorageNullable<T>(key: string): [T | null, Dispatch<SetStateAction<T | null>>] {
            // eslint-disable-next-line react-hooks/rules-of-hooks -- one key per call site: the same hook every render
            if (kept.has(key)) return useState<T | null>(() => peek<T | null>(storage, key, () => null));
            return base.createStorageNullable<T>(key);
        },
        createStorage<T>(key: string, initializer: () => T): [T, Dispatch<SetStateAction<T>>] {
            // eslint-disable-next-line react-hooks/rules-of-hooks -- one key per call site: the same hook every render
            if (kept.has(key)) return useState<T>(() => peek(storage, key, initializer));
            return base.createStorage(key, initializer);
        },
        // the big coin directory: public, shared like the rest
        createLargeStorageNullable: base.createLargeStorageNullable?.bind(base),
        // no wallet cache: a wallet's own values never go to the shared store from here
    };
}
