import React, { useEffect } from 'react';
import './App.css';
import ColdWallet from "./core/components/ColdWallet";
import storageFactory from './impl/Storage';
import userDataStorageFactory from './impl/UserDataStorage';
import inMemoryStorageFactory from './web/storage/InMemoryStorageFactory';
import inMemoryUserDataStorageFactory from './web/storage/InMemoryUserDataStorageFactory';
import ReadOnlyKeysStorageFactory from './web/storage/ReadOnlyKeysStorageFactory';
import { memoryDeviceKeyStore } from './core/services/DeviceKeyStore';

// Remove a value left in sessionStorage by older versions.
try { window.sessionStorage?.removeItem('pinCode'); } catch { /* storage unavailable */ }

// The demo's device keys (a pass-phrase set in the demo): in memory, gone with the page.
const demoDeviceKeys = memoryDeviceKeyStore();
// The demo's market data: shared, except the saved prices of the coins this device's wallet holds,
// which the demo reads but never replaces with those of its own coins.
const demoMarketStorageFactory = (() => {
    try {
        return ReadOnlyKeysStorageFactory(storageFactory, window.localStorage, ['coinGeckoPrices']);
    } catch {
        return inMemoryStorageFactory; // no storage at all: nothing to share
    }
})();

function App({ startInDemoMode = false }: { startInDemoMode?: boolean } = {}) {

    // A demo keeps nothing and changes nothing outside the page: its wallet, its balances, its
    // preferences (hidden amounts) and its device keys live in memory, so leaving or reloading the
    // demo starts a new one, and the real wallet on this device is never read or touched. Only
    // market data (prices, currencies, rates) is shared: it is public, the same for everyone, and a
    // warm cache makes the real wallet open faster.
    const properties = {
        storageFactory: startInDemoMode ? demoMarketStorageFactory : storageFactory,
        userDataStorageFactory: startInDemoMode ? inMemoryUserDataStorageFactory : userDataStorageFactory,
        integrationUserDataStorageFactory: startInDemoMode ? inMemoryStorageFactory : storageFactory,
        preferencesStorageFactory: startInDemoMode ? inMemoryStorageFactory : storageFactory,
        deviceKeys: startInDemoMode ? demoDeviceKeys : undefined,
    };

    // Back to a demo that was left: the browser may show the page as it was left (its back-forward
    // cache). Leaving the demo ends it, so it starts again, new.
    useEffect(() => {
        if (!startInDemoMode) return;
        const onShow = (e: PageTransitionEvent) => { if (e.persisted) window.location.reload(); };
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
