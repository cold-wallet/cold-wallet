// DemoAssetsGenerator/demoHistory.ts — a made-up balance history for the demo, so that it shows how the
// total has changed as a wallet with a year of history would. Nothing of it is saved. Each holding was
// worth a little more or less at each period's start (the prices are today's: only the amounts differ).
import AssetDTO from "../../domain/AssetDTO";
import {kindOf} from "../../domain/currencyKind";
import PriceService from "../../services/PriceService";
import {isPriced} from "../../ui/portfolio";
import {assetSource} from "../../ui/visual";
import {SHOWN_COINS, SHOWN_FIAT} from "../../ui/money";
import {BalanceHistory, HistoryBalance, HistoryPoint, priceKey} from "../../history/balanceHistory";
import {CHANGE_PERIODS} from "../../history/totalChange";

/** how far each holding's amount strays at each period's start (as a share), and how much less there was
 *  then: a wallet that grows over the year */
const SPREAD = [0.06, 0.14, 0.24, 0.36, 0.6];
const GROWTH = [0.005, 0.02, 0.06, 0.12, 0.3];

/** A number in [0, 1) that is always the same for the same text. */
function hash(text: string): number {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return (h >>> 0) / 2 ** 32;
}

export function demoHistory(assets: AssetDTO[], prices: PriceService, now: number): BalanceHistory {
    const balances = new Map<string, HistoryBalance>();
    const rates = new Map<string, number>();
    const price = (currency: string, kind: 'fiat' | 'crypto') => {
        if (isPriced(currency, prices, kind)) rates.set(priceKey(currency, kind), prices.usdOf(currency, kind));
    };
    assets.forEach((a) => {
        balances.set(a.id, {currency: a.currency, name: a.name, kind: kindOf(a), source: assetSource(a).key});
        price(a.currency, kindOf(a));
    });
    SHOWN_COINS.forEach((c) => price(c, 'crypto'));
    SHOWN_FIAT.forEach((c) => price(c, 'fiat'));
    const sources = [...new Set([...balances.values()].map((b) => b.source))];
    const points = CHANGE_PERIODS.map(({key, ms}, i): HistoryPoint => {
        const amounts = new Map<string, number>();
        assets.forEach((a) => {
            const amount = +a.amount;
            if (!isFinite(amount)) return;
            const factor = 1 - GROWTH[i] + (hash(a.id + key) - 0.5) * SPREAD[i];
            amounts.set(a.id, (amounts.get(a.id) ?? 0) + amount * factor);
        });
        return {at: now - ms, amounts, prices: rates, sources, complete: true};
    }).reverse();
    return {balances, points};
}
