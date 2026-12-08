// history/totalChange.ts — how much the total has changed over a period (24 hours, 7 days…): the total now
// against the total in the point of the history nearest to the period's start, both in the currency the
// sums are shown in. Whatever made it change counts: prices, and what was put in or taken out.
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

/** The total of a point in `currency` (its units); null when the point has no rate for it. A balance whose
 *  price is missing in it counts as nothing, as in the total on screen. */
export function totalOf(point: HistoryPoint, history: BalanceHistory, currency: CurrencyPick): number | null {
    const unit = currency.kind === 'fiat' && currency.code === 'USD' ? 1 : point.prices.get(priceKey(currency.code, currency.kind));
    if (!(unit !== undefined && isFinite(unit) && unit > 0)) return null;
    let usd = 0;
    point.amounts.forEach((amount, id) => {
        const balance = history.balances.get(id);
        const price = balance && point.prices.get(priceKey(balance.currency, balance.kind));
        if (price !== undefined && isFinite(price) && isFinite(amount)) usd += amount * price;
    });
    return usd / unit;
}

/** Which of two points stands better for a moment: a complete one, then one at a server's time, then the
 *  nearer one. */
const better = (target: number) => (a: HistoryPoint, b: HistoryPoint) =>
    (+b.complete - +a.complete) || (+!b.unsure - +!a.unsure) || (Math.abs(a.at - target) - Math.abs(b.at - target));

/** The change of the total over each period there is history for, the shortest first. `total`: the total
 *  now, in `currency`. A point from the future (a clock that was ahead) is left out. */
export function totalChanges(history: BalanceHistory | null, total: number, currency: CurrencyPick, now: number): TotalChange[] {
    if (!history || !isFinite(total)) return [];
    const past = history.points.filter((p) => p.at <= now);
    const changes: TotalChange[] = [];
    CHANGE_PERIODS.forEach(({key, ms}) => {
        const target = now - ms;
        const near = past.filter((p) => Math.abs(p.at - target) <= ms * NEAR).sort(better(target));
        for (const point of near) {
            const then = totalOf(point, history, currency);
            if (then === null) continue;
            const change = total - then;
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

/** "2.4%", "12.3%", "153%"; the sign is shown apart. */
export function pctText(pct: number): string {
    const abs = Math.abs(pct);
    return (abs < 100 ? abs.toFixed(1) : Math.round(abs).toLocaleString('en-US')) + '%';
}
