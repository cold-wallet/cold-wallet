// components/coldWallet/useWalletStores.ts — where the open wallet's balances and history are kept.
import {useEffect, useState} from 'react';
import type StorageFactory from '../../domain/StorageFactory';
import type {HistoryStore} from '../../domain/HistoryStore';
import type UserData from '../../domain/UserData';
import type {UserDataChange} from '../../domain/UserData';
import {isCacheKey, newCacheKey} from '../../utils/cacheKey';

/** The wallet's balances and addresses are saved encrypted with its own cache key, kept inside its
 *  encrypted data: readable only while it is open. So is its history, with a key of its own. A wallet
 *  that has no such key yet gets one now.
 *  `keysWanted`: a wallet of the user's own is open (not the demo, not locked, with a PIN). */
export default function useWalletStores({walletStore, historyStore, keysWanted, userData, changeUserData}: {
    walletStore: StorageFactory,
    historyStore: HistoryStore | undefined,
    keysWanted: boolean,
    userData: UserData,
    changeUserData: (change: UserDataChange) => void,
}) {
    // a damaged key (an edited backup) counts as none: it is replaced
    const cacheKey = isCacheKey(userData.cacheKey) ? userData.cacheKey : null;
    const walletCache = walletStore.createWalletCache?.(keysWanted ? cacheKey : null, userData.id);
    const balanceStorage = walletCache?.storage ?? walletStore;
    // the saved balances are read (balances loaded before that would be shown, then replaced)
    const balancesReadable = !walletCache || !keysWanted || walletCache.ready;
    const historyKey = isCacheKey(userData.historyKey) ? userData.historyKey : null;
    // (a key made here has no history yet: nothing to wait for while it is first read, see useWalletHistory)
    const [newHistoryKey, setNewHistoryKey] = useState<string | null>(null);
    useEffect(() => {
        if (!keysWanted) return;
        let madeHistoryKey: string | null = null;
        changeUserData((now) => {
            const missing: Partial<UserData> = {};
            if (walletCache && !isCacheKey(now.cacheKey)) missing.cacheKey = newCacheKey();
            if (historyStore && !isCacheKey(now.historyKey)) missing.historyKey = madeHistoryKey = newCacheKey();
            return Object.keys(missing).length ? {...now, ...missing} : now;
        });
        if (madeHistoryKey) setNewHistoryKey(madeHistoryKey);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [keysWanted, userData]);
    return {walletCache, balanceStorage, balancesReadable, historyKey, newHistoryKey, setNewHistoryKey};
}
