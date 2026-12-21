// integrations/ccxt/exchangeProxy.ts — how an exchange is reached from a page in a browser: directly, or, where it
// lets no page read its answers, through our proxy (see proxy/handler).
import {PROXY_HOSTS} from "../../../../proxy/exchanges";
import {LOCAL_PATH} from "../../../../proxy/localPath";
import {UNKNOWN_KEYS} from "../../../../proxy/reasons";
import {sendableHeaders} from "../sendable";
import {ccxtName} from "./ccxtNames";
import {CCXT_PROXY_BUSY, CCXT_PROXY_FAILED, CCXT_PROXY_STOPPED} from "./ccxtErrors";

/** Those that let a page read their answers (asked from a browser with made-up keys; with which ccxt and when: CHECKED_WITH in
 *  proxy/exchanges). */
export const DIRECT = new Set(['bitopro', 'blockchaincom', 'blofin', 'bybit', 'bybiteu', 'bybitid', 'delta', 'deribit', 'gemini', 'okx', 'paymium',
    'upbit', 'woo']);
/** Those that answer a page only in the countries they serve, and elsewhere turn it away so that a browser can't read
 *  even that (Gemini: checked from the US and from Ukraine). */
const COUNTRIES_ONLY = new Set(['gemini']);
export const servesCountriesOnly = (exchange: string): boolean => COUNTRIES_ONLY.has(ccxtName(exchange));
/** Those that are sent the pass-phrase as it is: it goes through the proxy too. */
export const PASS_PHRASE_SENT: ReadonlySet<string> = new Set(['apex', 'bitget', 'deepcoin', 'myokx', 'okxus', 'weex']);

/** Where the proxy is: what the build was given, or the local server's own; null: there is none. */
export function proxyAddress(): string | null {
    return import.meta.env.VITE_EXCHANGE_PROXY
        || (import.meta.env.DEV || /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname) ? LOCAL_PATH : null);
}

/** Whether its requests go through the proxy. (Without one it is asked directly, and found closed to browsers.) */
export const viaProxy = (exchange: string): boolean =>
    Object.prototype.hasOwnProperty.call(PROXY_HOSTS, ccxtName(exchange)) && !!proxyAddress();

/** Keys turned down are asked with again only so often where the proxy asks for everyone: an exchange may turn its
 *  address away for a key it doesn't know (Kraken does). The refresh button asks at once. */
export const TURNED_DOWN_WAIT_MS = 30 * 60_000;

/** Those whose keys work only from IP addresses given for them: the proxy has none of its own (AWS gives it another
 *  every few hours, and several at once). Offered, so that its form says why it can't be connected. (Bithumb: "without
 *  them, the API can't be used", its help centre says of a key's addresses.) */
export const FIXED_ADDRESS: ReadonlySet<string> = new Set(['bithumb', 'coinone']);
export const needsFixedAddress = (exchange: string): boolean => FIXED_ADDRESS.has(ccxtName(exchange)) && viaProxy(exchange);

/** Whether it is known to answer here at all: only such an exchange is offered. */
export const answersHere = (exchange: string): boolean => DIRECT.has(ccxtName(exchange)) || viaProxy(exchange);

/** What of the keys the proxy sees on the way, in words; null: the exchange is asked directly. */
export function proxySees(exchange: string): string | null {
    if (exchange === 'binance') return 'the API key';
    if (!viaProxy(exchange)) return null;
    return PASS_PHRASE_SENT.has(ccxtName(exchange)) ? 'the API key and the pass-phrase' : 'the API key';
}

/** coinone says what is wrong in other words than ccxt looks for: it would take a refusal for an empty balance. */
function inCcxtWords(exchange: string, body: string): string {
    if (exchange !== 'coinone') return body;
    try {
        const said = JSON.parse(body);
        if (said?.result === 'error' && said.error_code === undefined) return JSON.stringify({...said, error_code: String(said.errorCode ?? 'error')});
    } catch { /* (not JSON: ccxt says so itself) */ }
    return body;
}

/** The proxy gave no answer of the exchange. (A TypeError, as for any request that failed: ccxt knows it by that.) */
export class ProxyError extends TypeError {
    constructor(message: string, /** one of CCXT_PROXY_…; null: it asked, and the exchange didn't answer */ readonly code: number | null) {
        super(message);
    }
}

/** What the proxy itself said, or the gateway before it, which says it in other words. */
async function proxyError(response: Response): Promise<ProxyError> {
    const said = await response.json().catch(() => null);
    const error = typeof said?.error === 'string' ? said.error : null;
    const code = response.status === 429 ? (error === UNKNOWN_KEYS ? CCXT_PROXY_STOPPED : CCXT_PROXY_BUSY)
        : error && [502, 504].includes(response.status) ? null : CCXT_PROXY_FAILED;
    return new ProxyError(`the proxy answered ${response.status}: ${error ?? said?.message ?? 'no reason given'}`, code);
}

/** `fetch` for ccxt, through the proxy: the exchange's own answer, or a ProxyError. */
export const fetchThroughProxy = (exchange: string, proxy = proxyAddress() ?? LOCAL_PATH) => async (url: string, init: RequestInit = {}): Promise<Response> => {
    const {method = 'GET', headers, body, signal} = init;
    // (what no request can carry stops here, as it would in the browser)
    if (!sendableHeaders(headers)) throw new TypeError('a header has characters that can\'t be sent');
    const response = await fetch(proxy, {
        method: 'POST',
        headers: {'content-type': 'application/json'},
        body: JSON.stringify({
            url, method, body: body ?? undefined,
            headers: Object.fromEntries(Object.entries(headers ?? {}).map(([name, value]) => [name, String(value)])),
        }),
        signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'error',
    }).catch((e: unknown) => {
        // (given up by ccxt, or offline: nothing to say of the proxy)
        if (signal?.aborted || !navigator.onLine) throw e;
        throw new ProxyError(`the proxy can't be reached: ${(e as Error)?.message}`, CCXT_PROXY_FAILED);
    });
    const status = Number(response.headers.get('x-exchange-status'));
    if (!response.ok || !(status >= 200 && status <= 599)) throw await proxyError(response);
    const type = response.headers.get('content-type');
    const text = inCcxtWords(ccxtName(exchange), await response.text());
    return new Response([204, 205, 304].includes(status) ? null : text, {status, headers: type ? {'content-type': type} : {}});
};
