// history/balanceHistory.ts — the wallet's balances over time: what a point of the history holds, how
// often points are kept as they age, and how they are packed for storage.
//
// A point holds the amount of every balance and the dollar price of every currency, not sums: the total
// in any currency, the share of a currency, a source or one balance, and what came from prices and what
// from deposits can all be worked out from it later.
import {deflateSync, inflateSync} from "fflate";
import {type AssetKind, isFiatCode} from "../domain/currencyKind";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

export interface HistoryPoint {
    /** when (ms; kept to the second) */
    at: number;
    /** the amount of each balance held then, by its id */
    amounts: Map<string, number>;
    /** USD for 1 unit of each currency held then, and of the currencies a total can be shown in. By
     *  priceKey: what it is and its code ("fiat:EUR", "crypto:BTC"). */
    prices: Map<string, number>;
    /** The sources whose balances are in this point ('manual', 'binance', 'ccxt:kraken', 'address:0x…'…, as
     *  in historySource; ask through pointSources). What a source listed here doesn't hold is gone; one that
     *  isn't listed was switched off, or its balances weren't known then. */
    sources: string[];
    /** Those of `sources` whose balances are as they were last read, as the dashboard showed them: not read
     *  again yet, or they couldn't be (the point isn't complete then). Points before there was this have none
     *  such: a source not read again isn't in them. */
    kept?: string[];
    /** Those of `prices` that are as a point a little earlier had them (see lastKnownPrices): none had come
     *  on this visit yet (the point isn't complete then). Never taken again from this one. */
    borrowed?: string[];
    /** Those switched on then that aren't in `sources`: their balances weren't known yet, and may have been
     *  anything. Whatever else isn't in it wasn't switched on (connected since, or switched off then). Points
     *  before there was this have none (undefined, not []): what isn't in one of those may be either. */
    unloaded?: string[];
    /** every source switched on is in it, with every price; one with something missing never takes the
     *  place of a complete one */
    complete: boolean;
    /** its time is the device's, as no server answered (see historyClock): it may be off by any amount. A
     *  point whose time is a server's takes its place, and it is thinned away before one of those. */
    unsure?: boolean;
}

/** The key of a currency's price in a point: what it is and its code. A coin whose ticker is a fiat's
 *  code (ALL, BOB) has a price of its own, which isn't the fiat's. */
export function priceKey(currency: string, kind: AssetKind): string {
    return kind + ':' + currency;
}

/** A price key of format 1, which was the code alone (or "ALL:crypto", for a while on dev): what the
 *  code says it was is all there is to go by. */
function priceKeyOfFormat1(key: string): string {
    if (key.endsWith(':crypto')) return priceKey(key.slice(0, -':crypto'.length), 'crypto');
    return priceKey(key, isFiatCode(key) ? 'fiat' : 'crypto');
}

/** What a balance is, so that one which is gone can still be named and grouped. */
export interface HistoryBalance {
    currency: string;
    name: string;
    kind: AssetKind;
    source: string;
}

export interface BalanceHistory {
    /** every balance in the points, as it was last seen */
    balances: Map<string, HistoryBalance>;
    /** oldest first */
    points: HistoryPoint[];
}

export const emptyHistory = (): BalanceHistory => ({balances: new Map(), points: []});

/** The sources a point has, to ask of one ("does it have 'binance'?"). The balances of an address are its
 *  own source in the history ('address:<0x…>'), whether MetaMask counts them on the dashboard or not;
 *  points saved before were under one source, 'metamask', which read all the wallet's addresses: such a
 *  point has every address, and one with addresses has MetaMask's. */
export function pointSources(sources: readonly string[]): { has: (source: string) => boolean } {
    const set = new Set(sources);
    const anyAddress = sources.some((s) => s.startsWith('address:'));
    return {
        has: (source) => set.has(source)
            || (source.startsWith('address:') && set.has('metamask'))
            || (source === 'metamask' && anyAddress),
    };
}

// ----- how often points are kept -----

/** A point is recorded this often while the wallet is open. */
export const POINT_EVERY = 15 * MINUTE;

/** Points younger than `until` are kept one per `every`: the last of the best of each such stretch (see
 *  worth). */
const TIERS = [
    {until: 2 * DAY, every: POINT_EVERY},
    {until: 31 * DAY, every: HOUR},
    {until: 2 * 365 * DAY, every: DAY},
    {until: Infinity, every: WEEK},
];

/** Which stretch of `every` ms `at` is in (days start at midnight UTC, weeks on Monday). The store thins
 *  each month on its own (see historyStore): a week across two months keeps a point in each. */
const stretch = (at: number, every: number) => Math.floor((every === WEEK ? at - 4 * DAY : at) / every);

/** Which of two points of one stretch is kept: a complete one before one with something missing, then one
 *  at a server's time before one at the device's. */
const worth = (p: HistoryPoint) => (p.complete ? 2 : 0) + (p.unsure ? 0 : 1);

/** `points` (oldest first) as they are kept at `now`. A point from the future (the device's clock was
 *  ahead, or is behind now) counts as new. */
export function thin(points: HistoryPoint[], now: number): HistoryPoint[] {
    const slotOf = (p: HistoryPoint) => {
        const {every} = TIERS.find((t) => now - p.at < t.until) as typeof TIERS[number];
        return `${every}:${stretch(p.at, every)}`;
    };
    const kept: HistoryPoint[] = [];
    let slot: string | undefined;
    points.forEach((p) => {
        const before = slot;
        slot = slotOf(p);
        if (slot !== before) kept.push(p);
        else if (worth(p) >= worth(kept[kept.length - 1])) kept[kept.length - 1] = p;
    });
    return kept;
}

/** Whether points recorded from `start` to `end`, last thinned at `thinnedAt`, may need it again: some of
 *  them have reached the next age since. (Thinned "in the future", by a clock that was ahead: it may.) */
export function thinningDue(start: number, end: number, thinnedAt: number, now: number): boolean {
    const since = Math.min(thinnedAt, now);
    return TIERS.some(({until}) => start + until <= now && end + until > since);
}

/** The history with `point` in it, in place of one from the same 15 minutes; the history as it is when
 *  that one is worth more (see worth). (Each point holds every balance there is, see Snapshot: the newer of
 *  two such has nothing less.) */
export function withPoint(history: BalanceHistory, point: HistoryPoint, balances: Map<string, HistoryBalance>): BalanceHistory {
    const slot = stretch(point.at, POINT_EVERY);
    const same = (p: HistoryPoint) => stretch(p.at, POINT_EVERY) === slot;
    if (history.points.some((p) => same(p) && worth(p) > worth(point))) return history;
    const points = history.points.filter((p) => !same(p));
    points.push(point);
    points.sort((a, b) => a.at - b.at);
    return {points, balances: new Map([...history.balances, ...balances])};
}

// ----- packing -----

/** The packed format's number; a history packed by a newer version isn't touched. 2: prices by
 *  priceKey (format 1 had them by code). */
const FORMAT = 2;
export class NewerHistoryError extends Error {
}

// more digits than any sum on screen shows; a price's are most of what is stored
const AMOUNT_DIGITS = 12;
const PRICE_DIGITS = 7;
const short = (n: number, digits: number) => String(+n.toPrecision(digits));

const SAME = '';
const NONE = '-';

/** One value per point, as text: an empty one means "as in the point before" (most are). */
function pack(points: HistoryPoint[], valueOf: (p: HistoryPoint) => string | undefined): string {
    let before: string | undefined;
    return points.map((p, i) => {
        const value = valueOf(p) ?? NONE;
        const text = i > 0 && value === before ? SAME : value;
        before = value;
        return text;
    }).join(',');
}

function unpack(column: string, length: number, set: (i: number, value: string) => void) {
    if (!length) return;
    const texts = column.split(',');
    if (texts.length !== length) throw new Error('history: a damaged column');
    let before = NONE;
    texts.forEach((text, i) => {
        if (text !== SAME) before = text;
        if (before !== NONE) set(i, before);
    });
}

interface Packed {
    v: number;
    /** seconds: the first point's time, then the time passed since the point before */
    t: number[];
    b: [id: string, currency: string, name: string, kind: number, source: string][];
    /** a column of amounts for each balance, in the order of `b` */
    a: string[];
    /** a column of prices for each priceKey */
    p: [key: string, prices: string][];
    /** the sources, joined with a space */
    s: string;
    /** 1: the point is complete, 0: something is missing in it */
    c: string;
    /** 1: the point's time is the device's (see HistoryPoint.unsure); only where there is one. (A build from
     *  before it reads the rest as it is, and saves it without.) */
    u?: string;
    /** the sources kept as last read (see HistoryPoint.kept), joined with a space; only where there are some.
     *  (A build from before it reads the rest as it is, and saves it without: those points still aren't
     *  complete.) */
    k?: string;
    /** the prices as an earlier point had them (see HistoryPoint.borrowed), joined with a space; only where
     *  there are some. (A build from before it reads the rest as it is, and saves it without.) */
    o?: string;
    /** 1: the point says which sources switched on hadn't loaded (see HistoryPoint.unloaded), be it none;
     *  only where there is one. (A build from before it reads the rest as it is, and saves it without.) */
    w?: string;
    /** those sources, joined with a space; only where there are some */
    l?: string;
}

const namesIn = (points: HistoryPoint[], of: (p: HistoryPoint) => Map<string, number>) =>
    [...new Set(points.flatMap((p) => [...of(p).keys()]))];

/** a balance's kind as it is packed (whatever else is there is a coin) */
const KIND_CODES: Record<AssetKind, number> = {fiat: 0, crypto: 1, stock: 2};

export function packHistory({balances, points}: BalanceHistory): Uint8Array {
    const seconds = points.map((p) => Math.floor(p.at / 1000));
    const ids = namesIn(points, (p) => p.amounts).filter((id) => balances.has(id));
    const number = (n: number | undefined, digits: number) => n === undefined ? undefined : short(n, digits);
    const packed: Packed = {
        v: FORMAT,
        t: seconds.map((s, i) => i ? s - seconds[i - 1] : s),
        b: ids.map((id) => {
            const b = balances.get(id) as HistoryBalance;
            return [id, b.currency, b.name, KIND_CODES[b.kind], b.source];
        }),
        a: ids.map((id) => pack(points, (p) => number(p.amounts.get(id), AMOUNT_DIGITS))),
        p: namesIn(points, (p) => p.prices)
            .map((key) => [key, pack(points, (p) => number(p.prices.get(key), PRICE_DIGITS))]),
        s: pack(points, (p) => p.sources.join(' ') || undefined),
        c: pack(points, (p) => p.complete ? '1' : '0'),
    };
    if (points.some((p) => p.unsure)) packed.u = pack(points, (p) => p.unsure ? '1' : undefined);
    if (points.some((p) => p.kept?.length)) packed.k = pack(points, (p) => p.kept?.join(' ') || undefined);
    if (points.some((p) => p.borrowed?.length)) packed.o = pack(points, (p) => p.borrowed?.join(' ') || undefined);
    if (points.some((p) => p.unloaded)) packed.w = pack(points, (p) => p.unloaded ? '1' : undefined);
    if (points.some((p) => p.unloaded?.length)) packed.l = pack(points, (p) => p.unloaded?.join(' ') || undefined);
    return deflateSync(new TextEncoder().encode(JSON.stringify(packed)));
}

/** Throws when `bytes` aren't what packHistory makes (NewerHistoryError: a newer version made them). */
export function unpackHistory(bytes: Uint8Array): BalanceHistory {
    const packed = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(inflateSync(bytes))) as Packed;
    if (packed.v > FORMAT) throw new NewerHistoryError('history: made by a newer version');
    let at = 0;
    const points = packed.t.map((seconds): HistoryPoint => {
        at += seconds;
        return {at: at * 1000, amounts: new Map(), prices: new Map(), sources: [], complete: false};
    });
    const balances = new Map<string, HistoryBalance>();
    packed.b.forEach(([id, currency, name, kind, source], i) => {
        balances.set(id, {currency, name, kind: kind === KIND_CODES.fiat ? 'fiat' : kind === KIND_CODES.stock ? 'stock' : 'crypto', source});
        unpack(packed.a[i], points.length, (n, value) => points[n].amounts.set(id, +value));
    });
    const keyOf = packed.v < 2 ? priceKeyOfFormat1 : (key: string) => key;
    packed.p.forEach(([key, prices]) =>
        unpack(prices, points.length, (n, value) => points[n].prices.set(keyOf(key), +value)));
    unpack(packed.s, points.length, (n, value) => { points[n].sources = value.split(' '); });
    // (points kept by a build from before there was this one count as incomplete)
    if (packed.c) unpack(packed.c, points.length, (n, value) => { points[n].complete = value === '1'; });
    if (packed.u) unpack(packed.u, points.length, (n, value) => { if (value === '1') points[n].unsure = true; });
    if (packed.k) unpack(packed.k, points.length, (n, value) => { points[n].kept = value.split(' '); });
    if (packed.o) unpack(packed.o, points.length, (n, value) => { points[n].borrowed = value.split(' '); });
    if (packed.w) unpack(packed.w, points.length, (n, value) => { if (value === '1') points[n].unloaded = []; });
    if (packed.l) unpack(packed.l, points.length, (n, value) => { if (points[n].unloaded) points[n].unloaded = value.split(' '); });
    return {balances, points};
}
