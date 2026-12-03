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

interface Recorded {
    slot: number;
    complete: boolean;
    /** the balances entered by hand, as they were */
    manual: unknown;
    /** when it was last tried to record a point */
    at: number;
    failed?: boolean;
}

export default function useBalanceHistory({store, historyKey, open, manual, take}: {
    store: HistoryStore | undefined;
    /** the open wallet's; null: no wallet is open, or it has none yet */
    historyKey: string | null;
    /** the wallet is open and its balances may load */
    open: boolean;
    /** the balances entered by hand: a change of these is recorded at once */
    manual: unknown;
    /** what there is to record now; `waited`: what is still missing isn't waited for */
    take: (now: number, waited: boolean) => Snapshot | null;
}) {
    const active = open && !!store && !!historyKey;
    const openedAt = useRef(0);
    const last = useRef<Recorded | null>(null);
    const saving = useRef(false);
    useEffect(() => {
        openedAt.current = Date.now();
        last.current = null;
    }, [active, historyKey]);

    useInterval(() => {
        if (!store || !historyKey || saving.current) return;
        const now = Date.now();
        if (now - openedAt.current < SETTLE) return;
        const slot = Math.floor(now / POINT_EVERY);
        const before = last.current?.slot === slot ? last.current : null;
        const changed = !!before && before.manual !== manual;
        if (before && !changed) {
            if (before.complete) return;
            if (now - before.at < TRY_AGAIN) return;
        }
        const snapshot = take(now, now - openedAt.current >= WAIT_FOR_ALL);
        if (!snapshot) return;
        if (before && !changed && !before.failed && !snapshot.complete) {
            before.at = now;
            return;
        }
        const recorded: Recorded = {slot, complete: snapshot.complete, manual, at: now};
        last.current = recorded;
        saving.current = true;
        store.add(historyKey, snapshot.point, snapshot.balances).catch((e) => {
            console.warn('history: could not save a point', e);
            Object.assign(recorded, {complete: false, failed: true});
        }).finally(() => { saving.current = false; });
    }, active ? LOOK_EVERY : null);
}
