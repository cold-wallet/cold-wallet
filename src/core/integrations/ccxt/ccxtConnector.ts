import ApiResponse from "../../domain/ApiResponse";
import AssetDTO, {AssetType} from "../../domain/AssetDTO";
import {exchangeAssetType, isUnclearCode} from "../../domain/currencyKind";
import {amountScale} from "../../utils/amount";
import {ccxtFields} from "../integrationKeys";
import {sendableHeaders} from "../sendable";
import {giveUpAfter} from "../answerTime";
import {
    CCXT_ACCOUNT_KEY, CCXT_CLOCK, CCXT_CLOSED, CCXT_LETTERS, CCXT_MISSING, CCXT_NO_ANSWER, CCXT_OUR_ADDRESS, CCXT_REJECTED, CCXT_UNKNOWN_EXCHANGE,
    CCXT_UNSIGNED, CCXT_UNSUPPORTED, CCXT_YOUR_ADDRESS, answerOf, refusalIn, statusFirst, tieAnswers, told,
} from "./ccxtErrors";
import {ccxtName} from "./ccxtNames";
import {currencySigns} from "./currencySigns";
import {readSigningKey, signingKeyForCcxt, signsWithOwnKey} from "./signingKey";
import {accountBalance, type Balances, cryptocomMain, totalBalance, exchangeAccounts, exchangeOverview, mainTitle} from "./exchangeAccounts";
import {probe, PROBES} from "./accountProbe";
import {onDevSite} from "../../utils/devSite";
import {answersHere, fetchThroughProxy, needsFixedAddress, ProxyError, servesCountriesOnly, viaProxy} from "./exchangeProxy";
import {latePart} from "../../utils/latePart";
import {errorKind, failedRequest, statusOf, withoutQuery} from "../../utils/errorKind";
import type {Ccxt, CcxtExchange} from "./ccxtTypes";

// ccxt bundles ~100 exchange modules (tens of MB unbundled in dev). Importing it at the
// top of this module used to drag the whole library into the initial render path on every
// app start (this module is pulled in by useCcxtLoader, the settings dialog, etc.). Load it
// LAZILY instead — only when an exchange list or balance is actually requested.
let ccxtPromise: Promise<Ccxt> | null = null;
let exchangesCache: string[] = [];

function loadCcxt(): Promise<Ccxt> {
    if (!ccxtPromise) {
        ccxtPromise = latePart(() => import("ccxt")).then((m) => {
            const lib = (m.default || m) as Ccxt;
            exchangesCache = lib.exchanges || [];
            return lib;
        });
        // one that didn't load (offline) is asked for again the next time
        ccxtPromise.catch(() => { ccxtPromise = null; });
    }
    return ccxtPromise;
}


/** Whether the server behind `url` is there at all: a browser says no more of a request it doesn't let through than
 *  of one nobody answered. Asked without its path: that may hold the key. */
async function serverAnswers(url: unknown): Promise<boolean> {
    const giving = giveUpAfter(5_000);
    try {
        await fetch(new URL(String(url)).origin + '/', {
            mode: 'no-cors', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal: giving.signal,
        });
        return true;
    } catch {
        return false;
    } finally {
        giving.done();
    }
}

/** What ccxt is told of an exchange beyond its keys. Gemini's currencies it reads from a page of Gemini's site, which a
 *  page elsewhere can't read: it would ask five times each time, in vain. */
const OPTIONS: Record<string, object> = {gemini: {fetchCurrencies: {webApiEnable: false}}};

/** ccxt signs for Gemini only with an account's key, which says so ("account-…"): any other (a master key) it turns
 *  down itself, before anything is sent. */
const notAnAccountKey = (name: string, apiKey: string): boolean => name === 'gemini' && !String(apiKey ?? '').includes('account');

/** An exchange's class in ccxt, by ccxt's name of it. */
type ExchangeClass = new (config?: object) => CcxtExchange;
const exchangeClassOf = (ccxt: Ccxt, name: string): ExchangeClass | undefined =>
    (ccxt as unknown as Record<string, ExchangeClass | undefined>)[name];

/** What an exchange's API asks for, by ccxt's names. */
const requiredOf = (instance: CcxtExchange): string[] => {
    const required: Record<string, boolean | undefined> = instance.requiredCredentials || {};
    return Object.keys(required).filter((name) => required[name]);
};

/** An exchange's markets and currencies, without the keys they were loaded with. They are megabytes in up to 20
 *  requests, and the same from minute to minute: only the balances are asked for each time. */
const MARKETS_MS = 6 * 60 * 60_000;
const marketsOf = new Map<string, { at: number, kept: CcxtExchange }>();

function takeMarkets(name: string, instance: CcxtExchange): void {
    const known = marketsOf.get(name);
    if (known && Date.now() - known.at < MARKETS_MS) instance.setMarketsFromExchange(known.kept);
}

function keepMarkets(name: string, instance: CcxtExchange | undefined): void {
    if (!instance?.markets || !instance.setMarketsFromExchange || instance.markets === marketsOf.get(name)?.kept.markets) return;
    marketsOf.set(name, {at: Date.now(), kept: new (instance.constructor as ExchangeClass)().setMarketsFromExchange(instance)});
}

/** Some exchanges' balances are asked for without their markets, which tell money from coins (see exchangeAssetType).
 *  Where they don't come either, those that came last, so that a holding stays what it was. */
async function needMarkets(name: string, instance: CcxtExchange): Promise<void> {
    if (instance.markets) return;
    try {
        await instance.loadMarkets();
    } catch (e) {
        console.warn(`could not load the currencies of ${name}:`, errorKind(e));
        const last = marketsOf.get(name);
        if (last) instance.setMarketsFromExchange(last.kept);
    }
}

/** A key as it stands in a file (Coinbase gives it in one), its line breaks written as \\n. */
const asKey = (secret: string | null) => secret?.includes('-----BEGIN') ? secret.replace(/\\r?\\n|\\n/g, '\n') : secret;

/** An exchange's answer that is about the keys, where ccxt doesn't know its words for that. */
const ABOUT_KEYS = /(api|access)[ _-]?(key|token|credential)|credential|signature|unauthori[sz]ed/i;
// (a refusal is short; a list of markets may have any word in it)
const aboutKeys = (answer: unknown) => typeof answer === 'string' && answer.length < 2_000 && ABOUT_KEYS.test(answer);

/** A refusal that says the keys aren't for the address asked from. */
const ABOUT_ADDRESS = [/(^|[^a-z])ip([^a-z]|$)/i, /white.?list|allow|bound|bind|trust|restrict|authori[sz]|match|invalid|illegal|permi/i];
/** …but not one that lists what may be wrong ("API-key, IP, or permissions"), or is about too many requests or a country. */
const NOT_ADDRESS = /,\s*ip\b|\bor ip\b|\bip( address)?(,| or) |frequen|too many|rate.?limit|region|countr/i;
const aboutAddress = (answer: unknown) => typeof answer === 'string' && answer.length < 2_000
    && ABOUT_ADDRESS.every((words) => words.test(answer)) && !NOT_ADDRESS.test(answer);
/** XT says it by a code alone (DigiFinex too, but ccxt puts it in words). */
const ADDRESS_CODE: Record<string, string> = {xt: '"AUTH_104"'};

/** Kraken's coins that earn, are staked, locked or on hold are balances of their own (XBT.F, DOT28.S, ETH2): how much
 *  of which coin. Not those on another network (ETH.INK), nor shares (AAPL.T). */
const KRAKEN_PART = /^(.+)\.(F|B|M|S|P|HOLD)$/;

function krakenCoin(code: string, known: object): string {
    const coin = KRAKEN_PART.exec(code)?.[1] ?? code;
    if (coin === 'ETH2') return 'ETH';
    if (coin === code) return code;
    // (the days it is locked for: DOT28, FLOWH)
    return [coin, coin.replace(/(\d+|H)$/, '')].find((c) => c in known) ?? code;
}


/** `more` put to `balances`, to the last digit. */
function add(ccxt: Ccxt, balances: Balances, more: Balances, coinOf = (code: string) => code): Balances {
    const sum = {...balances};
    Object.entries(more).forEach(([code, total]) => {
        const coin = coinOf(code);
        sum[coin] = Number(ccxt.Precise.stringAdd(String(sum[coin] ?? 0), String(total ?? 0)));
    });
    return sum;
}

/** An amount as it is saved: as the exchange gave it, or a number without an exponent (1e-7 is "0.0000001"). */
export const written = (total: number | string): string => (typeof total === 'string' || !/e/i.test(String(total)) ? String(total)
    : total.toLocaleString('en-US', {useGrouping: false, maximumFractionDigits: 20}));

/** Coinbase gives its accounts by pages of at most 100, and ccxt asks only for the first. */
function askForAllPages(instance: CcxtExchange): void {
    const page = instance.v2PrivateGetAccounts.bind(instance);
    instance.v2PrivateGetAccounts = async (request: object) => {
        // (by their ids: were a page given twice, its accounts would count once)
        const accounts = new Map<string, unknown>();
        let after: string | undefined;
        for (;;) {
            const answer = await page({...request, limit: 100, ...(after ? {starting_after: after} : {})});
            const given: { id: string }[] = answer.data ?? [];
            const before = accounts.size;
            given.forEach((account) => accounts.set(account.id, account));
            if (!answer.pagination?.next_uri || accounts.size === before) return {...answer, data: [...accounts.values()]};
            after = given[given.length - 1].id;
        }
    };
}

/** Asks for what ccxt learns of the account only while it loads the markets, and kept markets leave out: whether
 *  KuCoin's trading account is the "high-frequency" one, which is asked for by another name. */
const knowAccount = async (name: string, instance: CcxtExchange): Promise<void> => {
    if (name === 'kucoin' && instance.markets) await instance.loadMigrationStatus();
};

/** How an account beside the main one was read (see exchangeAccounts): `none`: the exchange says there is no such
 *  account (never opened), so nothing is in it; `refused`: these keys may not read it; `no-answer`: it is to be asked
 *  again; `failed`: it couldn't be read for another reason; `kept`: it wasn't asked this time (see
 *  ExchangeAccount.every). Its balances are left out of the answer unless `ok`. */
export type AccountRead = 'ok' | 'none' | 'refused' | 'no-answer' | 'failed' | 'kept';

/** An exchange's balances, and how each of its accounts beside the main one was read, by its title. */
export type CcxtBalances = ApiResponse<AssetDTO[]> & {
    accounts?: Record<string, AccountRead>,
    /** `refused`: these keys may not read the exchange's overview (see exchangeOverview); its accounts were read one by one */
    overview?: 'refused',
};

const ccxtConnector = {
    /** On the dev site: the shapes of an exchange's answers about its accounts (see accountProbe). */
    async probeAccounts(exchange: string, apiKey: string, apiSecret: string | null, password: string | null): Promise<Record<string, unknown>> {
        if (!onDevSite()) throw new Error('only on the dev site');
        const name = ccxtName(exchange);
        if (!PROBES[name]) throw new Error(`nothing to ask of ${exchange}; there is: ${Object.keys(PROBES).join(', ')}`);
        const ccxt = await loadCcxt();
        const instance = new (exchangeClassOf(ccxt, name) as ExchangeClass)({apiKey, secret: asKey(apiSecret), password});
        if (viaProxy(exchange)) instance.fetchImplementation = fetchThroughProxy(exchange);
        return probe(name, instance);
    },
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
        return requiredOf(new (exchangeClassOf(ccxt, name) as ExchangeClass)());
    },
    async loadUserData(exchange: string, apiKey: string, apiSecret: string | null, password: string | null,
                       additionalSetting: string | null,
                       /** it hasn't answered before: an exchange closed to browsers is told from no answer */
                       unheard = false,
                       /** the titles of accounts not to be asked this time: their balances are kept */
                       skip: string[] = [],
                       /** its overview isn't to be asked this time (these keys may not read it): the accounts one by one */
                       noOverview = false): Promise<CcxtBalances> {
        const ccxt = await loadCcxt();
        const name = ccxtName(exchange);
        const exchangeClass = exchangeClassOf(ccxt, name);
        if (needsFixedAddress(exchange)) return ApiResponse.fail(CCXT_UNSUPPORTED, `${exchange} takes keys only from an address that doesn't change`);
        if (notAnAccountKey(name, apiKey)) return ApiResponse.fail(CCXT_ACCOUNT_KEY, `${exchange} is signed for only with an account's key`);
        // (a private key it can't read: nothing could be signed with it)
        if (signsWithOwnKey(name) && apiSecret && !(readSigningKey(apiSecret) instanceof Uint8Array)) {
            return ApiResponse.fail(CCXT_UNSIGNED, `${exchange} is signed for with an Ed25519 private key, and this isn't one`);
        }
        if (exchangeClass) {
            let exchangeInstance: CcxtExchange | undefined;
            let unsigned = false;
            let proxyFailed: number | null = null;
            /** A question about the account left without an answer. ccxt asks Gate and Bitget which kind of account it is,
             *  takes no answer for "the old one", and gives that one's balance: none. So balances count only once all
             *  of these are answered. (Public ones may stay without: BTCBOX never answers one of them.) */
            let unanswered: unknown = null;
            let aboutAccount = false;
            try {
                exchangeInstance = new exchangeClass({
                    apiKey: apiKey,
                    // (one signed with the user's own key: it is kept where a secret is)
                    ...(signsWithOwnKey(name) ? {privateKey: apiSecret ? signingKeyForCcxt(apiSecret) : undefined} : {secret: asKey(apiSecret)}),
                    password: password,
                    // (the account's id, where it is asked for too: Coinmate's client ID)
                    ...(additionalSetting ? {uid: additionalSetting} : {}),
                    ...(Object.prototype.hasOwnProperty.call(OPTIONS, name) ? {options: OPTIONS[name]} : {}),
                });
                statusFirst(name, exchangeInstance);
                tieAnswers(exchangeInstance);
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
                const request = exchangeInstance.fetch;
                exchangeInstance.fetch = async function (this: CcxtExchange, ...asked: Parameters<CcxtExchange['fetch']>) {
                    // (ccxt signs a request right before it sends it)
                    const account = aboutAccount;
                    try {
                        const answer = await request.apply(this, asked);
                        // (ccxt passes on what isn't data as it is, a page that says "maintenance", and finds no balances in it)
                        if (account && typeof answer === 'string') {
                            const page = new ccxt.ExchangeNotAvailable(`${exchange} answered with something other than data`);
                            told(page, answer);
                            throw page;
                        }
                        // (one that says no in a way ccxt doesn't know of, which it passes on as an answer: no balances in it)
                        const no = account ? refusalIn(name, answer) : null;
                        if (no) {
                            const refusal = new ccxt.ExchangeError(`${exchange} said no (${no}): ${JSON.stringify(answer).slice(0, 300)}`);
                            told(refusal, answer);
                            throw refusal;
                        }
                        return answer;
                    } catch (e) {
                        if (account && ccxt.NetworkError && e instanceof ccxt.NetworkError) unanswered = e;
                        throw e;
                    }
                };
                const sign = exchangeInstance.sign;
                exchangeInstance.sign = function (this: CcxtExchange, ...request: Parameters<CcxtExchange['sign']>) {
                    // (Bitbns calls its own "v1" and "v2", and the public one "www"; KuCoin's earn is signed too)
                    const api = String(request[1]);
                    aboutAccount = name === 'bitbns' ? !/^www/.test(api) : /private/i.test(api) || (name === 'kucoin' && /^earn\b/.test(api));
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
                if (name === 'coinbase') askForAllPages(exchangeInstance);
                const overview = noOverview ? undefined : exchangeOverview(exchange);
                let read: [title: string, held: Balances][] | null = null;
                let refused = false;
                if (overview) {
                    try {
                        read = await overview(exchangeInstance, ccxt);
                    } catch (e) {
                        // (only where the exchange said no: these keys may not read it, or it isn't there. The accounts
                        // are read one by one then, and their answers say what is wrong if anything is. One that didn't
                        // answer, or failed otherwise ("system error, try again later"), is asked again later.)
                        if (![ccxt.AuthenticationError, ccxt.BadRequest, ccxt.NotSupported].some((no) => no && e instanceof no)) throw e;
                        console.warn(`could not read the overview of ${exchange}, so its accounts one by one:`, errorKind(e));
                        refused = true;
                    }
                }
                const overviewed = !!read;
                if (!read) {
                    const instance = exchangeInstance;
                    let balances: Balances = await totalBalance(instance);
                    if (name === 'kraken') balances = add(ccxt, {}, balances, (code) => krakenCoin(code, instance.currencies ?? {}));
                    if (name === 'cryptocom') balances = cryptocomMain(exchangeInstance, ccxt, balances);
                    read = [[mainTitle(exchange), balances]];
                }
                if (unanswered) throw unanswered;
                const accounts: Record<string, AccountRead> = {};
                for (const account of exchangeAccounts(exchange)) {
                    // (its balances are in the overview, under its title)
                    if (overviewed) {
                        accounts[account.title] = 'ok';
                        continue;
                    }
                    if (skip.includes(account.title)) {
                        accounts[account.title] = 'kept';
                        continue;
                    }
                    unanswered = null;
                    try {
                        const held = await accountBalance(account, exchangeInstance, ccxt);
                        accounts[account.title] = unanswered ? 'no-answer' : 'ok';
                        if (!unanswered) read.push([account.title, held]);
                    } catch (e) {
                        console.warn(`could not read the ${account.title} account of ${exchange}:`, errorKind(e));
                        accounts[account.title] = ccxt.AccountNotEnabled && e instanceof ccxt.AccountNotEnabled ? 'none'
                            : ccxt.OperationFailed && e instanceof ccxt.OperationFailed ? 'no-answer'
                            // (its own answer: others of the exchange's may be asked at once)
                            : ccxt.AuthenticationError && e instanceof ccxt.AuthenticationError || aboutKeys(answerOf(e))
                                ? 'refused' : 'failed';
                    }
                }
                if (read.some(([, held]) => Object.keys(held).some((code) => Number(held[code]) && isUnclearCode(code)))) {
                    await needMarkets(name, exchangeInstance);
                }
                // (an amount too small to be written, below 1e-20, is none)
                const instance = exchangeInstance;
                const assetsOf = (account: Balances, title: string) => Object.entries(account)
                    .map(([currency, total]): [string, string] => [currency, written(total)])
                    .filter(([, total]) => Number(total))
                    .map(([currency, total]) => {
                        const holding = `${currency} ${title}`;
                        const type = exchangeAssetType(currency, currencySigns(instance, currency));
                        return new AssetDTO(
                            `${exchange}_${holding}`,
                            currency,
                            total,
                            holding,
                            // a fiat's minor units (JPY 0, EUR 2); a coin's, even one with a fiat's ticker, 8
                            amountScale(currency, type === AssetType.fiat ? 'fiat' : 'crypto'),
                            type,
                            false,
                            false,
                            false,
                            true,
                            exchange,
                        );
                    });
                const assets = read.flatMap(([title, held]) => assetsOf(held, title));
                return Object.assign(ApiResponse.success(200, assets), Object.keys(accounts).length ? {accounts} : {},
                    refused ? {overview: 'refused' as const} : {});
            } catch (error) {
                console.warn(`could not load ${exchange}:`, errorKind(error));
                const failed = failedRequest(error);
                const unreachable = ccxt.NetworkError && error instanceof ccxt.NetworkError;
                // rejected keys or missing permissions: retrying won't help (see CCXT_REJECTED)
                const rejected = ccxt.AuthenticationError && error instanceof ccxt.AuthenticationError
                    || !unreachable && ccxt.BaseError && error instanceof ccxt.BaseError && aboutKeys(exchangeInstance?.last_http_response);
                const address = !unreachable && ccxt.BaseError && error instanceof ccxt.BaseError
                    && ([exchangeInstance?.last_http_response, error.message].some(aboutAddress)
                        || !!ADDRESS_CODE[name] && String(error.message).includes(ADDRESS_CODE[name]));
                // (a kind of NetworkError too, though it did answer)
                const clock = ccxt.InvalidNonce && error instanceof ccxt.InvalidNonce;
                // (not a timeout, nor an answer that says it is busy: those are kinds of it)
                const noResponse = unreachable && error.constructor === ccxt.NetworkError;
                const letters = noResponse && !sendableHeaders(exchangeInstance?.last_request_headers);
                // (one that answers only in the countries it serves is looked into each time: it may have answered here
                // before, and this device be elsewhere now)
                const closed = (unheard || servesCountriesOnly(exchange)) && noResponse && !letters && !viaProxy(exchange)
                    && await serverAnswers(exchangeInstance?.last_request_url);
                // Said only of one that can be reached: to one that can't, more keys are no help. (ccxt itself asks
                // for no balances without them; the public data it asks for first says whether it answers.)
                if (!unreachable && exchangeInstance && !exchangeInstance.checkRequiredCredentials(false)) {
                    return ApiResponse.fail(CCXT_MISSING, `${exchange} asks for more than is saved`);
                }
                return ApiResponse.fail(
                    letters ? CCXT_LETTERS : unsigned ? CCXT_UNSIGNED : closed ? CCXT_CLOSED : clock ? CCXT_CLOCK
                        : address ? (viaProxy(exchange) ? CCXT_OUR_ADDRESS : CCXT_YOUR_ADDRESS) : rejected ? CCXT_REJECTED
                        : noResponse && proxyFailed !== null ? proxyFailed : unreachable ? CCXT_NO_ANSWER : statusOf(failed),
                    // (shown where there are no words of ours for it)
                    withoutQuery(String(failed.message || failed.response?.data?.errorDescription || '')),
                )
            } finally {
                keepMarkets(name, exchangeInstance);
            }
        }
        return ApiResponse.fail(CCXT_UNKNOWN_EXCHANGE, `unknown exchange ${exchange}`);
    }
}

export default ccxtConnector
