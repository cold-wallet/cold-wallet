// integrations/stocks/useHeldPrices.ts — the prices of what is held from one source: every 5 minutes, only while anything is
// held and the wallet is open, later and later after failures; what is held kept for the next visit.
import {useEffect, useMemo, useRef, useState} from "react";
import useInterval from "../../utils/useInterval";
import StorageFactory from "../../domain/StorageFactory";
import type {StockPrices} from "./stocks";

export const STOCK_PRICES_MS = 5 * 60_000;
const TICK_MS = 15_000;
/** the holdings of a wallet come one after another as it opens: asked for once they have settled */
const SETTLE_MS = 500;

/** The wallet's own values, encrypted: the prices saved name what it holds. */
export interface WalletValues {
    storage: StorageFactory;
    /** what is saved there has been read (nothing is saved over it before that) */
    read: boolean;
}

export default function useHeldPrices({key, held, active, wallet, retryMs, ask}: {
    /** what they are saved as */
    key: string;
    /** what is held, as the source calls it */
    held: string[];
    active: boolean;
    wallet: WalletValues;
    /** after a failed request, one after another */
    retryMs: number[];
    /** The prices of `held`; one it has none for is left out. 'later': it can't be asked just now. Null: it failed. */
    ask: (held: string[], stillWanted: () => boolean) => Promise<StockPrices | 'later' | null>;
}): StockPrices {
    const [saved, save] = wallet.storage.createStorage<StockPrices>(key, () => ({}));
    // those that came on this visit, over the saved ones
    const [visit, setVisit] = useState<StockPrices>({});
    const prices = useMemo(() => ({...saved, ...visit}), [saved, visit]);

    // (the latest, for an answer that comes after a later render)
    const latest = useRef({held, active, read: wallet.read, prices, save, ask});
    latest.current = {held, active, read: wallet.read, prices, save, ask};
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);

    /** when it last answered about each, with a price or without */
    const answeredAt = useRef(new Map<string, number>());
    const notBefore = useRef(0);
    const failures = useRef(0);
    const busy = useRef(false);
    /** (a time "in the future", the device's clock put back since, counts as long ago) */
    const isDue = (id: string) => {
        const age = Date.now() - (answeredAt.current.get(id) ?? 0);
        return age < 0 || age >= STOCK_PRICES_MS;
    };
    const wanted = () => latest.current.active && mounted.current && latest.current.held.some(isDue);

    async function load(): Promise<void> {
        if (busy.current || !wanted() || Date.now() < notBefore.current) return;
        busy.current = true;
        try {
            const asked = [...new Set(latest.current.held)].sort();
            const answer = await latest.current.ask(asked, wanted);
            if (answer === 'later' || !mounted.current) return;
            if (!answer) {
                notBefore.current = Date.now() + retryMs[Math.min(failures.current, retryMs.length - 1)];
                failures.current += 1;
                return;
            }
            failures.current = 0;
            asked.forEach((id) => answeredAt.current.set(id, Date.now()));
            // (one it now leaves out keeps the price it had, with its time: by that it is no longer relied on)
            const all = {...latest.current.prices, ...answer};
            setVisit((was) => ({...was, ...answer}));
            if (latest.current.read) {
                latest.current.save(Object.fromEntries(latest.current.held.filter((id) => all[id]).map((id) => [id, all[id]])));
            }
        } finally {
            busy.current = false;
        }
        // (one added while the request was on its way)
        if (wanted()) void load();
    }
    const loadNow = useRef(load);
    loadNow.current = load;

    const heldKey = [...held].sort().join(',');
    useEffect(() => {
        if (!active || !heldKey) return;
        const t = setTimeout(() => void loadNow.current(), SETTLE_MS);
        return () => clearTimeout(t);
    }, [active, heldKey]);
    useInterval(() => void loadNow.current(), active && heldKey ? TICK_MS : null);

    return prices;
}
