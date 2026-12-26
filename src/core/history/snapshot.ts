// history/snapshot.ts — what the wallet holds right now as a point of its history, and whether enough
// is loaded to record it: every balance the dashboard shows, those of a source not read again yet (or that
// couldn't be) as they were last read, the point not complete then. A total recorded without them would
// show on a chart as a fall that never happened. Whether a point is complete goes by what is known being read
// again: a search for more (MetaMask's tokens) isn't waited for, what it finds comes in a later point.
import AssetDTO, {isAddressAsset} from "../domain/AssetDTO";
import {type AssetKind, kindOf} from "../domain/currencyKind";
import PriceService from "../services/PriceService";
import {isPriced} from "../ui/portfolio";
import {historySource} from "../ui/visual";
import {SHOWN_COINS, SHOWN_FIAT} from "../ui/money";
import {isUnder, RefreshStatus, ScopeState, stateOf} from "../refresh/refreshState";
import {BalanceHistory, HistoryBalance, HistoryPoint, priceKey} from "./balanceHistory";

/** The balances of a source that is switched on. */
export interface SourceState {
    /** as in historySource (an address: its own, see pointSources) */
    key: string;
    /** all its balances are known as they are now: loaded since the wallet was opened, and lately */
    known: boolean;
    /** nothing more is on its way: everything loaded lately, or failed for good */
    settled: boolean;
    /** known, but some of its balances are as they were last read: a part that can't be read any more
     *  (a section the keys lost access to, a MetaMask token that can't be checked) or a network that
     *  doesn't answer. They are kept, in a point that isn't complete. */
    partial?: boolean;
    /** the ids of its balances on the dashboard that can't be read again at all (a MetaMask token found
     *  under an older coin list): kept as they were, in a point that isn't complete */
    unchecked?: string[];
    /** all it held when it was last read is on the dashboard, be it nothing: not known now, it is still in the
     *  point, as it was then (one that holds nothing, or only dust, is left out of no total) */
    asRead?: boolean;
}

/** What loaded this recently is as of now (the slowest are polled every 5 minutes, MetaMask's tokens every
 *  10). What was saved on an earlier visit isn't: a history can't be put right later. */
export const LATELY_MS = 15 * 60_000;
export const loadedLately = (status: RefreshStatus, scope: string, now: number): boolean => {
    const at = stateOf(status, scope).lastSuccessAt;
    // (one "in the future" is from before the device's clock was put back: it isn't known how long ago)
    return at > 0 && now >= at && now - at < LATELY_MS;
};

/** It failed, and won't load until something changes. */
const stopped = (s: ScopeState) => !!s.error && s.error.kind !== 'retry';

/** A source whose balances come with the requests of `scopes`. `holds`: balances of that scope are on the
 *  dashboard (kept from when it was last read). */
export function sourceState(key: string, scopes: string[], status: RefreshStatus, now: number,
                            holds: (scope: string) => boolean = () => false): SourceState {
    const states = scopes.map((scope) => ({...stateOf(status, scope), scope, lately: loadedLately(status, scope, now)}));
    return {
        key,
        // (what the account doesn't offer, it doesn't hold)
        known: states.every((s) => s.lately || s.error?.kind === 'unavailable'),
        // (…unless it held something before: those balances aren't as they are now)
        partial: states.some((s) => !s.lately && s.error?.kind === 'unavailable' && holds(s.scope)),
        // An answer of over 15 minutes ago (a connection lost meanwhile) is waited for again. Nor is
        // something that came but couldn't be read being asked for again (a Monobank account), nor a part of
        // a source that won't load as a whole.
        settled: states.every((s) => s.lately || stopped(s) || stopped(stateOf(status, key)))
            && !Object.entries(status).some(([k, s]) => k !== key && isUnder(k, key) && s.error?.kind === 'retry'
                && !s.lastSuccessAt),
    };
}

/** MetaMask's balances: tokens found on an earlier visit, read again since the wallet was opened. */
export interface MetaMaskState {
    /** the lists its tokens are found by are here */
    ready: boolean;
    /** every token was looked for at some time */
    searched: boolean;
    /** the refresh scopes of the tokens found that can be read again */
    tokens: string[];
    /** the ids of the tokens found that can't (see SourceState.unchecked) */
    unchecked?: string[];
    /** see SourceState.asRead */
    asRead?: boolean;
}

export function metaMaskState(key: string, m: MetaMaskState, status: RefreshStatus, now: number): SourceState | null {
    // never connected here, or its first search hasn't found anything yet: there is nothing of it to know
    // (what that search finds comes in a later point, as bought since)
    if (m.ready && !m.searched && !m.tokens.length) return null;
    const states = m.tokens.map((scope) => ({...stateOf(status, scope), lately: loadedLately(status, scope, now)}));
    return {
        key,
        // The tokens found, read again: the search for more, which takes minutes, isn't waited for. (A
        // network that doesn't answer, or a token that can't be checked, doesn't take the tokens of the
        // others with it: its own stay as they were, in a point that isn't complete.)
        known: m.ready && states.every((s) => s.lately || !!s.error)
            && (!states.length || states.some((s) => s.lately || s.error?.kind === 'unavailable')),
        partial: states.some((s) => !s.lately),
        settled: m.ready && states.every((s) => s.lately || (!!s.error && s.error.kind !== 'retry')),
        unchecked: m.unchecked ?? [],
        ...(m.asRead ? {asRead: true} : {}),
    };
}

/** Something loaded this very moment: its status says so before its balances or prices are in the state
 *  the dashboard (and a snapshot) is made from. */
export const justLanded = (status: RefreshStatus, now: number): boolean =>
    Object.values(status).some((s) => s.lastSuccessAt > 0 && Math.abs(now - s.lastSuccessAt) < 1_000);

/** The rates in every point: of each currency a total can be shown in (see ui/money), so a chart can be
 *  drawn in any of them (of the fiat, those there is a rate for). */
const RATES = SHOWN_FIAT;
const COIN_RATES = SHOWN_COINS;

/** The fiat currencies a point is to have rates of (`SnapshotInput.rates`): those Monobank lists, waited for
 *  as before, and those of CoinGecko's rates only when they came lately (`coinGeckoLately`): its saved ones
 *  aren't recorded, and a currency Monobank doesn't have (RUB, MMK, BMD) would be waited for in every point
 *  while CoinGecko doesn't answer, each of them left incomplete. */
export function rateCurrencies(monobank: { [currency: string]: unknown } | null | undefined,
                               coinGecko: { [currency: string]: unknown } | null | undefined,
                               coinGeckoLately: boolean): { [currency: string]: unknown } {
    return {...monobank, ...(coinGeckoLately ? coinGecko : {})};
}

/** A price older than this isn't taken from the history for a point (see lastKnownPrices): a price of hours
 *  ago is near enough, one of days ago would be a change that never happened. */
export const LAST_KNOWN_MS = 6 * 60 * 60_000;

/** The prices of the last LAST_KNOWN_MS before `at`, by priceKey, each as the newest point that had it of
 *  its own (one a point took from an earlier one isn't taken again: it would never grow old). For a point
 *  taken before they come on this visit: a short visit on a phone, a source that is slow to answer. */
export function lastKnownPrices(history: BalanceHistory | null, at: number): Map<string, number> {
    const known = new Map<string, number>();
    if (!history) return known;
    for (let i = history.points.length - 1; i >= 0; i--) {
        const p = history.points[i];
        if (p.at > at) continue;
        if (at - p.at >= LAST_KNOWN_MS) break;
        const borrowed = new Set(p.borrowed ?? []);
        p.prices.forEach((price, key) => {
            if (!known.has(key) && !borrowed.has(key) && isFinite(price)) known.set(key, price);
        });
    }
    return known;
}

/** A MetaMask token worth less than this, or one nobody has a price for, isn't recorded: most are sent by
 *  someone to be noticed, and there can be hundreds. */
const DUST_USD = 0.01;

export interface SnapshotInput {
    /** the point's time */
    at: number;
    /** every holding of the dashboard */
    assets: AssetDTO[];
    /** the integrations switched on */
    sources: SourceState[];
    /** the prices that loaded lately: these are recorded */
    fresh: PriceService;
    /** for one that hasn't loaded lately, as a point of the last few hours had it (see lastKnownPrices), by
     *  priceKey: recorded in its place, the point not complete then (a fuller one takes its place as the
     *  prices come) */
    lastKnown?: Map<string, number>;
    /** some prices did */
    anyFresh: boolean;
    /** the prices the dashboard shows: maybe also some saved on an earlier visit */
    shown: PriceService;
    /** a price may still arrive */
    pricePending: (currency: string, kind: AssetKind) => boolean;
    /** someone may have a price for it: not everyone has answered, even if that isn't waited for any more */
    mayHavePrice: (currency: string, kind: AssetKind) => boolean;
    /** the fiat currencies there is a rate for */
    rates: { [currency: string]: unknown };
    /** the wallet has been open long enough: what hasn't loaded by now isn't waited for */
    waited: boolean;
}

export interface Snapshot {
    point: HistoryPoint;
    balances: Map<string, HistoryBalance>;
    /** nothing more was on its way; otherwise it's worth looking again for a better point */
    settled: boolean;
}

/** Null while too little is known to record it. */
export function takeSnapshot(s: SnapshotInput): Snapshot | null {
    // without any prices of today (offline) there is nothing to record
    if (!s.anyFresh) return null;
    const priceIn = (prices: PriceService, currency: string, kind: AssetKind) =>
        isPriced(currency, prices, kind) ? prices.usdOf(currency, kind) : undefined;
    const isDust = (asset: AssetDTO, amount: number) => {
        const currency = asset.currency;
        const price = priceIn(s.fresh, currency, kindOf(asset)) ?? priceIn(s.shown, currency, kindOf(asset));
        // (one whose price hasn't come yet isn't: left out, it would look sold)
        return price === undefined ? !s.mayHavePrice(currency, kindOf(asset)) : !(amount * price >= DUST_USD);
    };
    const known = new Set(['manual', ...s.sources.filter((x) => x.known).map((x) => x.key)]);
    const held = s.assets
        .map((asset) => ({asset, amount: +asset.amount, source: historySource(asset)}))
        .filter((h) => isFinite(h.amount) && !(isAddressAsset(h.asset) && isDust(h.asset, h.amount)));
    // the sources whose balances are as last read (one that never loaded has none on the dashboard: it isn't
    // in the point; one that had none, or only dust, when it was read is: see SourceState.asRead)
    const kept = [...new Set([...held.map((h) => h.source), ...s.sources.filter((x) => x.asRead).map((x) => x.key)]
        .filter((source) => !known.has(source)))];

    let settled = s.sources.every((x) => x.settled);
    // (a balance that can't be read again is as it was then; dust of that kind, left out, doesn't count)
    const unchecked = new Set(s.sources.flatMap((x) => x.unchecked ?? []));
    let complete = settled && !kept.length && s.sources.every((x) => x.known && !x.partial)
        && !held.some((h) => unchecked.has(h.asset.id));
    // every price to record, by its key: the currencies held (each as what it is), then the rates
    const wanted = new Map<string, {currency: string; kind: AssetKind; isHeld: boolean}>();
    held.forEach(({asset}) => wanted.set(priceKey(asset.currency, kindOf(asset)),
        {currency: asset.currency, kind: kindOf(asset), isHeld: true}));
    const rate = (currency: string, kind: AssetKind) => {
        if (!wanted.has(priceKey(currency, kind))) wanted.set(priceKey(currency, kind), {currency, kind, isHeld: false});
    };
    COIN_RATES.forEach((currency) => rate(currency, 'crypto'));
    RATES.filter((c) => s.rates[c]).forEach((currency) => rate(currency, 'fiat'));
    const prices = new Map<string, number>();
    const borrowed: string[] = [];
    wanted.forEach(({currency, kind, isHeld}, key) => {
        const price = priceIn(s.fresh, currency, kind);
        if (price !== undefined) {
            prices.set(key, price);
            return;
        }
        // a price of an earlier visit isn't one of now, but says that there is one to wait for (one only
        // for the rates isn't asked for: it never comes); meanwhile it is recorded as the history had it
        // lately, if it had (see lastKnownPrices)
        const coming = isPriced(currency, s.shown, kind) || (isHeld && s.pricePending(currency, kind));
        if (coming) settled = false;
        if (coming || (isHeld && s.mayHavePrice(currency, kind))) complete = false;
        const known = s.lastKnown?.get(key);
        if (known !== undefined) {
            prices.set(key, known);
            borrowed.push(key);
            complete = false;
        }
    });
    if (!settled && !s.waited) return null;

    // (switched on, but neither known nor kept: what it held isn't known; whatever else isn't in the point
    // wasn't switched on)
    const unloaded = s.sources.map((x) => x.key).filter((key) => !known.has(key) && !kept.includes(key));
    const point: HistoryPoint = {at: s.at, amounts: new Map(), prices, sources: [...known, ...kept], unloaded, complete};
    if (kept.length) point.kept = kept;
    if (borrowed.length) point.borrowed = borrowed;
    const balances = new Map<string, HistoryBalance>();
    held.forEach(({asset, amount, source}) => {
        // (two balances with one id: an exchange that lists a coin twice)
        point.amounts.set(asset.id, (point.amounts.get(asset.id) ?? 0) + amount);
        balances.set(asset.id, {
            currency: asset.currency, name: asset.name, kind: kindOf(asset), source,
        });
    });
    return {point, balances, settled};
}
