// services/fiatRateSource.ts — which exchange rates price fiat, and whether a fiat holding's price is
// fresh. CoinGecko's rates come first (see PriceService), Monobank's are the fallback: for the currencies
// CoinGecko has no rate for, and for all of them once CoinGecko's saved rates are old while Monobank's
// came on this visit.
import type {FiatRates} from "../integrations/coingecko/apiClient";

/** CoinGecko's saved rates price fiat this long after they came, even when Monobank's are fresher: so
 *  that sums don't jump between the two (1.3–1.6% apart for some, as GBP and PLN) whenever Monobank
 *  answers first. After that, fresh Monobank rates are taken over them. */
export const SAVED_RATES_KEPT_MS = 6 * 60 * 60_000;

/** CoinGecko's rates if they may price fiat now: young enough, or there are no fresh ones of Monobank's.
 *  `at`: when they came (0: not known, as for rates saved before it was kept). */
export function usableCoinGeckoRates(rates: FiatRates | null, at: number, monobankFresh: boolean, now: number): FiatRates | null {
    if (!rates) return null;
    return !monobankFresh || (at > 0 && now - at < SAVED_RATES_KEPT_MS) ? rates : null;
}

export interface FiatSources {
    /** CoinGecko's rates that price fiat now (see usableCoinGeckoRates) */
    coinGeckoRates: FiatRates | null;
    /** they came on this visit */
    coinGeckoFresh: boolean;
    /** Monobank's rates came on this visit */
    monobankFresh: boolean;
}

/** The price of a fiat currency is fresh: by the source that prices it (USD needs none). */
export function fiatFresh(currency: string, s: FiatSources): boolean {
    const code = currency.toUpperCase();
    if (code === 'USD') return true;
    return s.coinGeckoRates?.[code] ? s.coinGeckoFresh : s.monobankFresh;
}

/** Every one of these fiat currencies is priced fresh; with none (or USD alone), whether any rates came on
 *  this visit. */
export function fiatPricesFresh(currencies: string[], s: FiatSources): boolean {
    const priced = currencies.filter((c) => c.toUpperCase() !== 'USD');
    return priced.length ? priced.every((c) => fiatFresh(c, s)) : s.coinGeckoFresh || s.monobankFresh;
}
