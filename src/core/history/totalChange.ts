// history/totalChange.ts — how much the total has changed over a period (24 hours, 7 days…): the total now
// against the total in a point of the history near the period's start, both in the currency the sums are
// shown in. Whatever made it change counts: prices, what was put in or taken out, and a source connected or
// disconnected since; but for a source a point taken before it had loaded may lack, left out on both sides.
// See totalsOf.
// While the history is shorter than a period, the change is over what there is (3 days for 7, 2 months for
// 3): each period stands for the rungs of a ladder up to it (see RUNGS), said by the one counted from.
import type {CurrencyPick} from "../domain/currencyKind";
import {BalanceHistory, HistoryPoint, priceKey} from "./balanceHistory";

const DAY = 24 * 60 * 60_000;

export type ChangePeriod = '24h' | '7d' | '30d' | '3m' | '1y';

/** What a change is counted over: its key as shown beside the change ("3d"), its name in the menu. */
export interface Rung { key: string; ms: number; label: string }

const days = (n: number): Rung => ({key: n === 1 ? '24h' : n + 'd', ms: n * DAY, label: n === 1 ? '24 hours' : n + ' days'});
const weeks = (n: number): Rung => ({key: n + 'w', ms: n * 7 * DAY, label: n + ' weeks'});
const months = (n: number): Rung => ({key: n + 'm', ms: Math.round(n * 365 / 12) * DAY, label: n + ' months'});

/** The ladder, the shortest first: a day at a time to a week, a week at a time to a month (30 days), a month
 *  at a time to a year. Nothing longer. */
export const RUNGS: Rung[] = [
    ...[1, 2, 3, 4, 5, 6, 7].map(days), weeks(2), weeks(3), days(30),
    ...[2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(months), {key: '1y', ms: 365 * DAY, label: '1 year'},
];

const rungOf = (key: string) => RUNGS.find((r) => r.key === key) as Rung;

/** The periods to choose from, each the last rung of its stretch of the ladder: 7 days stands for 2 to 7. */
export const CHANGE_PERIODS: (Rung & { key: ChangePeriod })[] = (['24h', '7d', '30d', '3m', '1y'] as const).map((key) => ({...rungOf(key), key}));

/** The rung a point `age` ms old is counted as: the nearest, its reach going halfway to the next ones; from
 *  18 hours for a day (the wallet isn't open around the clock, and older points are kept an hour or a day
 *  apart, see balanceHistory) to half a month past a year. None outside that. */
function rungAt(age: number): number {
    for (let i = 0; i < RUNGS.length; i++) {
        const from = i ? (RUNGS[i - 1].ms + RUNGS[i].ms) / 2 : RUNGS[0].ms * 3 / 4;
        const to = i + 1 < RUNGS.length ? (RUNGS[i].ms + RUNGS[i + 1].ms) / 2 : RUNGS[i].ms * 1.5 - RUNGS[i - 1].ms / 2;
        if (age >= from && age < to) return i;
    }
    return -1;
}

export const isChangePeriod = (key: unknown): key is ChangePeriod => CHANGE_PERIODS.some((p) => p.key === key);

/** How long the change waits, as the wallet first loads, for the rest to come: dots in its place till then
 *  (see TotalChange), then the change as it stands. */
export const CHANGE_WAIT_MS = 5_000;

/** How long Allocation's change view waits for the history to be read before the treemap takes its place
 *  (a long one, decrypted on a slow phone, takes a while; one that can't be read never comes). */
export const HISTORY_WAIT_MS = 15_000;

export interface TotalChange {
    /** the period it stands for in the menu */
    period: ChangePeriod;
    /** what it is over: the period, or a shorter rung of its stretch where the history doesn't reach it */
    rung: Rung;
    /** the time of the point it is counted from */
    since: number;
    /** that point (each holding's part of the change is counted from it too, see holdingChanges) */
    point: HistoryPoint;
    /** the total now less the total then, in the currency the sums are shown in */
    change: number;
    /** the change in % of the total then; null when that wasn't above zero */
    pct: number | null;
    /** the sources of today left out of it, then and now: that point was taken before they had loaded (see
     *  totalsOf) */
    without: string[];
}

/** What there is now, as the dashboard values it: each holding's worth in dollars, its source (as in the
 *  history: 'manual', 'binance'…) and whether it has a price (one without is worth 0 in the total). */
export interface HoldingNow { id: string; source: string; usd: number; priced: boolean }

/** The sources of today a point may lack what they held then: it was taken before they had loaded (it isn't
 *  complete, and they aren't in it; a complete one without a source is from before it was connected). */
function leftOut(point: HistoryPoint, held: HoldingNow[]): Set<string> {
    if (point.complete) return new Set();
    const sources = new Set(point.sources);
    return new Set(held.filter((h) => h.priced && !sources.has(h.source)).map((h) => h.source));
}

/** The total now and the total in a point, in `currency` (its units): all there was then against all there
 *  is now, but for a balance priced only then or only now (a MetaMask token with no price now, hidden as
 *  dust, isn't counted as sold; one whose price hasn't come yet, as bought), and but for a source of today
 *  the point may lack (see leftOut), on both sides: `without`. Null when the point has no rate for the
 *  currency. */
export function totalsOf(point: HistoryPoint, history: BalanceHistory, held: HoldingNow[], currency: CurrencyPick,
                         unitNow: number): { now: number; then: number; without: string[] } | null {
    const unit = currency.kind === 'fiat' && currency.code === 'USD' ? 1 : point.prices.get(priceKey(currency.code, currency.kind));
    if (!(unit !== undefined && isFinite(unit) && unit > 0)) return null;
    // (what the point has of them is nothing: it holds only the sources listed in it)
    const without = leftOut(point, held);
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
        if (h.priced && !unpricedThen.has(h.id) && !without.has(h.source) && isFinite(h.usd)) now += h.usd;
    });
    return {now: now / unitNow, then: then / unit, without: [...without]};
}

/** The history has a point a change in `currency` may be counted from once the prices come: old enough
 *  (18 hours, see rungAt), with a rate for it. */
export function historyReaches(history: BalanceHistory | null, now: number, currency: CurrencyPick): boolean {
    const usd = currency.kind === 'fiat' && currency.code === 'USD';
    const key = priceKey(currency.code, currency.kind);
    return !!history && history.points.some((p) => p.at <= now && rungAt(now - p.at) >= 0 && (usd || p.prices.has(key)));
}

/** The change of the total over each period there is history for, the shortest first, in `currency`:
 *  `unitNow` is its price in dollars now. Each from the point of its stretch of the ladder that counts the
 *  most of what there is now: no source left out (see leftOut) and the fewest holdings without a price then
 *  (an early point may lack both); among those alike, one of the rung nearest the period first, then a
 *  complete one, then one at a server's time, then the one nearer the period's start. A point from the future
 *  (a clock that was ahead) is left out. */
export function totalChanges(history: BalanceHistory | null, held: HoldingNow[], currency: CurrencyPick, unitNow: number,
                             now: number): TotalChange[] {
    if (!history || !(isFinite(unitNow) && unitNow > 0)) return [];
    const aged = history.points.filter((p) => p.at <= now).map((point) => ({point, rung: rungAt(now - point.at)}));
    // what there is now, in dollars: what a point's count of it is measured against
    const worthNow = held.reduce((sum, h) => sum + (h.priced && isFinite(h.usd) ? h.usd : 0), 0);
    const changes: TotalChange[] = [];
    let first = 0;
    CHANGE_PERIODS.forEach(({key, ms}) => {
        const last = RUNGS.findIndex((r) => r.key === key);
        const target = now - ms;
        const near = aged.filter((a) => a.rung >= first && a.rung <= last);
        first = last + 1;
        let best: { counted: TotalChange; covered: number; out: number; rung: number; complete: boolean; sure: boolean; off: number } | null = null;
        for (const {point, rung} of near) {
            const totals = totalsOf(point, history, held, currency, unitNow);
            if (!totals) continue;
            const {then, without} = totals;
            // nothing to compare (all that is counted had no price then and has none now, or none is left):
            // not a change of 0%
            if (then === 0 && totals.now === 0) continue;
            const change = totals.now - then;
            const counted = {period: key, rung: RUNGS[rung], since: point.at, point, change, pct: then > 0 ? change / then * 100 : null, without};
            // how much of what there is now it counts, to a thousandth: a speck of dust left out doesn't
            // outweigh the rest
            const covered = worthNow > 0 ? Math.round(totals.now * unitNow / worthNow * 1000) : 0;
            const c = {counted, covered, out: without.length, rung, complete: point.complete, sure: !point.unsure, off: Math.abs(point.at - target)};
            if (!best || (c.covered - best.covered || best.out - c.out || c.rung - best.rung
                || +c.complete - +best.complete || +c.sure - +best.sure || best.off - c.off) > 0) best = c;
        }
        if (best) changes.push(best.counted);
    });
    return changes;
}

/** A holding's part in a change of the total (see holdingChanges). */
export interface HoldingChange {
    /** its worth now less its worth then, in the currency the sums are shown in */
    change: number;
    /** the change in % of its worth then; null when it wasn't held then (or was worth nothing) */
    pct: number | null;
    /** not held then: all it is worth now is a gain */
    isNew: boolean;
    /** its worth then, in the currency the sums are shown in (0 where it wasn't held then): several changes
     *  add up to one (combinedChange) */
    then: number;
}

/** Each holding's part in the change of the total since `point`, by its id, counted as totalsOf counts the
 *  total: its worth now (in `currency`, `unitNow` its price in dollars now) less its worth then. A holding
 *  that wasn't there then (bought since, or its source connected since) has come since: all of it is a gain.
 *  One without a price now, or then, has none: its change isn't known; nor has one of a source the point may
 *  lack (see leftOut). One sold since has no tile, so isn't here (it is in the change of the total). */
export function holdingChanges(point: HistoryPoint, history: BalanceHistory, held: HoldingNow[], currency: CurrencyPick,
                               unitNow: number): Map<string, HoldingChange> {
    const out = new Map<string, HoldingChange>();
    const unit = currency.kind === 'fiat' && currency.code === 'USD' ? 1 : point.prices.get(priceKey(currency.code, currency.kind));
    if (!(unit !== undefined && isFinite(unit) && unit > 0 && isFinite(unitNow) && unitNow > 0)) return out;
    const without = leftOut(point, held);
    held.forEach((h) => {
        if (!h.priced || !isFinite(h.usd) || without.has(h.source)) return;
        const now = h.usd / unitNow;
        const amount = point.amounts.get(h.id);
        if (amount === undefined) {
            out.set(h.id, {change: now, pct: null, isNew: true, then: 0});
            return;
        }
        const balance = history.balances.get(h.id);
        const price = balance && point.prices.get(priceKey(balance.currency, balance.kind));
        if (price === undefined || !isFinite(price) || !isFinite(amount)) return;
        const then = amount * price / unit;
        out.set(h.id, {change: now - then, pct: then > 0 ? (now - then) / then * 100 : null, isNew: false, then});
    });
    return out;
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
