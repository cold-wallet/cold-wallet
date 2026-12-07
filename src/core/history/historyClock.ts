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
/** after no server answered */
export const ASK_AGAIN = 60_000;
const LOOK_EVERY = 5_000;
/** The device's clock and the time that really passed (performance.now) parted by more than this since a
 *  server was asked: the clock was changed, or the device slept (performance.now stops then on some). The
 *  server is asked again. */
export const JUMP = 10_000;

interface Measured {
    offset: number;
    date: number;
    passed: number;
}

/** `ask`: a server's time, null when none answered. None given: the device's clock is the one to go by. */
export default function useHistoryClock(ask: (() => Promise<ServerTime | null>) | undefined, active: boolean): HistoryClock {
    const state = useRef({measured: null as Measured | null, failed: false, asking: false, askAt: 0});
    const asks = useRef(ask);
    asks.current = ask;
    const clock = useRef<HistoryClock>({
        time() {
            const date = Date.now();
            if (!asks.current) return {at: date, sure: true};
            const s = state.current;
            const m = s.measured;
            if (m && Math.abs((date - m.date) - (performance.now() - m.passed)) <= JUMP) return {at: date + m.offset, sure: true};
            if (m) {
                // it jumped: the server is asked again, and waited for
                s.measured = null;
                s.failed = false;
                s.askAt = 0;
            }
            return s.failed ? {at: date, sure: false} : null;
        },
    });

    useEffect(() => {
        if (!ask || !active) return;
        const s = state.current;
        // (a jump while the wallet was closed went unseen)
        Object.assign(s, {measured: null, failed: false, askAt: 0});
        let stopped = false;
        const look = () => {
            clock.current.time(); // sees a jump
            if (s.asking || performance.now() < s.askAt) return;
            s.asking = true;
            const answered = (time: ServerTime | null) => {
                if (stopped) return;
                if (time) s.measured = {offset: time.server - time.local, date: Date.now(), passed: performance.now()};
                s.failed = !time;
                s.askAt = performance.now() + (time ? ASK_EVERY : ASK_AGAIN);
            };
            ask().then(answered, () => answered(null)).finally(() => { s.asking = false; });
        };
        look();
        const timer = setInterval(look, LOOK_EVERY);
        return () => {
            stopped = true;
            clearInterval(timer);
        };
    }, [ask, active]);

    return clock.current;
}
