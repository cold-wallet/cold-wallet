import ApiResponse from "../../domain/ApiResponse";
import AssetDTO, {AssetType} from "../../domain/AssetDTO";
import {exchangeAssetType} from "../../domain/currencyKind";
import {amountScale} from "../../utils/amount";
import {ccxtFields} from "../integrationKeys";
import {sendableHeaders} from "../sendable";
import {
    CCXT_CLOCK, CCXT_CLOSED, CCXT_LETTERS, CCXT_MISSING, CCXT_NO_ANSWER, CCXT_REJECTED, CCXT_UNKNOWN_EXCHANGE, CCXT_UNSUPPORTED,
} from "./ccxtErrors";
import {ccxtName} from "./ccxtNames";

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

const ccxtConnector = {
    /** Cached exchange list (empty until ccxt has finished loading); also kicks off the load. */
    getExchanges(): string[] {
        void loadCcxt();
        return exchangesCache;
    },
    /** Awaits ccxt, then returns the full exchange list. */
    async getExchangesAsync(): Promise<string[]> {
        await loadCcxt();
        return exchangesCache;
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
        const exchangeClass = (ccxt as any)[ccxtName(exchange)];
        if (exchangeClass) {
            let exchangeInstance: any;
            try {
                exchangeInstance = new exchangeClass({
                    apiKey: apiKey,
                    secret: apiSecret,
                    password: password,
                });
                if (!exchangeInstance.checkRequiredCredentials(false) && !ccxtFields(exchange, requiredOf(exchangeInstance))) {
                    return ApiResponse.fail(CCXT_UNSUPPORTED, `${exchange} asks for what can't be given here`);
                }
                const balances: { [currency: string]: number } = await exchangeInstance.fetchTotalBalance()
                const nonZeroBalances = {} as { [currency: string]: number }
                Object.entries(balances)
                    .filter(([, total]) => Number(total))
                    .forEach(([currency, total]) => nonZeroBalances[currency] = total)
                console.log(`successfully loaded ${exchange} account data`, nonZeroBalances)
                const assets = Object.entries(nonZeroBalances)
                    .map(([currency, total]) => {
                        const name = `${currency} SPOT`;
                        const type = typeOf(exchangeInstance.currencies?.[currency]?.type, currency);
                        return new AssetDTO(
                            `${exchange}_${name}`,
                            currency,
                            String(total),
                            name,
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
                // rejected keys or missing permissions: retrying won't help (see CCXT_REJECTED)
                const rejected = ccxt.AuthenticationError && error instanceof ccxt.AuthenticationError;
                const unreachable = ccxt.NetworkError && error instanceof ccxt.NetworkError;
                // (a kind of NetworkError too, though it did answer)
                const clock = ccxt.InvalidNonce && error instanceof ccxt.InvalidNonce;
                // (not a timeout, nor an answer that says it is busy: those are kinds of it)
                const noResponse = unreachable && error.constructor === ccxt.NetworkError;
                const letters = noResponse && !sendableHeaders(exchangeInstance?.last_request_headers);
                const closed = unheard && noResponse && !letters && await serverAnswers(exchangeInstance?.last_request_url);
                // Said only of one that can be reached: to one that can't, more keys are no help. (ccxt itself asks
                // for no balances without them; the public data it asks for first says whether it answers.)
                if (!unreachable && exchangeInstance && !exchangeInstance.checkRequiredCredentials(false)) {
                    return ApiResponse.fail(CCXT_MISSING, `${exchange} asks for more than is saved`);
                }
                return ApiResponse.fail(
                    letters ? CCXT_LETTERS : closed ? CCXT_CLOSED : clock ? CCXT_CLOCK : rejected ? CCXT_REJECTED : unreachable ? CCXT_NO_ANSWER : error?.response?.status,
                    error.message || error.response?.data?.errorDescription,
                )
            }
        }
        return ApiResponse.fail(CCXT_UNKNOWN_EXCHANGE, `unknown exchange ${exchange}`);
    }
}

export default ccxtConnector
