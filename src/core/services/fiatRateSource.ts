// services/fiatRateSource.ts — which exchange rates price fiat, and whether a fiat holding's price is
// fresh. CoinGecko's rates come first (see PriceService), Monobank's are the fallback: for the currencies
// CoinGecko has no rate for, and for all of them once CoinGecko's saved rates are old and Monobank's came
// after them.
import type {FiatRates} from "../integrations/coingecko/apiClient";

/** CoinGecko's saved rates price fiat this long after they came, even when Monobank's are fresher: so
 *  that sums don't jump between the two (1.3–1.6% apart for some, as GBP and PLN) whenever Monobank
 *  answers first. In that time they also count as fresh: nothing on screen is "outdated" for them. */
export const SAVED_RATES_KEPT_MS = 6 * 60 * 60_000;

/** How long ago something came at `at`; null when that isn't known: never, or "in the future" (from
 *  before the device's clock was put back), as loadedLately takes it. */
export function ageOf(at: number, now: number): number | null {
    return at > 0 && now >= at ? now - at : null;
}

/** CoinGecko's rates that came at `at` are young enough to price fiat whatever Monobank says. */
export function youngRates(at: number, now: number): boolean {
    const age = ageOf(at, now);
    return age !== null && age < SAVED_RATES_KEPT_MS;
}

/** CoinGecko's rates if they may price fiat now: while they are young, and after that until Monobank's come
 *  after them on this visit. `at`: when they came (0: not known, as for rates saved before it was kept);
 *  `monobankAt`: when Monobank's last came on this visit (0: not yet). Rates of an unknown time give way
 *  to any of Monobank's of this visit. */
export function usableCoinGeckoRates(rates: FiatRates | null, at: number, monobankAt: number, now: number): FiatRates | null {
    if (!rates) return null;
    if (youngRates(at, now)) return rates;
    const monobankAfter = monobankAt > 0 && (ageOf(at, now) === null || monobankAt > at);
    return monobankAfter ? null : rates;
}

export interface FiatSources {
    /** CoinGecko's rates that price fiat now (see usableCoinGeckoRates) */
    coinGeckoRates: FiatRates | null;
    /** they came on this visit */
    coinGeckoFresh: boolean;
    /** when they came (0: not known) */
    coinGeckoAt: number;
    /** Monobank's rates came on this visit */
    monobankFresh: boolean;
    now: number;
}

/** The price of a fiat currency is fresh: by the source that prices it (USD needs none). CoinGecko's
 *  rates are fresh when they came on this visit or are still young (see SAVED_RATES_KEPT_MS). */
export function fiatFresh(currency: string, s: FiatSources): boolean {
    const code = currency.toUpperCase();
    if (code === 'USD') return true;
    if (s.coinGeckoRates?.[code]) return s.coinGeckoFresh || youngRates(s.coinGeckoAt, s.now);
    return s.monobankFresh;
}

/** Every one of these fiat currencies is priced fresh; with none (or USD alone), whether any rates came on
 *  this visit. */
export function fiatPricesFresh(currencies: string[], s: FiatSources): boolean {
    const priced = currencies.filter((c) => c.toUpperCase() !== 'USD');
    return priced.length ? priced.every((c) => fiatFresh(c, s)) : s.coinGeckoFresh || s.monobankFresh;
}
