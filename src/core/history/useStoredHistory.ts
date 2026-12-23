// history/useStoredHistory.ts — the open wallet's balance history as kept on this device, for what the
// dashboard shows from it (the change of the total). Read when the wallet is opened and after each point
// saved; none while no wallet is open (locked: nothing of it stays in memory), nor while it is being read.
// One that can't be read is empty: nothing waits for it (UNREADABLE: nor does anything say it will grow).
import {useEffect, useState} from "react";
import type {HistoryStore} from "../domain/HistoryStore";
import {type BalanceHistory, emptyHistory} from "./balanceHistory";

/** what a history that can't be read is read as (one saved by a newer version, or no storage) */
export const UNREADABLE: BalanceHistory = emptyHistory();

export default function useStoredHistory(store: HistoryStore | undefined, historyKey: string | null, saved: number): BalanceHistory | null {
    const [history, setHistory] = useState<{ key: string; history: BalanceHistory } | null>(null);
    useEffect(() => {
        if (!store || !historyKey) {
            setHistory(null);
            return;
        }
        let current = true;
        store.read(historyKey).then(
            (h) => { if (current) setHistory({key: historyKey, history: h}); },
            // (one saved by a newer version, or no storage: nothing is shown from it)
            (e) => {
                console.warn('history: could not be read', e);
                if (current) setHistory({key: historyKey, history: UNREADABLE});
            },
        );
        return () => { current = false; };
    }, [store, historyKey, saved]);
    // (another wallet's, until this one's is read)
    return history && history.key === historyKey ? history.history : null;
}
