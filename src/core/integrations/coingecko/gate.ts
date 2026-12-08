// integrations/coingecko/gate.ts — one pace for every request to CoinGecko's free API, whichever part of
// the app sends it: the held coins' prices, the coin list, the exchange rates, MetaMask's check of a token.
// After any request that failed (most often a 429: too many requests) none goes for a while, and the
// requests that can wait go a little apart from the others instead of all at once.
// (it imports nothing: the test setup resets it before any module a test mocks is loaded)

/** CoinGecko's keyless API rate-limits hard: after a failed request it is left alone this long. */
export const COINGECKO_FAILURE_PAUSE_MS = 60_000;

/** a request that can wait its turn goes at least this long after any other */
export const COINGECKO_GAP_MS = 1_000;

let pausedUntil = 0;
let lastSent = 0;

/** How long until CoinGecko may be asked again after a failure; 0: it may be now. (A pause "in the
 *  future" after the device's clock was put back is no longer than a pause.) */
export function coinGeckoPausedFor(now = Date.now()): number {
    return Math.min(Math.max(0, pausedUntil - now), COINGECKO_FAILURE_PAUSE_MS);
}

/** A request to CoinGecko is on its way. */
export function coinGeckoSent(now = Date.now()) {
    lastSent = now;
}

/** A request to CoinGecko failed: none goes for COINGECKO_FAILURE_PAUSE_MS. */
export function coinGeckoFailed(now = Date.now()) {
    pausedUntil = now + COINGECKO_FAILURE_PAUSE_MS;
}

/** For a request that can wait its turn: waits until COINGECKO_GAP_MS after the last request, then says
 *  whether it may go, and if so counts it as sent. It may not during the pause after a failure: then it
 *  isn't sent, and isn't a failure of its own. */
export async function coinGeckoTurn(): Promise<boolean> {
    for (;;) {
        const now = Date.now();
        if (coinGeckoPausedFor(now) > 0) return false;
        // (one sent "in the future", before the device's clock was put back, counts as sent now)
        if (lastSent > now) lastSent = now;
        const wait = lastSent + COINGECKO_GAP_MS - now;
        if (wait <= 0) {
            coinGeckoSent(now);
            return true;
        }
        // (another request may take the turn meanwhile: then this one waits for the next)
        await new Promise((resolve) => setTimeout(resolve, wait));
    }
}

/** No pause and no request sent yet, as at the start of the app: for each test. */
export function resetCoinGeckoGateForTests() {
    pausedUntil = 0;
    lastSent = 0;
}
