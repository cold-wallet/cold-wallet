import {Dispatch, SetStateAction} from "react";

export default interface StorageFactory {

    createStorageNullable<T>(key: string): [T | null, Dispatch<SetStateAction<T | null>>]

    createStorage<T>(key: string, initializer: () => T): [T, Dispatch<SetStateAction<T>>]

    /**
     * A big cached value (megabytes), read only once `enabled` turns true and without blocking the
     * page; the third item says the read is done. Optional: without it, createStorageNullable is used.
     */
    createLargeStorageNullable?<T>(key: string, enabled: boolean): [T | null, Dispatch<SetStateAction<T | null>>, boolean]

}
