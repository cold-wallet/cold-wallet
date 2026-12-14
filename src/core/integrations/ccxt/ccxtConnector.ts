import ApiResponse from "../../domain/ApiResponse";
import AssetDTO, {AssetType} from "../../domain/AssetDTO";
import {exchangeAssetType} from "../../domain/currencyKind";
import {amountScale} from "../../utils/amount";
import {ccxtFields} from "../integrationKeys";
import {sendableHeaders} from "../sendable";
import {
    CCXT_CLOCK, CCXT_CLOSED, CCXT_LETTERS, CCXT_MISSING, CCXT_NO_ANSWER, CCXT_REJECTED, CCXT_UNKNOWN_EXCHANGE, CCXT_UNSIGNED,
    CCXT_UNSUPPORTED,
} from "./ccxtErrors";
import {ccxtName} from "./ccxtNames";
import {answersHere, fetchThroughProxy, ProxyError, viaProxy} from "./exchangeProxy";

// ccxt bundles ~100 exchange modules (tens of MB unbundled in dev). Importing it at the
// top of this module used to drag the whole library into the initial render path on every
// app start (this module is pulled in by CcxtLoader, the settings dialog, etc.). Load it
// LAZILY instead — only when an exchange list or balance is actually requested.
let ccxtPromise: Promise<any> | null = null;
let exchangesCache: string[] = [];

function loadCcxt(): Promise<any> {
    if (!ccxtPromise) {
        ccxtPromise = import("ccxt").then((m) => {
            const lib = (m as any).default || m;
            exchangesCache = lib.exchanges || [];
            return lib;
        });
        // one that didn't load (offline) is asked for again the next time
        ccxtPromise.catch(() => { ccxtPromise = null; });
    }
    return ccxtPromise;
}


/** A balance's type: what the exchange says of the currency (ccxt's `type`, which some fill in from
 *  the exchange's own data and many leave out), else by its code. */
function typeOf(said: unknown, currency: string): AssetType {
    return said === 'fiat' ? AssetType.fiat : said === 'crypto' ? AssetType.crypto : exchangeAssetType(currency);
}

/** Whether the server behind `url` is there at all: a browser says no more of a request it doesn't let through than
 *  of one nobody answered. Asked without its path: that may hold the key. */
async function serverAnswers(url: unknown): Promise<boolean> {
    try {
        await fetch(new URL(String(url)).origin + '/', {
            mode: 'no-cors', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
            signal: AbortSignal.timeout(5_000),
        });
        return true;
    } catch {
        return false;
    }
}

/** What an exchange's API asks for, by ccxt's names. */
const requiredOf = (instance: any): string[] => {
    const required: Record<string, boolean> = instance.requiredCredentials || {};
    return Object.keys(required).filter((name) => required[name]);
};

/** An exchange's markets and currencies, without the keys they were loaded with. They are megabytes in up to 20
 *  requests, and the same from minute to minute: only the balances are asked for each time. */
const MARKETS_MS = 6 * 60 * 60_000;
const marketsOf = new Map<string, { at: number, kept: any }>();

function takeMarkets(name: string, instance: any): void {
    const known = marketsOf.get(name);
    if (known && Date.now() - known.at < MARKETS_MS) instance.setMarketsFromExchange(known.kept);
}

function keepMarkets(name: string, instance: any): void {
    if (!instance?.markets || !instance.setMarketsFromExchange || instance.markets === marketsOf.get(name)?.kept.markets) return;
    marketsOf.set(name, {at: Date.now(), kept: new instance.constructor().setMarketsFromExchange(instance)});
}

/** A key as it stands in a file (Coinbase gives it in one), its line breaks written as \\n. */
const asKey = (secret: string | null) => secret?.includes('-----BEGIN') ? secret.replace(/\\r?\\n|\\n/g, '\n') : secret;

/** An exchange's answer that is about the keys, where ccxt doesn't know its words for that. */
const ABOUT_KEYS = /(api|access)[ _-]?(key|token|credential)|credential|signature|unauthori[sz]ed/i;
// (a refusal is short; a list of markets may have any word in it)
const aboutKeys = (answer: unknown) => typeof answer === 'string' && answer.length < 2_000 && ABOUT_KEYS.test(answer);

/** Accounts ccxt's balance leaves out: KuCoin keeps coins received in one and those traded in another (unless it has
 *  put them all in one, its "unified" account). */
const otherAccount = (name: string, instance: any): object | null =>
    name === 'kucoin' && !instance.options?.uta ? {type: 'main'} : null;

/** Asks for what ccxt learns of the account only while it loads the markets, and kept markets leave out: whether
 *  KuCoin's trading account is the "high-frequency" one, which is asked for by another name. */
const knowAccount = async (name: string, instance: any): Promise<void> => {
    if (name === 'kucoin' && instance.markets) await instance.loadMigrationStatus();
};

const ccxtConnector = {
    /** Cached list of the exchanges that can be added (empty until ccxt has finished loading); also kicks off the load. */
    getExchanges(): string[] {
        void loadCcxt();
        return exchangesCache.filter(answersHere);
    },
    /** Awaits ccxt, then returns the exchanges that can be added: those known to answer here. */
    async getExchangesAsync(): Promise<string[]> {
        await loadCcxt();
        return exchangesCache.filter(answersHere);
    },
    /** What the exchange's API asks for, by ccxt's names (`apiKey`, `secret`, `password`…); null for one it
     *  doesn't know (any more). */
    async getRequiredCredentials(exchange: string): Promise<string[] | null> {
        const ccxt = await loadCcxt();
        const name = ccxtName(exchange);
        if (!exchangesCache.includes(name)) return null;
        return requiredOf(new ccxt[name]());
    },
    async loadUserData(exchange: string, apiKey: string, apiSecret: string | null, password: string | null,
                       additionalSetting: string | null,
                       /** it hasn't answered before: an exchange closed to browsers is told from no answer */
                       unheard = false): Promise<ApiResponse<AssetDTO[]>> {
        const ccxt = await loadCcxt();
        const name = ccxtName(exchange);
        const exchangeClass = (ccxt as any)[name];
        if (exchangeClass) {
            let exchangeInstance: any;
            let unsigned = false;
            let proxyFailed: number | null = null;
            try {
                exchangeInstance = new exchangeClass({
                    apiKey: apiKey,
                    secret: asKey(apiSecret),
                    password: password,
                });
                if (viaProxy(exchange)) {
                    const ask = fetchThroughProxy(exchange);
                    // (ccxt makes an error of its own of it, and leaves the reason out)
                    exchangeInstance.fetchImplementation = (url: string, init: RequestInit) => ask(url, init).catch((e) => {
                        if (e instanceof ProxyError) {
                            console.warn(`could not ask ${exchange}:`, e.message);
                            proxyFailed = e.code ?? proxyFailed;
                        }
                        throw e;
                    });
                }
                const sign = exchangeInstance.sign;
                exchangeInstance.sign = function (...request: unknown[]) {
                    try {
                        return sign.apply(this, request);
                    } catch (e) {
                        // (ccxt's own say what is wrong: something it needs isn't there)
                        unsigned = !(ccxt.BaseError && e instanceof ccxt.BaseError);
                        throw e;
                    }
                };
                takeMarkets(name, exchangeInstance);
                if (!exchangeInstance.checkRequiredCredentials(false) && !ccxtFields(exchange, requiredOf(exchangeInstance))) {
                    return ApiResponse.fail(CCXT_UNSUPPORTED, `${exchange} asks for what can't be given here`);
                }
                await knowAccount(name, exchangeInstance);
                const balances: { [currency: string]: number } = await exchangeInstance.fetchTotalBalance()
                const other = otherAccount(name, exchangeInstance);
                if (other) {
                    const more: { [currency: string]: number } = await exchangeInstance.fetchTotalBalance(other);
                    Object.entries(more).forEach(([currency, total]) => {
                        balances[currency] = Number(ccxt.Precise.stringAdd(String(balances[currency] ?? 0), String(total ?? 0)));
                    });
                }
                const nonZeroBalances = {} as { [currency: string]: number }
                Object.entries(balances)
                    .filter(([, total]) => Number(total))
                    .forEach(([currency, total]) => nonZeroBalances[currency] = total)
                console.log(`successfully loaded ${exchange} account data`, nonZeroBalances)
                const assets = Object.entries(nonZeroBalances)
                    .map(([currency, total]) => {
                        const title = `${currency} SPOT`;
                        const type = typeOf(exchangeInstance.currencies?.[currency]?.type, currency);
                        return new AssetDTO(
                            `${exchange}_${title}`,
                            currency,
                            String(total),
                            title,
                            // a fiat's minor units (JPY 0, EUR 2); a coin's, even one with a fiat's ticker, 8
                            amountScale(currency, type === AssetType.fiat ? 'fiat' : 'crypto'),
                            type,
                            false,
                            false,
                            false,
                            true,
                            exchange,
                        );
                    })
                return ApiResponse.success(200, assets)
            } catch (error: any) {
                console.error(error)
                const unreachable = ccxt.NetworkError && error instanceof ccxt.NetworkError;
                // rejected keys or missing permissions: retrying won't help (see CCXT_REJECTED)
                const rejected = ccxt.AuthenticationError && error instanceof ccxt.AuthenticationError
                    || !unreachable && ccxt.BaseError && error instanceof ccxt.BaseError && aboutKeys(exchangeInstance?.last_http_response);
                // (a kind of NetworkError too, though it did answer)
                const clock = ccxt.InvalidNonce && error instanceof ccxt.InvalidNonce;
                // (not a timeout, nor an answer that says it is busy: those are kinds of it)
                const noResponse = unreachable && error.constructor === ccxt.NetworkError;
                const letters = noResponse && !sendableHeaders(exchangeInstance?.last_request_headers);
                const closed = unheard && noResponse && !letters && !viaProxy(exchange) && await serverAnswers(exchangeInstance?.last_request_url);
                // Said only of one that can be reached: to one that can't, more keys are no help. (ccxt itself asks
                // for no balances without them; the public data it asks for first says whether it answers.)
                if (!unreachable && exchangeInstance && !exchangeInstance.checkRequiredCredentials(false)) {
                    return ApiResponse.fail(CCXT_MISSING, `${exchange} asks for more than is saved`);
                }
                return ApiResponse.fail(
                    letters ? CCXT_LETTERS : unsigned ? CCXT_UNSIGNED : closed ? CCXT_CLOSED : clock ? CCXT_CLOCK : rejected ? CCXT_REJECTED
                        : noResponse && proxyFailed !== null ? proxyFailed : unreachable ? CCXT_NO_ANSWER : error?.response?.status,
                    error.message || error.response?.data?.errorDescription,
                )
            } finally {
                keepMarkets(name, exchangeInstance);
            }
        }
        return ApiResponse.fail(CCXT_UNKNOWN_EXCHANGE, `unknown exchange ${exchange}`);
    }
}

export default ccxtConnector
