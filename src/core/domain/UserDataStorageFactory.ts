import {Dispatch, SetStateAction} from "react";
import UserDataHolder from "./UserDataHolder";

export default interface UserDataStorageFactory {

    createStorage(key: string, initializer: () => UserDataHolder):
        [UserDataHolder, Dispatch<SetStateAction<UserDataHolder>>]

    /** Whether anything is stored under `key` right now (the browser can clear it at any time, also
     *  while the app is open). Left out where that can't change behind the app's back. */
    isStored?(key: string): boolean

    /** The sealed data of the wallet stored under `key` right now: null when nothing is stored there,
     *  undefined when it can't be read. Left out where writes can't fail. */
    storedSealed?(key: string): string | null | undefined

}
