// history/usePointsDue.ts — a point is recorded at a server's time (see historyClock), which is often a moment
// ahead of the device's clock (a server's time is in whole seconds), and more where that clock is behind.
// What is counted from the history leaves such a point out until it has come (see totalChanges,
// historySeries); counted as it is read, right after the point is saved, it would stay out until the next one
// (a quarter of an hour), and a history of two points would have no History view meanwhile. This says when
// such a point has come: a number that grows each time, for what is counted from the history to be counted
// again.
import {useEffect, useState} from "react";
import type {BalanceHistory} from "./balanceHistory";

/** A point further ahead than this is from a clock that was wrong (see historyClock): not waited for. */
const WAIT_AT_MOST = 15 * 60_000;

export default function usePointsDue(history: BalanceHistory | null): number {
    const [due, setDue] = useState(0);
    useEffect(() => {
        if (!history) return;
        const now = Date.now();
        const next = Math.min(...history.points.map((p) => p.at).filter((at) => at > now && at - now <= WAIT_AT_MOST));
        if (!Number.isFinite(next)) return;
        const t = setTimeout(() => setDue((n) => n + 1), next - now + 1);
        return () => clearTimeout(t);
    }, [history, due]);
    return due;
}
