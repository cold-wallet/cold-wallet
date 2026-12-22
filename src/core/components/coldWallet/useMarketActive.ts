// components/coldWallet/useMarketActive.ts — whether market data (and the balances after it) work in the background.
import {useEffect, useState} from 'react';

/** Market data works in the background only while the doors are open: on the lock screen the PIN
 *  keypad has the page to itself (the first load at start still runs, so prices are there on
 *  unlocking; the polling, the price sweep and reading the big coin list wait).
 *  After unlocking it starts once the doors are open and the browser has a moment (an idle
 *  callback, at most a second away), so the first scroll or tap on the dashboard isn't kept waiting.
 *  `locked`: the wallet is locked (its PIN is asked for). */
export default function useMarketActive(doorsOpen: boolean, locked: boolean) {
    const [marketActive, setMarketActive] = useState(doorsOpen);
    useEffect(() => {
        if (!doorsOpen) { setMarketActive(false); return; }
        if (marketActive) return;
        const go = () => setMarketActive(true);
        if (typeof window.requestIdleCallback === 'function') {
            const id = window.requestIdleCallback(go, { timeout: 1_000 });
            return () => window.cancelIdleCallback(id);
        }
        const t = window.setTimeout(go, 300);
        return () => window.clearTimeout(t);
    }, [doorsOpen]); // eslint-disable-line react-hooks/exhaustive-deps

    /** A refresh asked for in the moment between the doors opening and the browser being idle:
     *  balances may load at once (the reload that follows covers every source). */
    function wakeBalances() {
        if (doorsOpen && !marketActive && !locked) setMarketActive(true);
    }
    return {marketActive, wakeBalances};
}
