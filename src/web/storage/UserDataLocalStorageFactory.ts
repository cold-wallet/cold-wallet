import {Dispatch, SetStateAction} from "react";
import UserDataStorageFactory from "../../core/domain/UserDataStorageFactory";
import UserDataHolder from "../../core/domain/UserDataHolder";
import UserDataLocalStorageRepositoryFactory from "./UserDataLocalStorageRepositoryFactory";

class UserDataLocalStorageFactory implements UserDataStorageFactory {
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
}

const userDataStorageFactoryImpl: UserDataStorageFactory = new UserDataLocalStorageFactory();

export default userDataStorageFactoryImpl;
