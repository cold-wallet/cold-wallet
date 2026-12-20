/** Failure codes of ccxtConnector.loadUserData that won't pass on a retry: the exchange rejected the
 *  keys (or they lack a permission), or ccxt doesn't know the exchange. */
export const CCXT_REJECTED = 401;
export const CCXT_UNKNOWN_EXCHANGE = 404;
/** It couldn't be reached, or is too busy to answer: nothing is known of the keys. */
export const CCXT_NO_ANSWER = 503;
/** It is there, but doesn't let a page in a browser read its answers. (Looked into only where
 *  it hasn't answered before; no status an exchange answers with.) */
export const CCXT_CLOSED = -1;
/** It turned down the time the request was made at. */
export const CCXT_CLOCK = -2;
/** The keys have characters a request can't carry (another keyboard layout): nothing was sent. */
export const CCXT_LETTERS = -3;
/** Not all it asks for was given: its balances weren't asked for. */
export const CCXT_MISSING = -4;
/** It asks for something the app has no field for (a user id, a wallet's key). */
export const CCXT_UNSUPPORTED = -5;
/** The secret isn't in the form this exchange gives it in: no request could be signed, and none was sent. */
export const CCXT_UNSIGNED = -6;
/** Our proxy didn't ask it: it failed or can't be reached; it has too many requests; or too many keys the exchange
 *  doesn't know came from here, and it passes on none for a while. Nothing is known of the exchange or the keys. */
export const CCXT_PROXY_FAILED = -7;
export const CCXT_PROXY_BUSY = -8;
export const CCXT_PROXY_STOPPED = -9;
/** The keys are limited to IP addresses: ours, that of the proxy, or this device's isn't one of them. */
export const CCXT_OUR_ADDRESS = -10;
export const CCXT_YOUR_ADDRESS = -11;
/** The key isn't of the kind ccxt signs with for this exchange (Gemini: an account's, not a master key): nothing was sent. */
export const CCXT_ACCOUNT_KEY = -12;

/** Where an exchange says only by a code that it says no: what it says when all is well (ccxt throws only for the codes
 *  it knows of these). HTX's newer answers (its futures v5) have no `status`, only a code; HashKey's come as all is well. */
const FINE_CODES: Record<string, string[]> = {htx: ['200'], hashkey: ['0', '0000']};

/** How an answer to a question about the account says no where ccxt lets it pass: none of the exchanges sends these when
 *  all is well. An answer with none of them is taken as it is: many say nothing when all is well (a list, or the coins
 *  themselves). Null: it doesn't say no. */
export function refusalIn(name: string, answer: unknown): string | null {
    // (Bitfinex: ["error", 10100, "apikey: invalid"])
    if (Array.isArray(answer)) return answer[0] === 'error' ? 'an error' : null;
    if (!answer || typeof answer !== 'object') return null;
    const said = answer as Record<string, unknown>;
    if (said.success === false) return 'success: false';
    if (said.status === 'error') return 'status: error';
    // (Coinone: "0" when all is well; P2B: "")
    if (said.errorCode !== undefined && said.errorCode !== null && !['', '0'].includes(String(said.errorCode))) return `errorCode ${said.errorCode}`;
    const fine = Object.prototype.hasOwnProperty.call(FINE_CODES, name) ? FINE_CODES[name] : null;
    // (HTX's older answers say it by their `status`)
    if (fine && !('status' in said) && 'code' in said && !fine.includes(String(said.code))) return `code ${said.code}`;
    return null;
}

/** Those whose own reading of an answer takes every one that isn't 200 for an error of the exchange, whatever it says. */
const STATUS_FIRST = new Set(['deepcoin']);

/** Where an exchange's own reading of its answers takes any that isn't 200 for an error of its own (Deepcoin), its status
 *  says first what is known by it, as ccxt reads it for the others: keys turned down (401), too many requests (429), not
 *  there now (5xx); and an answer that is no data is left to be found as such. */
export function statusFirst(name: string, instance: { handleErrors?: unknown }): void {
    const own = instance.handleErrors;
    if (!STATUS_FIRST.has(name) || typeof own !== 'function') return;
    instance.handleErrors = function (this: unknown, ...answered: unknown[]) {
        const [status, , , , , , said] = answered;
        const byStatus = status === 401 || status === 429 || Number(status) >= 500;
        // (none of its own: ccxt goes on to what the status says)
        if (byStatus || !said || typeof said !== 'object') return undefined;
        return own.apply(this, answered);
    };
}

/** The answer an error came of, as it came (see tieAnswers): none where nothing was answered. */
export function answerOf(e: unknown): string | undefined {
    const answer = e && typeof e === 'object' ? (e as { answer?: unknown }).answer : undefined;
    return typeof answer === 'string' ? answer : undefined;
}

/** Gives an error the answer it came of, as it came. ccxt keeps only the last answer of all (last_http_response),
 *  which, with questions asked at once or one that got no answer, may be another's. It looks at each answer for what
 *  is wrong right as it reads it: there, the answer is that one's own. */
export function tieAnswers(instance: { handleErrors?: unknown, handleHttpStatusCode?: unknown }): void {
    const tie = (method: 'handleErrors' | 'handleHttpStatusCode', body: number) => {
        const check = instance[method];
        if (typeof check !== 'function') return;
        instance[method] = function (this: unknown, ...answered: unknown[]) {
            try {
                return check.apply(this, answered);
            } catch (e) {
                told(e, answered[body]);
                throw e;
            }
        };
    };
    tie('handleErrors', 5);
    tie('handleHttpStatusCode', 4);
}

/** (not counted among its own: it isn't written out with it) */
export function told(e: unknown, answer: unknown): void {
    if (!e || typeof e !== 'object' || answerOf(e) !== undefined || answer === undefined || answer === null) return;
    Object.defineProperty(e, 'answer', {value: typeof answer === 'string' ? answer : JSON.stringify(answer), enumerable: false});
}
