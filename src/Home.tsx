// Home — the main address: the wallet this device has, or the landing page where it has none. The start screen
// (create, import) has an address of its own, /app, which the landing leads to.
import React, { useEffect, useState } from 'react';
import App from './App';
import Landing from './core/components/landing';
import userDataStorageFactory from './impl/UserDataStorage';
import { HOLDER_KEY } from './core/services/UserDataService';

// (storage that can't be read right now counts as having one: a wallet's owner is never sent to the landing)
const walletHere = () => userDataStorageFactory.isStored?.(HOLDER_KEY) ?? true;

export default function Home() {
    // Asked as the page opens, not again: a wallet deleted while it is open leaves the start screen here.
    const [app, setApp] = useState(walletHere);

    // Back to the landing after a wallet was made at /app: the browser may show the page as it was left.
    useEffect(() => {
        if (app) return;
        const onShow = (e: PageTransitionEvent) => { if (e.persisted && walletHere()) { setApp(true); document.title = 'Cold Wallet'; } };
        window.addEventListener('pageshow', onShow);
        return () => window.removeEventListener('pageshow', onShow);
    }, [app]);

    return app ? <App/> : <Landing/>;
}
