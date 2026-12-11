// history/useBalanceHistory.ts — records the open wallet's balances and prices every 15 minutes (see
// balanceHistory and snapshot): a few seconds after it is opened what there is so far, then a fuller point in
// its place as more loads (a short visit, on a phone, records something too). A point that can't be kept is only a warning in the console. It says how many
// were saved, so what is shown from the history (see useStoredHistory) can be read again.
// A point's time is a server's (see historyClock). How long it has waited goes by performance.now: the device's
// clock may be put back, and the history would stand still until it caught up.
import {useEffect, useRef, useState} from "react";
import useInterval from "../utils/useInterval";
import type {HistoryStore} from "../domain/HistoryStore";
import useHistoryClock, {ServerTime} from "./historyClock";
import {POINT_EVERY} from "./balanceHistory";
import type {Snapshot} from "./snapshot";

const LOOK_EVERY = 5_000;
/** A wallet just opened (or just put in another's place) settles first. */
const SETTLE = 3_000;
/** What hasn't loaded this soon after opening isn't waited for: a point with something missing is recorded,
 *  and a fuller one takes its place as more loads. */
export const FIRST_POINT_AFTER = 10_000;
/** While the wallet is loading, a fuller point is looked for at each look; after that, and after a point
 *  that couldn't be saved, only so often. */
const LOADING = 60_000;
const TRY_AGAIN = 30_000;
/** After this many failed saves in a row (no storage at all, a full disk) a point is tried once in 15
 *  minutes, and only the first failure is told in the console. */
const FAILURES_BEFORE_PAUSE = 3;

interface Recorded {
    slot: number;
    /** nothing more was on its way */
    settled: boolean;
    /** how many sources it holds as they are now (not kept as last read, see HistoryPoint.kept) */
    sources: number;
    /** how many prices came on this visit (not taken from an earlier point, see HistoryPoint.borrowed) */
    prices: number;
    /** the balances entered by hand, as they were */
    manual: unknown;
    /** its time was the device's: one at a server's takes its place as soon as there is one */
    unsure: boolean;
    /** when it was last tried to record a point (performance.now) */
    at: number;
    failed?: boolean;
}

export default function useBalanceHistory({serverTime, store, historyKey, open, since, manual, take}: {
    /** a server's time (see historyClock), asked only while a history is recorded; none: the device's */
    serverTime: (() => Promise<ServerTime | null>) | undefined;
    store: HistoryStore | undefined;
    /** the open wallet's; null: no wallet is open, or it has none yet */
    historyKey: string | null;
    /** the wallet is open and its balances may load */
    open: boolean;
    /** changes when its balances start loading anew (it was opened, or a backup of it took its place):
     *  they are waited for again */
    since: unknown;
    /** the balances entered by hand: a change of these is recorded at once */
    manual: unknown;
    /** what there is to record now: `now` by the device's clock (as the refresh timings go), `at` the
     *  point's time; `waited`: what is still missing isn't waited for */
    take: (now: number, waited: boolean, at: number) => Snapshot | null;
}): number {
    const active = open && !!store && !!historyKey;
    const clock = useHistoryClock(serverTime, active);
    const openedAt = useRef(0);
    const last = useRef<Recorded | null>(null);
    const saving = useRef(false);
    const failures = useRef(0);
    // how many points were saved since the page opened: the history shown is read again after each
    const [saved, setSaved] = useState(0);
    useEffect(() => {
        openedAt.current = performance.now();
        last.current = null;
    }, [active, historyKey, since]);

    useInterval(() => {
        if (!store || !historyKey || saving.current) return;
        const passed = performance.now();
        if (passed - openedAt.current < SETTLE) return;
        const time = clock.time();
        if (!time) return;
        const {at, sure} = time;
        const slot = Math.floor(at / POINT_EVERY);
        const before = last.current?.slot === slot ? last.current : null;
        const changed = !!before && (before.manual !== manual || (before.unsure && sure));
        const loading = passed - openedAt.current < LOADING;
        if (before && !changed) {
            if (before.settled) return;
            if ((before.failed || !loading) && passed - before.at < TRY_AGAIN) return;
        }
        const snapshot = take(Date.now(), passed - openedAt.current >= FIRST_POINT_AFTER, at);
        if (!snapshot) return;
        const {settled, point: {sources: all, kept, prices: allPrices, borrowed}} = snapshot;
        const sources = all.length - (kept?.length ?? 0);
        const prices = allPrices.size - (borrowed?.length ?? 0);
        // (only a fuller one: one more source read again or price come, or nothing more on its way)
        if (before && !changed && !before.failed && !settled && sources <= before.sources && prices <= before.prices) {
            before.at = passed;
            return;
        }
        const recorded: Recorded = {slot, settled, sources, prices, manual, unsure: !sure, at: passed};
        last.current = recorded;
        saving.current = true;
        const point = sure ? snapshot.point : {...snapshot.point, unsure: true};
        store.add(historyKey, point, snapshot.balances).then(() => {
            failures.current = 0;
            setSaved((n) => n + 1);
        }, (e) => {
            if (++failures.current === 1) console.warn('history: could not save a point', e);
            Object.assign(recorded, {settled: failures.current >= FAILURES_BEFORE_PAUSE, failed: true});
        }).finally(() => { saving.current = false; });
    }, active ? LOOK_EVERY : null);
    return saved;
}
