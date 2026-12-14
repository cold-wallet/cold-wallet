// binanceErrors.ts — what a request to Binance that failed says: of the keys, or of nothing but the moment.
import type {FailKind} from "../../refresh/refreshState";
import {CCXT_PROXY_BUSY} from "../ccxt/ccxtErrors";
import {ProxyError} from "../ccxt/exchangeProxy";
import {refusalOf, type Refusal} from "../connecting";
import type {BinanceSection} from "./binanceApiClient";

/** Binance's own codes that pass by themselves: it failed or was cut off, is too busy, or was asked too often. (The
 *  statuses they come with mostly say the same.) */
const PASSING_CODES = new Set([-1000, -1001, -1003, -1004, -1006, -1007, -1008, -1015, -3000]);
/** "This IP cannot access this route": of the address that asks (our server's has others every few hours), not the keys. */
const ADDRESS_TURNED_AWAY = -1011;
/** "This service is no longer available": nothing to ask for again, and nothing of the keys. */
const GONE = -1016;
/** "Too many requests", and the ban of an address that went on after it. */
const TOO_MANY = [429, 418];

const codeOf = (e: unknown): unknown => (e as {code?: unknown} | null)?.code;
const statusOf = (e: unknown): number | undefined => (e as {status?: number} | null)?.status;

/** Binance turned down the time the request was made at: it passes once the clock here is right. */
export const clockOff = (e: unknown): boolean => codeOf(e) === -1021;

/** Worth asking again: no answer came (from Binance or from our proxy), or one that is about the moment. */
export function passes(e: unknown): boolean {
    if (e instanceof ProxyError) return true;
    const status = statusOf(e), code = codeOf(e);
    if (status !== undefined && (TOO_MANY.includes(status) || status >= 500)) return true;
    if (typeof code === 'number' && code < 0) return PASSING_CODES.has(code) || code === ADDRESS_TURNED_AWAY || clockOff(e);
    // No status: it never came, or couldn't be read. 403 in words that aren't Binance's own: what stands before it
    // turned the address away, not the keys.
    return status === undefined || status === 403;
}

/** Retry or give up. What Binance says of the spot account means the keys don't work; of another section, that the key
 *  or the account doesn't offer it. */
export function binanceFailKind(section: BinanceSection, e: unknown): FailKind {
    if (passes(e)) return 'retry';
    if (section !== 'spot') return 'unavailable';
    // (turned down in other words than its own, such as by country: nothing is known of the keys)
    const code = Number(codeOf(e));
    return code < 0 && code !== GONE ? 'fatal' : 'retry';
}

/** Why it didn't go on, from what the spot account answered. */
export function binanceRefusal(e: unknown): Refusal {
    if (clockOff(e)) return 'clock';
    if (e instanceof ProxyError && e.code !== null) return e.code === CCXT_PROXY_BUSY ? 'proxy-busy' : 'proxy-failed';
    // (the spot account is asked through the proxy: it was our server that asked too often)
    if (TOO_MANY.includes(statusOf(e) ?? 0)) return 'proxy-busy';
    if (codeOf(e) === ADDRESS_TURNED_AWAY) return 'proxy-failed';
    return refusalOf(binanceFailKind('spot', e));
}
