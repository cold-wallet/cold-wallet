import {Dispatch, SetStateAction, useEffect, useRef, useState} from "react";
import UserDataHolder from "../../core/domain/UserDataHolder";
import readStoredValue from "./readStoredValue";

export interface StorageRepository {
    (key: string, initializer: () => UserDataHolder): [UserDataHolder, Dispatch<SetStateAction<UserDataHolder>>]
}

export default function UserDataStorageRepositoryFactory(storage: Storage):
    [StorageRepository] {
    function StorageRepository(key: string, initializer: () => UserDataHolder):
        [UserDataHolder, Dispatch<SetStateAction<UserDataHolder>>] {
        // What was read from the storage is never written back: another tab may have saved the wallet again by
        // the time it would be, and the older copy would undo that (a setting chosen there went back to the
        // previous one, an address just added was gone).
        const read = useRef(new WeakSet<UserDataHolder>()).current;
        const readStored = () => {
            const isStored = storage.getItem(key) !== null;
            const value = readStoredValue(storage, key, initializer);
            if (isStored && value) read.add(value);
            return value;
        };
        const [getter, setter] = useState<UserDataHolder>(readStored);

        useEffect(() => {
            if (getter && !getter.demo && !read.has(getter)) {
                try {
                    storage.setItem(key, JSON.stringify(getter));
                } catch (e) {
                    // never let a storage write (e.g. QuotaExceededError) crash the app
                    console.warn(`storage: could not persist "${key}"`, e);
                }
            }
            // eslint-disable-next-line react-hooks/exhaustive-deps
        }, [getter, key]);

        // Another tab saved the wallet: pick up its value (UserDataService decides what that means
        // for this tab). Storage events only fire in the other tabs, never in the one that wrote.
        useEffect(() => {
            if (typeof window === 'undefined') return;
            const onStorage = (e: StorageEvent) => {
                if (e.storageArea !== storage || (e.key !== key && e.key !== null)) return;
                setter(readStored());
            };
            window.addEventListener('storage', onStorage);
            return () => window.removeEventListener('storage', onStorage);
            // eslint-disable-next-line react-hooks/exhaustive-deps
        }, [key]);

        return [getter, setter,]
    }

    return [
        StorageRepository
    ]
}
