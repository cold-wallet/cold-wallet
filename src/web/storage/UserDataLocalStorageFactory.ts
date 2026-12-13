import {Dispatch, SetStateAction} from "react";
import UserDataStorageFactory, {OpenTab} from "../../core/domain/UserDataStorageFactory";
import UserDataHolder from "../../core/domain/UserDataHolder";
import UserDataLocalStorageRepositoryFactory from "./UserDataLocalStorageRepositoryFactory";
import openTabIn from "./openTabIn";

class UserDataLocalStorageFactory implements UserDataStorageFactory {
    openTab: OpenTab = openTabIn(localStorage);

    createStorage(key: string, initializer: () => UserDataHolder):
        [UserDataHolder, Dispatch<SetStateAction<UserDataHolder>>] {
        return UserDataLocalStorageRepositoryFactory(key, initializer);
    }

    isStored(key: string): boolean {
        try {
            return localStorage.getItem(key) !== null;
        } catch {
            return true; // can't be read right now: not taken as cleared
        }
    }

    storedSealed(key: string): string | null | undefined {
        try {
            const raw = localStorage.getItem(key);
            if (raw === null) return null;
            const sealed = (JSON.parse(raw) as { encryptedData?: unknown })?.encryptedData;
            return typeof sealed === 'string' ? sealed : undefined;
        } catch {
            return undefined;
        }
    }
}

const userDataStorageFactoryImpl: UserDataStorageFactory = new UserDataLocalStorageFactory();

export default userDataStorageFactoryImpl;
