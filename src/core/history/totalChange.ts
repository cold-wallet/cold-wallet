// history/totalChange.ts — how much the total has changed over a period (24 hours, 7 days…): the total now
// against the total in the point of the history nearest to the period's start, both in the currency the
// sums are shown in. Whatever made it change counts: prices, what was put in or taken out, and a source
// connected or disconnected since. See totalsOf. While the wallet loads, a source not in yet stands at what
// it held when last seen (see lastSeen), rather than read as all of it spent.
import type {CurrencyPick} from "../domain/currencyKind";
import {BalanceHistory, HistoryPoint, priceKey} from "./balanceHistory";

const DAY = 24 * 60 * 60_000;

export type ChangePeriod = '24h' | '7d' | '30d' | '3m' | '1y';

export const CHANGE_PERIODS: { key: ChangePeriod; ms: number; label: string }[] = [
    {key: '24h', ms: DAY, label: '24 hours'},
    {key: '7d', ms: 7 * DAY, label: '7 days'},
    {key: '30d', ms: 30 * DAY, label: '30 days'},
    {key: '3m', ms: 91 * DAY, label: '3 months'},
    {key: '1y', ms: 365 * DAY, label: '1 year'},
];

export const isChangePeriod = (key: unknown): key is ChangePeriod => CHANGE_PERIODS.some((p) => p.key === key);

/** A point this far from the period's start, at most, stands for it (a quarter of the period: the wallet
 *  isn't open around the clock, and older points are kept an hour or a day apart, see balanceHistory). */
const NEAR = 1 / 4;

export interface TotalChange {
    period: ChangePeriod;
    /** the time of the point it is counted from */
    since: number;
    /** the total now less the total then, in the currency the sums are shown in */
    change: number;
    /** the change in % of the total then; null when that wasn't above zero */
    pct: number | null;
}

/** What there is now, as the dashboard values it: each holding's worth in dollars, its source (as in the
 *  history: 'manual', 'binance'…) and whether it has a price (one without is worth 0 in the total). */
export interface HoldingNow { id: string; source: string; usd: number; priced: boolean }

/** The total now and the total in a point, in `currency` (its units): all there was then against all there
 *  is now, but for a balance priced only then or only now (a MetaMask token with no price now, hidden as
 *  dust, isn't counted as sold; one whose price hasn't come yet, as bought). Null when the point has no rate
 *  for the currency, or may lack what a source of today held then: one taken before that source had loaded
 *  (not complete, and without it; a complete one without it is from before it was connected). `standIn`: the
 *  dollar worth, by id, of balances counted now as they were when last seen (see lastSeen). */
export function totalsOf(point: HistoryPoint, history: BalanceHistory, held: HoldingNow[], currency: CurrencyPick,
                         unitNow: number, standIn: Map<string, number> = new Map()): { now: number; then: number } | null {
    const unit = currency.kind === 'fiat' && currency.code === 'USD' ? 1 : point.prices.get(priceKey(currency.code, currency.kind));
    if (!(unit !== undefined && isFinite(unit) && unit > 0)) return null;
    const sources = new Set(point.sources);
    if (!point.complete && (held.some((h) => h.priced && !sources.has(h.source))
        || [...standIn.keys()].some((id) => !sources.has(history.balances.get(id)?.source ?? '')))) return null;
    const unpricedNow = new Set(held.filter((h) => !h.priced).map((h) => h.id));
    const unpricedThen = new Set<string>();
    let then = 0;
    point.amounts.forEach((amount, id) => {
        const balance = history.balances.get(id);
        if (!balance || unpricedNow.has(id) || !isFinite(amount)) return;
        const price = point.prices.get(priceKey(balance.currency, balance.kind));
        if (price !== undefined && isFinite(price)) then += amount * price;
        else unpricedThen.add(id);
    });
    let now = 0;
    held.forEach((h) => {
        if (h.priced && !unpricedThen.has(h.id) && isFinite(h.usd)) now += h.usd;
    });
    standIn.forEach((usd, id) => {
        if (!unpricedThen.has(id)) now += usd;
    });
    return {now: now / unitNow, then: then / unit};
}

/** What the sources not in yet held when last seen, for while the wallet loads (one is in once it has a
 *  balance, priced or not): each of their balances' worth in dollars, by id, at the prices of then. Its
 *  sources are those of the newest complete point (one left out of it was switched off), each one's
 *  balances as in the newest point it is in. Nothing for a source never seen: it isn't in the past points
 *  either, so its coming in later is money put in. */
export function lastSeen(history: BalanceHistory, held: HoldingNow[], now: number): Map<string, number> {
    const newestFirst = history.points.filter((p) => p.at <= now).reverse();
    const worth = new Map<string, number>();
    const complete = newestFirst.find((p) => p.complete);
    if (!complete) return worth;
    const inNow = new Set(held.map((h) => h.source));
    complete.sources.filter((source) => !inNow.has(source)).forEach((source) => {
        const last = newestFirst.find((p) => p.sources.includes(source)) ?? complete;
        last.amounts.forEach((amount, id) => {
            const balance = history.balances.get(id);
            if (!balance || balance.source !== source || !isFinite(amount)) return;
            const price = last.prices.get(priceKey(balance.currency, balance.kind));
            if (price !== undefined && isFinite(price)) worth.set(id, amount * price);
        });
    });
    return worth;
}

/** Which of two points stands better for a moment: a complete one, then one at a server's time, then the
 *  nearer one. */
const better = (target: number) => (a: HistoryPoint, b: HistoryPoint) =>
    (+b.complete - +a.complete) || (+!b.unsure - +!a.unsure) || (Math.abs(a.at - target) - Math.abs(b.at - target));

/** The change of the total over each period there is history for, the shortest first, in `currency`:
 *  `unitNow` is its price in dollars now. A point from the future (a clock that was ahead) is left out.
 *  `loading`: the wallet's balances aren't all in yet, a source not in yet counts as when last seen. */
export function totalChanges(history: BalanceHistory | null, held: HoldingNow[], currency: CurrencyPick, unitNow: number,
                             now: number, loading = false): TotalChange[] {
    if (!history || !(isFinite(unitNow) && unitNow > 0)) return [];
    const past = history.points.filter((p) => p.at <= now);
    const standIn = loading ? lastSeen(history, held, now) : new Map<string, number>();
    const changes: TotalChange[] = [];
    CHANGE_PERIODS.forEach(({key, ms}) => {
        const target = now - ms;
        const near = past.filter((p) => Math.abs(p.at - target) <= ms * NEAR).sort(better(target));
        for (const point of near) {
            const totals = totalsOf(point, history, held, currency, unitNow, standIn);
            if (!totals) continue;
            const {then} = totals;
            const change = totals.now - then;
            changes.push({period: key, since: point.at, change, pct: then > 0 ? change / then * 100 : null});
            return;
        }
    });
    return changes;
}

/** The period to show: the one chosen, or the nearest one there is history for (a shorter one first). */
export function shownChange(changes: TotalChange[], chosen: ChangePeriod): TotalChange | null {
    if (!changes.length) return null;
    const at = CHANGE_PERIODS.findIndex((p) => p.key === chosen);
    const distance = (c: TotalChange) => {
        const i = CHANGE_PERIODS.findIndex((p) => p.key === c.period);
        return Math.abs(i - at) * 2 + (i > at ? 1 : 0);
    };
    return [...changes].sort((a, b) => distance(a) - distance(b))[0];
}

/** "2.4%", "12.3%", "153%"; "<0.1%" for a change too little to show at one decimal (not "0.0%", which
 *  reads as none). The sign is shown apart. */
export function pctText(pct: number): string {
    const abs = Math.abs(pct);
    if (abs > 0 && abs < 0.05) return '<0.1%';
    // (by the value as shown: 99.96 is "100%", as 100.4 is)
    return (Math.round(abs * 10) / 10 < 100 ? abs.toFixed(1) : Math.round(abs).toLocaleString('en-US')) + '%';
}

/** "₫19,888,039,740,997" as "₫19.9T", "+$764,000,182.71" as "+$764M": a sum of `min` or more, shorter. */
export function compactSum(text: string, min: number): string {
    const m = /^([^\d<]*)([\d,]+(?:\.\d+)?)(.*)$/.exec(text);
    const n = m ? Number(m[2].replace(/,/g, '')) : NaN;
    if (!m || !(n >= min)) return text;
    return m[1] + n.toLocaleString('en-US', {notation: 'compact', maximumFractionDigits: 1}) + m[3];
}
