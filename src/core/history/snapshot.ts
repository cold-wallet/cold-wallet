// history/snapshot.ts — what the wallet holds right now as a point of its history, and whether enough
// is loaded to record it. A total recorded while an exchange or the prices are still loading would show
// on a chart as a fall that never happened.
import AssetDTO, {AssetType} from "../domain/AssetDTO";
import PriceService from "../services/PriceService";
import {isPriced} from "../ui/portfolio";
import {assetSource} from "../ui/visual";
import {isUnder, RefreshStatus, stateOf} from "../refresh/refreshState";
import {HistoryBalance, HistoryPoint} from "./balanceHistory";

/** The balances of a source that is switched on. */
export interface SourceState {
    /** as in assetSource */
    key: string;
    /** all its balances are known: loaded now, or kept from an earlier visit */
    known: boolean;
    /** nothing more is on its way: everything loaded, or failed for good */
    settled: boolean;
}

/** One of the requests a source's balances come with: its refresh scope, and whether what it loaded
 *  earlier is still here. */
export interface SourcePart {
    scope: string;
    saved: boolean;
}

export function sourceState(key: string, parts: SourcePart[], status: RefreshStatus): SourceState {
    const states = parts.map(({scope, saved}) => ({saved, ...stateOf(status, scope)}));
    return {
        key,
        // (what the account doesn't offer, it doesn't hold)
        known: states.every((s) => s.saved || s.lastSuccessAt > 0 || s.error?.kind === 'unavailable'),
        // …nor is something that came but couldn't be read being asked for again (a Monobank account)
        settled: states.every((s) => s.lastSuccessAt > 0 || (!!s.error && s.error.kind !== 'retry'))
            && !Object.entries(status).some(([k, s]) => k !== key && isUnder(k, key) && s.error?.kind === 'retry'
                && !s.lastSuccessAt),
    };
}

/** Something loaded this very moment: its status says so before its balances or prices are in the state
 *  the dashboard (and a snapshot) is made from. */
export const justLanded = (status: RefreshStatus, now: number): boolean =>
    Object.values(status).some((s) => s.lastSuccessAt > 0 && Math.abs(now - s.lastSuccessAt) < 1_000);

/** Prices loaded this recently are today's (the slowest are polled every 5 minutes). */
const PRICES_FRESH_MS = 15 * 60_000;
export const pricesFresh = (status: RefreshStatus, scope: string, now: number): boolean => {
    const at = stateOf(status, scope).lastSuccessAt;
    return at > 0 && now - at < PRICES_FRESH_MS;
};

/** The fiat currencies a total can be shown in: their rates are in every point (those Monobank has). */
const RATES = ('AED ARS AUD BDT BHD BMD BRL CAD CHF CLP CNY CZK DKK EUR GBP GEL HKD HUF IDR ILS INR JPY KRW KWD LKR MMK '
    + 'MXN MYR NGN NOK NZD PHP PKR PLN RUB SAR SEK SGD THB TRY TWD UAH VND ZAR').split(' ');
const COIN_RATES = ['BTC', 'ETH'];

/** A MetaMask token worth less than this, or without a price, isn't recorded: most are sent by someone
 *  to be noticed, and there can be hundreds. */
const DUST_USD = 0.01;

export interface SnapshotInput {
    now: number;
    /** every holding of the dashboard */
    assets: AssetDTO[];
    /** the integrations switched on */
    sources: SourceState[];
    /** the prices that loaded in the last minutes */
    fresh: PriceService;
    /** some prices did */
    anyFresh: boolean;
    /** the prices the dashboard shows: maybe also some saved on an earlier visit */
    shown: PriceService;
    pricePending: (currency: string) => boolean;
    /** the fiat currencies there is a rate for */
    rates: { [currency: string]: unknown };
    /** the wallet has been open long enough: what hasn't loaded by now isn't waited for */
    waited: boolean;
}

export interface Snapshot {
    point: HistoryPoint;
    balances: Map<string, HistoryBalance>;
    /** nothing more was on its way; a point that isn't complete gives way to one that is */
    complete: boolean;
}

/** Null while too little is known to record it. */
export function takeSnapshot(s: SnapshotInput): Snapshot | null {
    // without any prices of today (offline) there is nothing to record
    if (!s.anyFresh) return null;
    const known = new Set(['manual', ...s.sources.filter((x) => x.known).map((x) => x.key)]);
    const held = s.assets
        .map((asset) => ({asset, amount: +asset.amount, source: assetSource(asset).key}))
        .filter((h) => known.has(h.source) && isFinite(h.amount));

    const heldCurrencies = new Set(held.map((h) => h.asset.currency));
    const prices = new Map<string, number>();
    let allPriced = true;
    const priceOf = (currency: string) => {
        if (isPriced(currency, s.fresh)) return s.fresh.transform(currency, 1, 'USD');
        // a price of an earlier visit, or one still on its way: worth waiting for
        const price = isPriced(currency, s.shown) ? s.shown.transform(currency, 1, 'USD') : undefined;
        // (one only for the rates isn't asked for: it never comes)
        if (price !== undefined || (heldCurrencies.has(currency) && s.pricePending(currency))) allPriced = false;
        return price;
    };
    new Set([...heldCurrencies, ...COIN_RATES, ...RATES.filter((c) => s.rates[c])]).forEach((currency) => {
        const price = priceOf(currency);
        if (price !== undefined) prices.set(currency, price);
    });

    const complete = allPriced && s.sources.every((x) => x.settled);
    if (!complete && !s.waited) return null;

    const point: HistoryPoint = {at: s.now, amounts: new Map(), prices, sources: [...known]};
    const balances = new Map<string, HistoryBalance>();
    const recorded = new Set([...COIN_RATES, ...RATES]);
    held.forEach(({asset, amount, source}) => {
        if (asset.isMetaMaskAsset && !(amount * (prices.get(asset.currency) ?? 0) >= DUST_USD)) return;
        recorded.add(asset.currency);
        // (two balances with one id: an exchange that lists a coin twice)
        point.amounts.set(asset.id, (point.amounts.get(asset.id) ?? 0) + amount);
        balances.set(asset.id, {
            currency: asset.currency, name: asset.name, kind: asset.type === AssetType.fiat ? 'fiat' : 'crypto', source,
        });
    });
    // nothing recorded needs these
    [...prices.keys()].filter((c) => !recorded.has(c)).forEach((c) => prices.delete(c));
    return {point, balances, complete};
}
