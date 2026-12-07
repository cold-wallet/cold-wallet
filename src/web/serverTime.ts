// serverTime — what time it is by this site's server, for the balance history (core/history/historyClock):
// the Date header of a file of the site (a page may read it only from its own site), with Age, how long the
// CDN has kept that answer.
import type {ServerTime} from "../core/history/historyClock";

/** An answer that took longer says too little about when it was given (half of it at most is the error; the
 *  history needs the minute). */
const MAX_TRIP = 20_000;
/** The device's clock and the time that really passed part by more than this during the trip: the clock was
 *  changed meanwhile, and the answer can't be matched with it. */
const TRIP_SKEW = 1_000;
/** an answer from before this is broken, not the time */
const NOT_BEFORE = Date.UTC(2026, 0, 1);
/** a small file of the site (in public/), asked for its headers alone */
export const TIME_FILE = 'manifest.json';

export default async function serverTime(): Promise<ServerTime | null> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), MAX_TRIP);
    try {
        const sent = Date.now(), sentPassed = performance.now();
        const res = await fetch(new URL(TIME_FILE, document.baseURI).href, {method: 'HEAD', cache: 'no-store', signal: abort.signal});
        const got = Date.now(), trip = performance.now() - sentPassed;
        if (!res.ok || trip > MAX_TRIP || Math.abs((got - sent) - trip) > TRIP_SKEW) return null;
        // both in whole seconds: the middle of the second
        const date = Date.parse(res.headers.get('date') ?? '');
        const age = Number(res.headers.get('age') ?? 0) || 0;
        const server = date + age * 1000 + 500;
        if (!Number.isFinite(server) || server < NOT_BEFORE) return null;
        // (the answer was given about halfway through the trip)
        return {server, local: (sent + got) / 2};
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}
