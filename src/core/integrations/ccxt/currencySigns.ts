// integrations/ccxt/currencySigns.ts — what an exchange tells of a currency, as ccxt has it once its markets are loaded.
import {CurrencySigns} from "../../domain/currencyKind";

/** Where ccxt says a currency is money only because the exchange gives no network for it. */
const GUESSING = new Set(['kucoin']);

/** What of an exchange of ccxt is read here. */
interface Told {
    id?: string,
    currencies?: Record<string, { type?: string, name?: string, networks?: object, info?: unknown } | undefined>,
    markets?: Record<string, { base: string, quote: string, spot?: boolean }>,
}

export function currencySigns(instance: Told, code: string): CurrencySigns {
    const known = instance.currencies?.[code];
    const markets = Object.values(instance.markets ?? {}).filter((m) => m.base === code || m.quote === code);
    return {
        money: known?.type === 'fiat',
        guessed: known?.type === 'fiat' && GUESSING.has(instance.id ?? ''),
        pays: markets.some((m) => m.spot && m.quote === code),
        traded: markets.some((m) => !m.spot || m.base === code),
        name: known?.name ?? undefined,
        networks: Object.keys(known?.networks ?? {}),
        // (where the exchange gives no list ccxt makes one of its markets, and it has some currencies of its own: those
        // are without the exchange's words on them)
        listed: !!known?.info,
    };
}
