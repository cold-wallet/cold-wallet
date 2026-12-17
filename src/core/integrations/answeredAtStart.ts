// integrations/answeredAtStart.ts — whether an exchange's market data (its prices, its market list) is still
// waited for at start (see components/OnStartupLoader). It has answered once its data came, or once it failed
// FAILURES_TO_STOP_WAITING times before that: an exchange that turns the device's address away (Binance in
// the US, whose refusal a page sees only as a failed request) isn't waited for, while one request lost on the
// way is (its retry comes 15 s after it).
import {useRef, useState} from "react";

/** failures, with no answer yet, after which a source isn't waited for at start: its first try and the retry
 *  after it */
export const FAILURES_TO_STOP_WAITING = 2;

/** `answered`, and what to call when its data came (`ok`) or a try failed (`failed`). `saved`: its data was saved
 *  on an earlier visit (a market list is), so it is not waited for at all. */
export function useAnsweredAtStart(saved = false) {
    const [answered, setAnswered] = useState(saved);
    const failures = useRef(0);
    return {
        answered,
        ok: () => setAnswered(true),
        failed: () => {
            failures.current += 1;
            if (failures.current >= FAILURES_TO_STOP_WAITING) setAnswered(true);
        },
    };
}
