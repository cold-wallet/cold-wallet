// utils/useServerTime.ts — keeps the app's clock (appClock) put right while the wallet is open: a server is
// asked for the time at once, then every hour, and again whenever the device's clock jumps.
import {useEffect} from "react";
import appClock, {ServerTime} from "./appClock";

export const ASK_EVERY = 60 * 60_000;
/** after no server answered */
export const ASK_AGAIN = 60_000;
const LOOK_EVERY = 5_000;
/** The device's clock and the time that really passed (performance.now) part by more than this between two
 *  looks: the clock was changed, or the device slept (performance.now stops then on some). Either way a
 *  server is asked again. */
export const JUMP = 10_000;

/** `ask`: a server's time, null when none answered. None given: the device's clock is taken as it is. */
export default function useServerTime(ask: (() => Promise<ServerTime | null>) | undefined, active: boolean) {
    useEffect(() => {
        if (!ask) {
            appClock.trustDevice();
            return;
        }
        if (!active) return;
        // (a jump while the wallet was closed went unseen)
        appClock.forget();
        let stopped = false;
        let asking = false;
        let askAt = 0;
        /** how many jumps there were: an answer asked for before the last one is of no use */
        let jumps = 0;
        let date = Date.now();
        let passed = performance.now();

        const look = () => {
            const nextDate = Date.now(), nextPassed = performance.now();
            if (Math.abs((nextDate - date) - (nextPassed - passed)) > JUMP) {
                jumps++;
                appClock.forget();
                askAt = 0;
            }
            date = nextDate;
            passed = nextPassed;
            if (asking || nextDate < askAt) return;
            asking = true;
            const asked = jumps;
            const answered = (time: ServerTime | null) => {
                if (stopped || asked !== jumps) return;
                if (time) appClock.set(time);
                askAt = Date.now() + (time ? ASK_EVERY : ASK_AGAIN);
            };
            ask().then(answered, () => answered(null)).finally(() => { asking = false; });
        };
        look();
        const timer = setInterval(look, LOOK_EVERY);
        return () => {
            stopped = true;
            clearInterval(timer);
        };
    }, [ask, active]);
}
