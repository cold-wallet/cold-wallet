// history/historyClock.ts — what time a point of the history is recorded at. A device's clock can be off by
// hours or years, or be changed while the wallet is open; a point at a wrong time can't be put right later,
// and thinning by a clock that is ahead loses points for good. So a point goes by a server's time (see
// web/serverTime), and by the device's clock only when no server answered: then it is kept as it is, and
// nothing is thinned by it.
import {useEffect, useRef} from "react";

/** What a server said the time was (ms), and the device's clock at that moment. */
export interface ServerTime {
    server: number;
    local: number;
}

export interface HistoryTime {
    at: number;
    /** a server's time (or the device's where no server is to be asked): points may be thinned by it */
    sure: boolean;
}

export interface HistoryClock {
    /** now; null while a server is being asked (after the wallet opened, or the device's clock jumped) */
    time(): HistoryTime | null;
}

export const ASK_EVERY = 60 * 60_000;
/** After no server answered (offline, it fails at once and costs nothing; a phone just woken up is often
 *  online a few seconds later). Twice as long after each such ask, up to ASK_AGAIN_AT_MOST: a server that
 *  answers but not with the time isn't asked four times a minute for good, and one back online after a
 *  while (no sleep: no jump of the clock) is asked again soon. */
export const ASK_AGAIN = 15_000;
export const ASK_AGAIN_AT_MOST = 2 * 60_000;
const LOOK_EVERY = 5_000;
/** The device's clock and the time that really passed (performance.now) parted by more than this since the
 *  last look: the clock was changed, or the device slept (performance.now stops then on some). The server is
 *  asked again. */
export const JUMP = 10_000;

interface Reading {
    date: number;
    passed: number;
}

/** `ask`: a server's time, null when none answered. None given: the device's clock is the one to go by. */
export default function useHistoryClock(ask: (() => Promise<ServerTime | null>) | undefined, active: boolean): HistoryClock {
    const state = useRef({
        /** the server's time less the device's */
        offset: null as number | null,
        /** the clocks at the last look */
        last: null as Reading | null,
        failed: false,
        /** the asks in a row no server answered */
        failures: 0,
        /** the opening of the wallet whose ask is on its way (one from before a lock isn't waited for) */
        asking: null as number | null,
        askAt: 0,
        opened: 0,
        /** how many jumps were seen: an answer asked for before the last one is of no use */
        jumps: 0,
    });
    const asks = useRef(ask);
    asks.current = ask;
    /** The device's clock now, and whether it jumped since the last look: then what the server said no longer
     *  holds, and it is asked again, and waited for. */
    const look = () => {
        const s = state.current;
        const date = Date.now(), passed = performance.now();
        const last = s.last;
        s.last = {date, passed};
        if (last && Math.abs((date - last.date) - (passed - last.passed)) > JUMP) {
            Object.assign(s, {offset: null, failed: false, failures: 0, askAt: 0});
            s.jumps++;
        }
        return date;
    };
    const clock = useRef<HistoryClock>({
        time() {
            if (!asks.current) return {at: Date.now(), sure: true};
            const s = state.current;
            const date = look();
            if (s.offset !== null) return {at: date + s.offset, sure: true};
            return s.failed ? {at: date, sure: false} : null;
        },
    });

    useEffect(() => {
        if (!ask || !active) return;
        const s = state.current;
        // (a jump while the wallet was closed went unseen)
        const opened = ++s.opened;
        Object.assign(s, {offset: null, last: null, failed: false, failures: 0, askAt: 0});
        let stopped = false;
        const tick = () => {
            look();
            if (s.asking === opened || performance.now() < s.askAt) return;
            s.asking = opened;
            const jumps = s.jumps;
            const answered = (time: ServerTime | null) => {
                if (stopped) return;
                // (a jump during the trip not seen yet is seen at the next look, and undoes what is set here)
                if (s.jumps !== jumps) {
                    // the clock jumped meanwhile (the answer, if any, can't be matched with it): asked again,
                    // and waited for, not taken as no answer
                    s.askAt = 0;
                    return;
                }
                if (time) s.offset = time.server - time.local;
                s.failed = !time;
                s.failures = time ? 0 : s.failures + 1;
                s.askAt = performance.now() + (time ? ASK_EVERY : Math.min(ASK_AGAIN * 2 ** (s.failures - 1), ASK_AGAIN_AT_MOST));
            };
            ask().then(answered, () => answered(null)).finally(() => { if (s.asking === opened) s.asking = null; });
        };
        tick();
        const timer = setInterval(tick, LOOK_EVERY);
        return () => {
            stopped = true;
            clearInterval(timer);
        };
    }, [ask, active]);

    return clock.current;
}
