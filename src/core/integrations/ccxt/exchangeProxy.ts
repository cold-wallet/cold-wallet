// integrations/ccxt/exchangeProxy.ts — how an exchange is reached from a page in a browser: directly, or, where it
// lets no page read its answers, through our proxy (see proxy/handler).
import {PROXY_HOSTS} from "../../../../proxy/exchanges";
import {LOCAL_PATH} from "../../../../proxy/localPath";
import {sendableHeaders} from "../sendable";
import {ccxtName} from "./ccxtNames";

/** Those that let a page read their answers (asked from a browser with made-up keys; with which ccxt and when: CHECKED_WITH in
 *  proxy/exchanges). */
const DIRECT = new Set(['bitopro', 'blockchaincom', 'blofin', 'bybit', 'bybiteu', 'bybitid', 'delta', 'deribit', 'okx', 'paymium', 'upbit', 'woo']);
/** Those that are sent the pass-phrase as it is: it goes through the proxy too. */
const PASS_PHRASE_SENT = new Set(['apex', 'bitget', 'myokx', 'okxus']);

/** Where the proxy is: what the build was given, or the local server's own; null: there is none. */
export function proxyAddress(): string | null {
    return import.meta.env.VITE_EXCHANGE_PROXY
        || (import.meta.env.DEV || /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname) ? LOCAL_PATH : null);
}

/** Whether its requests go through the proxy. (Without one it is asked directly, and found closed to browsers.) */
export const viaProxy = (exchange: string): boolean =>
    Object.prototype.hasOwnProperty.call(PROXY_HOSTS, ccxtName(exchange)) && !!proxyAddress();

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

/** `fetch` for ccxt, through the proxy: the exchange's own answer, or a TypeError, as for any request that failed. */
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
    });
    const status = Number(response.headers.get('x-exchange-status'));
    // the proxy's own: nothing is known of the exchange
    if (!response.ok || !(status >= 200 && status <= 599)) throw new TypeError(`the proxy answered ${response.status}`);
    const type = response.headers.get('content-type');
    const text = inCcxtWords(ccxtName(exchange), await response.text());
    return new Response([204, 205, 304].includes(status) ? null : text, {status, headers: type ? {'content-type': type} : {}});
};
