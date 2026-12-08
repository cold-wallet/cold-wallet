// history/useBalanceHistory.ts — records the open wallet's balances and prices every 15 minutes (see
// balanceHistory and snapshot). A point that can't be kept is only a warning in the console. It says how many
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
/** What hasn't loaded this long after opening isn't waited for (as with the dashboard's "syncing"). */
export const WAIT_FOR_ALL = 60_000;
/** After a point with something missing, or one that couldn't be saved: the next look for a better one. */
const TRY_AGAIN = 30_000;
/** After this many failed saves in a row (no storage at all, a full disk) a point is tried once in 15
 *  minutes, and only the first failure is told in the console. */
const FAILURES_BEFORE_PAUSE = 3;

interface Recorded {
    slot: number;
    /** nothing more was on its way */
    settled: boolean;
    /** how many sources it holds */
    sources: number;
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
        if (before && !changed) {
            if (before.settled) return;
            if (passed - before.at < TRY_AGAIN) return;
        }
        const snapshot = take(Date.now(), passed - openedAt.current >= WAIT_FOR_ALL, at);
        if (!snapshot) return;
        const {settled, point: {sources}} = snapshot;
        if (before && !changed && !before.failed && !settled && sources.length <= before.sources) {
            before.at = passed;
            return;
        }
        const recorded: Recorded = {slot, settled, sources: sources.length, manual, unsure: !sure, at: passed};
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
