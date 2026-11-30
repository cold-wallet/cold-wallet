import StorageFactory, {WalletCache} from "../../core/domain/StorageFactory";
import {default as WalletCacheRepository} from "./walletCache";
import React, {Dispatch, SetStateAction} from "react";
import LocalStorageRepository, {NullableLocalStorageRepository} from "./LocalStorageRepository";
import {useLargeValue as LargeValueRepository} from "./largeValueStore";

class LocalStorageFactory implements StorageFactory {

    createStorageNullable<T>(key: string): [(T | null), React.Dispatch<React.SetStateAction<T | null>>] {
        return NullableLocalStorageRepository<T | null>(key);
    }

    createStorage<T>(key: string, initializer: () => T): [T, Dispatch<SetStateAction<T>>] {
        return LocalStorageRepository(key, initializer);
    }

    // IndexedDB, read when asked for (see largeValueStore)
    createLargeStorageNullable<T>(key: string, enabled: boolean): [T | null, Dispatch<SetStateAction<T | null>>, boolean] {
        return LargeValueRepository<T>(key, enabled);
    }

    // encrypted with the open wallet's cache key (see walletCache)
    createWalletCache(cacheKey: string | null, owner: string | null = null): WalletCache {
        return WalletCacheRepository(localStorage, cacheKey, owner);
    }
}

const storageFactoryImpl: StorageFactory = new LocalStorageFactory();

export default storageFactoryImpl;
