// DemoAssetsGenerator/demoHistory.ts — a made-up balance history for the demo, so that it shows how the
// total has changed as a wallet with a year of history would, and how it went over that year (the History
// view). Nothing of it is saved. Each holding was worth a little more or less at each period's start (the
// prices are today's: only the amounts differ), and in between it wanders from one to the next. Its points
// are as far apart as a real history keeps them (see balanceHistory), if fewer: an hour apart over the last
// two days, four hours over the last month, a day before that.
import AssetDTO from "../../domain/AssetDTO";
import {type AssetKind, kindOf} from "../../domain/currencyKind";
import PriceService from "../../services/PriceService";
import {isPriced} from "../../ui/portfolio";
import {assetSource, isManual, MANUAL_SOURCE} from "../../ui/visual";
import {SHOWN_COINS, SHOWN_FIAT} from "../../ui/money";
import {BalanceHistory, HistoryBalance, HistoryPoint, priceKey} from "../../history/balanceHistory";
import {CHANGE_PERIODS} from "../../history/totalChange";

/** how far each holding's amount strays at each period's start (as a share), and how much less there was
 *  then: a wallet that grows over the year */
const SPREAD = [0.06, 0.14, 0.24, 0.36, 0.6];
const GROWTH = [0.005, 0.02, 0.06, 0.12, 0.3];

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

/** A number in [0, 1) that is always the same for the same text. */
function hash(text: string): number {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return (h >>> 0) / 2 ** 32;
}

export function demoHistory(assets: AssetDTO[], prices: PriceService, now: number): BalanceHistory {
    const balances = new Map<string, HistoryBalance>();
    const rates = new Map<string, number>();
    const price = (currency: string, kind: AssetKind) => {
        if (isPriced(currency, prices, kind)) rates.set(priceKey(currency, kind), prices.usdOf(currency, kind));
    };
    assets.forEach((a) => {
        balances.set(a.id, {currency: a.currency, name: a.name, kind: kindOf(a), source: isManual(a) ? MANUAL_SOURCE.key : assetSource(a).key});
        price(a.currency, kindOf(a));
    });
    SHOWN_COINS.forEach((c) => price(c, 'crypto'));
    SHOWN_FIAT.forEach((c) => price(c, 'fiat'));
    const sources = [...new Set([...balances.values()].map((b) => b.source))];
    // how much of each holding there was at each period's start (now: all of it), the change of the total
    // over each period counted from these
    const anchors = [{ms: 0, factor: () => 1}, ...CHANGE_PERIODS.map(({key, ms}, i) => ({
        ms, factor: (id: string) => 1 - GROWTH[i] + (hash(id + key) - 0.5) * SPREAD[i],
    }))];
    const ages = new Set(anchors.slice(1).map((a) => a.ms));
    for (let age = HOUR; age < 2 * DAY; age += HOUR) ages.add(age);
    for (let age = 2 * DAY; age < 31 * DAY; age += 4 * HOUR) ages.add(age);
    for (let age = 31 * DAY; age < anchors[anchors.length - 1].ms; age += DAY) ages.add(age);
    /** a holding's part at `age`: from one period's start to the next, wandering in between (as much as the
     *  amounts there differ, or a little), the same each time it is asked */
    const factorAt = (id: string, age: number) => {
        const k = anchors.findIndex((a) => a.ms >= age);
        if (anchors[k].ms === age) return anchors[k].factor(id);
        const from = anchors[k - 1], to = anchors[k];
        const f = (age - from.ms) / (to.ms - from.ms);
        const a = from.factor(id), b = to.factor(id);
        const wander = Math.sin(Math.PI * f) * Math.sin(f * (5 + 7 * hash(id + 'f')) + hash(id) * 6.3) * (0.006 + Math.abs(b - a) * 0.6);
        return a + (b - a) * f + wander;
    };
    const points = [...ages].sort((x, y) => y - x).map((age): HistoryPoint => {
        const amounts = new Map<string, number>();
        assets.forEach((a) => {
            const amount = +a.amount;
            if (!isFinite(amount)) return;
            amounts.set(a.id, (amounts.get(a.id) ?? 0) + amount * Math.max(0, factorAt(a.id, age)));
        });
        return {at: now - age, amounts, prices: rates, sources, complete: true};
    });
    return {balances, points};
}
