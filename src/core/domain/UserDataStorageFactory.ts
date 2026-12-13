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

    /** Which of the tabs that share this storage has the wallet open: the one it was opened in last.
     *  Left out where no other tab sees the storage. */
    openTab?: OpenTab

}

export interface OpenTab {
    /** This tab (`tab`, its own random name) has the wallet open now; false when that can't be kept. */
    take(tab: string): boolean

    /** The tab that opened it last; null when there is none, or it can't be read. */
    current(): string | null

    /** Calls `changed` when another tab may have taken it. Returns what stops that. */
    watch(changed: () => void): () => void
}
