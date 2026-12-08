import { fiatFresh, fiatPricesFresh, SAVED_RATES_KEPT_MS, usableCoinGeckoRates } from './fiatRateSource';

const rates = { USD: 1, EUR: 1.1, GBP: 1.3 };
const NOW = 1_800_000_000_000;

describe('CoinGecko\'s saved rates', () => {
  it('price fiat while they are young, even when Monobank\'s are fresher', () => {
    expect(usableCoinGeckoRates(rates, NOW - 60_000, true, NOW)).toBe(rates);
    expect(usableCoinGeckoRates(rates, NOW - SAVED_RATES_KEPT_MS + 1, true, NOW)).toBe(rates);
  });

  it('give way to fresh Monobank rates once old, or when it isn\'t known when they came', () => {
    expect(usableCoinGeckoRates(rates, NOW - SAVED_RATES_KEPT_MS, true, NOW)).toBeNull();
    expect(usableCoinGeckoRates(rates, 0, true, NOW)).toBeNull();
  });

  it('are still better than nothing while Monobank\'s aren\'t fresh either', () => {
    expect(usableCoinGeckoRates(rates, 0, false, NOW)).toBe(rates);
    expect(usableCoinGeckoRates(null, NOW, false, NOW)).toBeNull();
  });
});

describe('a fiat holding\'s price is fresh', () => {
  it('by CoinGecko for a currency its rates have, by Monobank for any other', () => {
    const cgOnly = { coinGeckoRates: rates, coinGeckoFresh: true, monobankFresh: false };
    expect(fiatFresh('eur', cgOnly)).toBe(true);
    // (Monobank has the Belarusian ruble, CoinGecko doesn't)
    expect(fiatFresh('BYN', cgOnly)).toBe(false);
    const monoOnly = { coinGeckoRates: rates, coinGeckoFresh: false, monobankFresh: true };
    expect(fiatFresh('EUR', monoOnly)).toBe(false);
    expect(fiatFresh('BYN', monoOnly)).toBe(true);
    // old CoinGecko rates that gave way: Monobank prices them all
    expect(fiatFresh('EUR', { ...monoOnly, coinGeckoRates: null })).toBe(true);
    expect(fiatFresh('USD', { coinGeckoRates: null, coinGeckoFresh: false, monobankFresh: false })).toBe(true);
  });

  it('for the whole portfolio only when each one is; with no fiat but USD, once any rates came', () => {
    const s = { coinGeckoRates: rates, coinGeckoFresh: true, monobankFresh: false };
    expect(fiatPricesFresh(['EUR', 'GBP', 'USD'], s)).toBe(true);
    expect(fiatPricesFresh(['EUR', 'BYN'], s)).toBe(false);
    expect(fiatPricesFresh(['USD'], s)).toBe(true);
    expect(fiatPricesFresh([], { ...s, coinGeckoFresh: false })).toBe(false);
  });
});
