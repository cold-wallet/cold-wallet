// integrations/answerTime.ts — how long an answer is waited for. A request that never ends holds back each later one of
// the same data: a new one isn't sent while it is on its way, and a click joins it. Given up, it is retried as any failure.

/** An answer of balances or prices (tens of kB): as ccxt waits, and the public nodes of the networks. */
export const ANSWER_MS = 10_000;
/** A list of megabytes (the markets, the coin directory), on a slow phone too. */
export const LIST_MS = 60_000;
/** What is said of one given up: the browsers' own words differ. */
export const NO_ANSWER_IN_TIME = 'no answer in time';

/** For axios: given up after `ms`, in our words. */
export const inTime = (ms = ANSWER_MS) => ({timeout: ms, timeoutErrorMessage: NO_ANSWER_IN_TIME});

/** A signal that stops a request after `ms`, or as soon as the caller's own one does. With a timer, not
 *  AbortSignal.timeout or .any: browsers still in use lack them (Safari before 16, as in MetaMask's on iOS 15). `late`:
 *  the time ran out; `done`: the request is over, nothing waits for it any more. */
export function giveUpAfter(ms: number, own?: AbortSignal | null) {
    const stop = new AbortController();
    let late = false;
    const timer = setTimeout(() => { late = true; stop.abort(); }, ms);
    const follow = () => stop.abort(own?.reason);
    if (own?.aborted) follow();
    else own?.addEventListener('abort', follow);
    return {
        signal: stop.signal,
        late: () => late,
        done: () => { clearTimeout(timer); own?.removeEventListener('abort', follow); },
    };
}

/** `fetch`, given up after `ms`, also while its answer is read (it is read here, whole). A signal of the caller's
 *  stops it too, and is said as its own. */
export const fetchInTime = (ask: typeof fetch = fetch, ms = ANSWER_MS): typeof fetch => async (url, init) => {
    const giving = giveUpAfter(ms, init?.signal);
    try {
        const response = await ask(url, {...init, signal: giving.signal});
        const body = await response.text();
        return new Response([204, 205, 304].includes(response.status) ? null : body, {status: response.status, headers: response.headers});
    } catch (e) {
        throw giving.late() ? new Error(NO_ANSWER_IN_TIME) : e;
    } finally {
        giving.done();
    }
};
