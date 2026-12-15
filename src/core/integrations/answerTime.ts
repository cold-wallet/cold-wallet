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

/** `fetch`, given up after `ms`, also while its answer is read (it is read here, whole). */
export const fetchInTime = (ask: typeof fetch = fetch, ms = ANSWER_MS): typeof fetch => async (url, init) => {
    const signal = AbortSignal.timeout(ms);
    try {
        const response = await ask(url, {...init, signal});
        const body = await response.text();
        return new Response([204, 205, 304].includes(response.status) ? null : body, {status: response.status, headers: response.headers});
    } catch (e) {
        throw signal.aborted ? new Error(NO_ANSWER_IN_TIME) : e;
    }
};
