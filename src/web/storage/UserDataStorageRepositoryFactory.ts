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
        // the text in the storage as this tab last read or wrote it
        const lastSeen = useRef<string | null>(null);
        const readStored = () => {
            const stored = storage.getItem(key);
            const value = readStoredValue(storage, key, initializer);
            if (stored !== null && value) read.add(value);
            lastSeen.current = stored;
            return value;
        };
        const [getter, setter] = useState<UserDataHolder>(readStored);

        useEffect(() => {
            if (getter && !getter.demo && !read.has(getter)) {
                try {
                    const text = JSON.stringify(getter);
                    storage.setItem(key, text);
                    lastSeen.current = text;
                } catch (e) {
                    // never let a storage write (e.g. QuotaExceededError) crash the app
                    console.warn(`storage: could not persist "${key}"`, e);
                }
            }
            // eslint-disable-next-line react-hooks/exhaustive-deps
        }, [getter, key]);

        // Another tab saved the wallet: pick up its value (useUserDataService decides what that means
        // for this tab). Storage events only fire in the other tabs, never in the one that wrote.
        useEffect(() => {
            if (typeof window === 'undefined') return;
            const onStorage = (e: StorageEvent) => {
                if (e.storageArea !== storage || (e.key !== key && e.key !== null)) return;
                setter(readStored());
            };
            // A tab that slept (a phone's, or one gone back to) may never be told: it looks when it is shown.
            const onShown = () => {
                if (document.visibilityState !== 'visible') return;
                try {
                    const stored = storage.getItem(key);
                    // (nothing there: cleared, which is useUserDataService's to see to)
                    if (stored === null || stored === lastSeen.current) return;
                } catch {
                    return; // can't be read right now
                }
                setter(readStored());
            };
            window.addEventListener('storage', onStorage);
            window.addEventListener('pageshow', onShown);
            document.addEventListener('visibilitychange', onShown);
            return () => {
                window.removeEventListener('storage', onStorage);
                window.removeEventListener('pageshow', onShown);
                document.removeEventListener('visibilitychange', onShown);
            };
            // eslint-disable-next-line react-hooks/exhaustive-deps
        }, [key]);

        return [getter, setter,]
    }

    return [
        StorageRepository
    ]
}
