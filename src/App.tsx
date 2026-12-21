import React, { useEffect } from 'react';
import './App.css';
import ColdWallet from "./core/components/ColdWallet";
import storageFactory from './impl/Storage';
import userDataStorageFactory from './impl/UserDataStorage';
import inMemoryStorageFactory from './web/storage/InMemoryStorageFactory';
import inMemoryUserDataStorageFactory from './web/storage/InMemoryUserDataStorageFactory';
import historyStore from './web/storage/historyStore';
import serverTime from './web/serverTime';
import { memoryDeviceKeyStore } from './core/services/DeviceKeyStore';
import { page } from './core/utils/page';

// The demo's device keys (a pass-phrase set in the demo): in memory, gone with the page.
const demoDeviceKeys = memoryDeviceKeyStore();

/** Remove a value left in sessionStorage by older versions; not by the demo, which changes nothing
 *  outside its page. */
function removeOldPin() {
    try { window.sessionStorage?.removeItem('pinCode'); } catch { /* storage unavailable */ }
}

function App({ startInDemoMode = false }: { startInDemoMode?: boolean } = {}) {
    useEffect(() => { if (!startInDemoMode) removeOldPin(); }, [startInDemoMode]);

    // A demo keeps nothing and changes nothing outside the page: its wallet, its balances, its
    // preferences (hidden amounts, the chart's type) and its device keys live in memory, so leaving or
    // reloading the demo starts a new one, and the real wallet on this device is never read or touched.
    // Only market data (the lists of coins, the exchanges' prices, rates) is shared: it is public, the same
    // for everyone, and a warm cache makes the real wallet open faster. (The prices of the coins a wallet
    // holds are the wallet's own, kept with its balances.)
    const properties = {
        storageFactory,
        userDataStorageFactory: startInDemoMode ? inMemoryUserDataStorageFactory : userDataStorageFactory,
        integrationUserDataStorageFactory: startInDemoMode ? inMemoryStorageFactory : storageFactory,
        preferencesStorageFactory: startInDemoMode ? inMemoryStorageFactory : storageFactory,
        historyStore: startInDemoMode ? undefined : historyStore,
        deviceKeys: startInDemoMode ? demoDeviceKeys : undefined,
        serverTime: startInDemoMode ? undefined : serverTime,
    };

    // Back to a demo that was left: the browser may show the page as it was left (its back-forward
    // cache). Leaving the demo ends it, so it starts again, new.
    useEffect(() => {
        if (!startInDemoMode) return;
        const onShow = (e: PageTransitionEvent) => { if (e.persisted) page.reload(); };
        window.addEventListener('pageshow', onShow);
        return () => window.removeEventListener('pageshow', onShow);
    }, [startInDemoMode]);

    return (
        <ColdWallet
            properties={properties}
            startInDemoMode={startInDemoMode}
        />
    );
}

export default App;
