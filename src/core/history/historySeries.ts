// history/historySeries.ts — what Allocation's History view draws: the wallet's worth at each point of the
// history and now, in the currency the sums are shown in, as one line (the total) or as layers that add up
// to it: by type, by currency, or each holding on its own. The whole history, from its first point.
//
// A point is valued as the change of the total values one (see totalsOf): each balance at its price then,
// in the currency at its rate then. A price a point lacks is the last one before it (a coin whose price
// didn't come that once isn't drawn as sold for a moment); one never known before is none, the balance
// worth nothing there. A point that lacks a source the points on both sides of it have (taken before that
// source had loaded, see HistoryPoint.complete) is left out: it would draw a dip of all that source holds.
import type {CurrencyKind, CurrencyPick} from "../domain/currencyKind";
import {BalanceHistory, HistoryPoint, POINT_EVERY, pointSources, priceKey} from "./balanceHistory";

export type HistoryKind = 'total' | 'type' | 'currency' | 'holding';

/** the choices, as the switch says them (short: they share a line with the views) and as their tips do */
export const HISTORY_KINDS: { key: HistoryKind; label: string; title: string }[] = [
    {key: 'total', label: 'Total', title: 'The total'},
    {key: 'type', label: 'Type', title: 'By type: fiat and crypto'},
    {key: 'currency', label: 'Currency', title: 'By currency'},
    {key: 'holding', label: 'Holding', title: 'Each holding'},
];

export const isHistoryKind = (key: unknown): key is HistoryKind => HISTORY_KINDS.some((k) => k.key === key);

/** What a holding is now, as the dashboard values it (the last point: the total as the cards say it). */
export interface HeldNow {
    id: string;
    code: string;
    kind: CurrencyKind;
    /** its worth in dollars; 0 without a price */
    usd: number;
    priced: boolean;
    /** its source, as in historySource ('manual', 'address:0x…'…): which a point lacks is said of it */
    source?: string;
}

/** A layer: its key as the dashboard's charts name it ('type:fiat', 'cur:crypto:BTC', 'hold:<id>'), so it
 *  takes its color and its focus from them, and its worth at each time. */
export interface HistoryLayer {
    key: string;
    /** "Fiat", "BTC"; a holding's currency */
    label: string;
    kind: CurrencyKind;
    values: number[];
}

export interface HistorySeries {
    /** oldest first, the last one now */
    times: number[];
    /** the total at each: all of it, a debt taking from it, as the total card counts it */
    totals: number[];
    /** for the kind asked for, the first at the bottom: fiat before crypto, then the most worth now first
     *  (as the donut's rings are ordered); none for the total. A balance worth less than nothing takes
     *  nothing from a layer (a layer can't be drawn below zero; the donut leaves it out too). */
    layers: HistoryLayer[];
    /** how many of `times`, from the first, are points of the history (the rest: now) */
    recorded: number;
    /** 1 where the last point of the history drawn gave way to now (it is from these 15 minutes): it is still
     *  one of the history's, as `leftAfter` counts it */
    gaveWay: number;
    /** for each of those, the sources of now it lacks: it was taken before they had loaded (not complete) */
    lacks: string[][];
    /** for each of those, how many points would be drawn without it: those next to it may then be dips, or
     *  no longer be (see the head of the file) */
    leftAfter: number[];
}

const isUsd = (c: CurrencyPick) => c.kind === 'fiat' && c.code === 'USD';
const fine = (n: number | undefined): n is number => n !== undefined && isFinite(n);

/** The key of the layer a balance of `currency` (as `kind`) with id `id` is in, for `kind` asked for. */
function layerKey(by: HistoryKind, id: string, currency: string, kind: CurrencyKind): string {
    if (by === 'type') return 'type:' + kind;
    if (by === 'currency') return 'cur:' + kind + ':' + currency;
    return 'hold:' + id;
}

/** Whether `p` is worth drawing between `before` and `after` (either may be none): see the head of the file. */
function worthDrawing(p: HistoryPoint | undefined, before: HistoryPoint | undefined, after: HistoryPoint | undefined): boolean {
    if (!p) return false;
    if (p.complete) return true;
    const around = [before, after].filter(Boolean) as HistoryPoint[];
    if (!around.length) return true;
    const has = pointSources(p.sources);
    // (those of either side that both have: an address of the one after is in one before saved under
    // MetaMask, which read them all, see pointSources)
    const common = [...new Set(around.flatMap((q) => q.sources))]
        .filter((s) => around.every((q) => pointSources(q.sources).has(s)));
    return common.every((s) => has.has(s));
}

/** Which of `past` are worth drawing, and the first of those with a rate for `currency` (-1: none): the
 *  series starts there (before it, nothing to say a sum in), and draws those worth it from there on. */
function drawnOf(past: HistoryPoint[], currency: CurrencyPick): { drawn: boolean[]; first: number } {
    const drawn = past.map((p, i) => worthDrawing(p, past[i - 1], past[i + 1]));
    const key = priceKey(currency.code, currency.kind);
    const rated = (p: HistoryPoint) => isUsd(currency) || (fine(p.prices.get(key)) && (p.prices.get(key) as number) > 0);
    return {drawn, first: past.findIndex((p, i) => drawn[i] && rated(p))};
}

/** How many of `past` are drawn, in `currency`. */
function drawnCount(past: HistoryPoint[], currency: CurrencyPick): number {
    const {drawn, first} = drawnOf(past, currency);
    return first < 0 ? 0 : drawn.slice(first).filter(Boolean).length;
}

/** How many points of `history` the History view draws at `now`, in `currency` (it is offered from 2 on). */
export function historyPointsDrawn(history: BalanceHistory | null, now: number, currency: CurrencyPick): number {
    return history ? drawnCount(history.points.filter((p) => p.at <= now), currency) : 0;
}

/** The series of `history` and of now (`held`, `unitNow` the currency's price in dollars now), by `by`. */
export function historySeries(history: BalanceHistory | null, held: HeldNow[], currency: CurrencyPick, unitNow: number,
                              now: number, by: HistoryKind): HistorySeries {
    const times: number[] = [];
    const totals: number[] = [];
    const rows: Map<string, number>[] = [];
    const lacks: string[][] = [];
    const leftAfter: number[] = [];
    const sourcesNow = [...new Set(held.filter((h) => h.priced && h.source).map((h) => h.source as string))];
    const about = new Map<string, { label: string; kind: CurrencyKind }>();
    const describe = (currency: string, kind: CurrencyKind) => ({
        label: by === 'type' ? kindLabel(kind) : currency, kind,
    });
    const lastPrice = new Map<string, number>();
    let lastUnit: number | undefined = isUsd(currency) ? 1 : undefined;
    const add = (row: Map<string, number>, key: string, value: number) => row.set(key, (row.get(key) ?? 0) + Math.max(0, value));

    if (history) {
        const past = history.points.filter((p) => p.at <= now);
        const {drawn, first} = drawnOf(past, currency);
        const count = first < 0 ? 0 : drawn.slice(first).filter(Boolean).length;
        // Without the one at i, the one before it is between the two around them, and so is the one after;
        // the rest are as they were. Where the first drawn could change (i is it, or next to it), counted again.
        const without = (i: number) => (i <= first + 1
            ? drawnCount([...past.slice(0, i), ...past.slice(i + 1)], currency)
            : count - 1
                - +!!drawn[i - 1] + +worthDrawing(past[i - 1], past[i - 2], past[i + 1])
                - +!!drawn[i + 1] + +worthDrawing(past[i + 1], past[i - 1], past[i + 2]));
        // the sources a point missed are those the next complete one has (they were in the wallet then: not one
        // added since); with none after it, those of now
        const nextComplete: (HistoryPoint | undefined)[] = [];
        let next: HistoryPoint | undefined;
        for (let i = past.length - 1; i >= 0; i--) {
            nextComplete[i] = next;
            if (past[i].complete) next = past[i];
        }
        for (let i = 0; i < past.length; i++) {
            if (!drawn[i]) continue;
            const p = past[i];
            p.prices.forEach((price, key) => { if (fine(price)) lastPrice.set(key, price); });
            if (!isUsd(currency)) {
                const unit = p.prices.get(priceKey(currency.code, currency.kind));
                if (fine(unit) && unit > 0) lastUnit = unit;
            }
            // (no rate for the currency yet: nothing to say it in)
            if (lastUnit === undefined) continue;
            const row = new Map<string, number>();
            let total = 0;
            p.amounts.forEach((amount, id) => {
                const balance = history.balances.get(id);
                if (!balance || !isFinite(amount)) return;
                const price = lastPrice.get(priceKey(balance.currency, balance.kind));
                if (price === undefined) return;
                const value = amount * price / (lastUnit as number);
                total += value;
                if (by === 'total') return;
                const key = layerKey(by, id, balance.currency, balance.kind);
                about.set(key, describe(balance.currency, balance.kind));
                add(row, key, value);
            });
            times.push(p.at);
            totals.push(total);
            rows.push(row);
            lacks.push(p.complete ? [] : (nextComplete[i]?.sources ?? sourcesNow).filter((s) => !pointSources(p.sources).has(s)));
            leftAfter.push(without(i));
        }
    }
    let recorded = times.length;
    let gaveWay = 0;

    // now, as the dashboard shows it (where there is a rate for the currency)
    if (isFinite(unitNow) && unitNow > 0) {
        const row = new Map<string, number>();
        let total = 0;
        held.forEach((h) => {
            if (!h.priced || !isFinite(h.usd)) return;
            const value = h.usd / unitNow;
            total += value;
            if (by === 'total') return;
            const key = layerKey(by, h.id, h.code, h.kind);
            about.set(key, describe(h.code, h.kind));
            add(row, key, value);
        });
        // A point of the history from these 15 minutes gives way to it: it is the one now is recorded in place
        // of (see withPoint), and as now it isn't drawn twice, a moment apart, with a step between (one taken
        // before every source had loaded, or before a price moved).
        const slot = (at: number) => Math.floor(at / POINT_EVERY);
        if (recorded && (times[recorded - 1] >= now || slot(times[recorded - 1]) === slot(now))) {
            times.pop(); totals.pop(); rows.pop(); lacks.pop(); leftAfter.pop(); recorded--; gaveWay = 1;
        }
        times.push(now);
        totals.push(total);
        rows.push(row);
    }

    const last = rows[rows.length - 1];
    const most = (key: string) => Math.max(0, ...rows.map((r) => r.get(key) ?? 0));
    // a currency's place: by all its holdings are worth now, then at their most (one sold since)
    const currencyOf = (key: string) => key.startsWith('hold:') ? holdingCurrency(history, held, key.slice(5)) : key;
    const groupWorth = new Map<string, [number, number]>();
    if (by === 'holding') {
        about.forEach((_, key) => {
            const c = currencyOf(key);
            const [n, m] = groupWorth.get(c) ?? [0, 0];
            groupWorth.set(c, [n + (last?.get(key) ?? 0), m + most(key)]);
        });
    }
    const worth = (key: string): [number, number] => (by === 'holding' ? groupWorth.get(currencyOf(key)) ?? [0, 0] : [last?.get(key) ?? 0, most(key)]);
    const layers = [...about.entries()].sort(([a, x], [b, y]) =>
        (+(x.kind === 'crypto') - +(y.kind === 'crypto'))
        || (worth(b)[0] - worth(a)[0]) || (worth(b)[1] - worth(a)[1])
        || (by === 'holding' ? currencyOf(a).localeCompare(currencyOf(b)) : 0)
        || ((last?.get(b) ?? 0) - (last?.get(a) ?? 0)) || (most(b) - most(a)) || a.localeCompare(b))
        .map(([key, d]) => ({key, ...d, values: rows.map((r) => r.get(key) ?? 0)}));
    return {times, totals, layers, recorded, gaveWay, lacks, leftAfter};
}

const kindLabel = (kind: CurrencyKind) => (kind === 'fiat' ? 'Fiat' : 'Crypto');

/** The currency layer key a holding is in: as held now, or as the history last saw it. */
function holdingCurrency(history: BalanceHistory | null, held: HeldNow[], id: string): string {
    const h = held.find((x) => x.id === id);
    if (h) return 'cur:' + h.kind + ':' + h.code;
    const b = history?.balances.get(id);
    return b ? 'cur:' + b.kind + ':' + b.currency : '';
}
