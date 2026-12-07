// history/useBalanceHistory.ts — records the open wallet's balances and prices every 15 minutes (see
// balanceHistory and snapshot). Nothing is shown; a point that can't be kept is only a warning in the console.
import {useEffect, useRef} from "react";
import useInterval from "../utils/useInterval";
import type {HistoryStore} from "../domain/HistoryStore";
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
    /** when it was last tried to record a point */
    at: number;
    failed?: boolean;
}

export default function useBalanceHistory({store, historyKey, open, since, manual, take}: {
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
    /** what there is to record now; `waited`: what is still missing isn't waited for */
    take: (now: number, waited: boolean) => Snapshot | null;
}) {
    const active = open && !!store && !!historyKey;
    const openedAt = useRef(0);
    const last = useRef<Recorded | null>(null);
    const saving = useRef(false);
    const failures = useRef(0);
    useEffect(() => {
        openedAt.current = Date.now();
        last.current = null;
    }, [active, historyKey, since]);

    useInterval(() => {
        if (!store || !historyKey || saving.current) return;
        const now = Date.now();
        if (now - openedAt.current < SETTLE) return;
        const slot = Math.floor(now / POINT_EVERY);
        const before = last.current?.slot === slot ? last.current : null;
        const changed = !!before && before.manual !== manual;
        if (before && !changed) {
            if (before.settled) return;
            if (now - before.at < TRY_AGAIN) return;
        }
        const snapshot = take(now, now - openedAt.current >= WAIT_FOR_ALL);
        if (!snapshot) return;
        const {settled, point: {sources}} = snapshot;
        if (before && !changed && !before.failed && !settled && sources.length <= before.sources) {
            before.at = now;
            return;
        }
        const recorded: Recorded = {slot, settled, sources: sources.length, manual, at: now};
        last.current = recorded;
        saving.current = true;
        store.add(historyKey, snapshot.point, snapshot.balances).then(() => { failures.current = 0; }, (e) => {
            if (++failures.current === 1) console.warn('history: could not save a point', e);
            Object.assign(recorded, {settled: failures.current >= FAILURES_BEFORE_PAUSE, failed: true});
        }).finally(() => { saving.current = false; });
    }, active ? LOOK_EVERY : null);
}
