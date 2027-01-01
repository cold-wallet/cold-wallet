// integrations/stocks/useHeldPrices.ts — the prices of what is held from one source: every few seconds or minutes, only while
// anything is held and the wallet is open, later and later after failures (one just added is asked about once all the same);
// what is held kept for the next visit.
import {useEffect, useMemo, useRef, useState} from "react";
import useInterval from "../../utils/useInterval";
import StorageFactory from "../../domain/StorageFactory";
import type {StockPrices} from "./stocks";

export const STOCK_PRICES_MS = 5 * 60_000;
const TICK_MS = 15_000;
/** a price's age, and a pause after a failure, are counted from the answer, a little after the tick that asked: without this
 *  the tick they end at would find them not over yet (as in dueForPoll) */
const SLACK_MS = 5_000;
/** what is saved serves the next visit until the first answer: no need to encrypt it anew with every price
 *  (under 5 minutes, so that each of CoinGecko's is) */
const SAVE_MS = 4 * 60_000;
/** what is held may change a few times in a row: asked about once it has settled */
const SETTLE_MS = 500;
/** a click on refresh asks for no price that came less than this ago */
const JUST_CAME_MS = 10_000;

/** The wallet's own values, encrypted: the prices saved name what it holds. */
export interface WalletValues {
    storage: StorageFactory;
    /** what is saved there has been read (nothing is saved over it before that) */
    read: boolean;
}

export interface HeldPrices {
    prices: StockPrices;
    /** when each one's price last came on this visit */
    cameAt: { [id: string]: number };
    /** what came of asking about each on this visit, last; not after the wallet was locked, if it is to be asked anew */
    asked: { [id: string]: 'answered' | 'failed' };
    /** it couldn't be asked when it was to be, last: no answer is to come soon */
    heldBack: boolean;
    /** it had answered this wallet here before this visit: what it has no saved price of, it had none for then */
    answeredEarlier: boolean;
    /** asks for them now */
    refresh: () => Promise<void>;
}

export default function useHeldPrices({key, held, active, wallet, everyMs, retryMs, settleMs = SETTLE_MS, ask}: {
    /** what they are saved as */
    key: string;
    /** what is held, as the source calls it */
    held: string[];
    active: boolean;
    wallet: WalletValues;
    /** how often they are asked for */
    everyMs: number;
    /** after a failed request, one after another */
    retryMs: number[];
    /** how long what is held is to stay the same before it is asked about */
    settleMs?: number;
    /** The prices of `held`; one it has none for is left out. 'later': it can't be asked just now. Null: it failed. */
    ask: (held: string[], stillWanted: () => boolean) => Promise<StockPrices | 'later' | null>;
}): HeldPrices {
    const [saved, save] = wallet.storage.createStorageNullable<StockPrices>(key);
    // those that came on this visit, over the saved ones
    const [visit, setVisit] = useState<StockPrices>({});
    const [cameAt, setCameAt] = useState<HeldPrices['cameAt']>({});
    const [asked, setAsked] = useState<HeldPrices['asked']>({});
    const prices = useMemo(() => ({...saved, ...visit}), [saved, visit]);
    const [heldBack, setHeldBack] = useState(false);
    // (an answer is saved also when it has no price; as it was once the wallet was open, before any answer of this visit)
    const savedAtStart = useRef<boolean | null>(null);
    if (active && wallet.read) savedAtStart.current ??= saved !== null;
    const answeredEarlier = savedAtStart.current ?? saved !== null;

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
    /** those it was asked about since the wallet was opened, whatever came of it */
    const tried = useRef(new Set<string>());
    const busy = useRef(false);
    /** what was saved last on this visit: whose prices, and when */
    const lastSave = useRef({of: '', at: 0});
    /** (a time "in the future", the device's clock put back since, counts as long ago) */
    const isDue = (id: string) => {
        const age = Date.now() - (answeredAt.current.get(id) ?? 0);
        return age < 0 || age >= everyMs - SLACK_MS;
    };
    // (what came of it before the wallet was locked says nothing of now, hours later: as on the next visit, it is to be asked
    // first. While drawing, so that nothing is ever shown or recorded by it; a short lock changes nothing)
    const [wasActive, setWasActive] = useState(active);
    if (active !== wasActive) {
        setWasActive(active);
        if (active) setAsked((was) => Object.fromEntries(Object.entries(was).filter(([id]) => !isDue(id))));
    }
    useEffect(() => { tried.current.clear(); }, [active]);
    const wanted = () => latest.current.active && mounted.current && latest.current.held.some(isDue);

    async function load(): Promise<void> {
        if (busy.current || !wanted()) return;
        // (it pauses after a failure: only for one it was never asked about, or that would seem to be on its way all along)
        const pausing = Date.now() < notBefore.current - SLACK_MS;
        if (pausing && latest.current.held.every((id) => tried.current.has(id))) return;
        busy.current = true;
        try {
            const ids = [...new Set(latest.current.held)].sort();
            const answer = await latest.current.ask(ids, wanted);
            if (!mounted.current) return;
            setHeldBack(answer === 'later');
            if (answer === 'later') return;
            ids.forEach((id) => tried.current.add(id));
            const each = <T, >(of: string[], value: T) => Object.fromEntries(of.map((id) => [id, value]));
            const came = answer ? 'answered' : 'failed';
            // (the same again draws nothing anew)
            setAsked((was) => (ids.every((id) => was[id] === came) ? was : {...was, ...each(ids, came)}));
            if (!answer) {
                if (pausing) return; // (the pause goes on as it was)
                notBefore.current = Date.now() + retryMs[Math.min(failures.current, retryMs.length - 1)];
                failures.current += 1;
                return;
            }
            failures.current = 0;
            notBefore.current = 0;
            ids.forEach((id) => answeredAt.current.set(id, Date.now()));
            // (one it now leaves out keeps the price it had, with its time: by that it is no longer relied on)
            const all = {...latest.current.prices, ...answer};
            if (Object.keys(answer).length) {
                setVisit((was) => ({...was, ...answer}));
                setCameAt((was) => ({...was, ...each(Object.keys(answer), Date.now())}));
            }
            const toSave = [...new Set(latest.current.held)].filter((id) => all[id]).sort();
            const sinceSave = Date.now() - lastSave.current.at;
            const isNew = toSave.join(',') !== lastSave.current.of || sinceSave < 0 || sinceSave >= SAVE_MS;
            if (latest.current.read && isNew) {
                lastSave.current = {of: toSave.join(','), at: Date.now()};
                latest.current.save(Object.fromEntries(toSave.map((id) => [id, all[id]])));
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
        const t = setTimeout(() => void loadNow.current(), settleMs);
        return () => clearTimeout(t);
    }, [active, heldKey, settleMs]);
    useInterval(() => void loadNow.current(), active && heldKey ? TICK_MS : null);

    const refresh = async () => {
        answeredAt.current.forEach((at, id) => { if (Math.abs(Date.now() - at) >= JUST_CAME_MS) answeredAt.current.delete(id); });
        notBefore.current = 0;
        await load();
    };
    return {prices, cameAt, asked, heldBack, answeredEarlier, refresh};
}
