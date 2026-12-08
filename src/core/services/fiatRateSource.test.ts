import { ageOf, fiatFresh, fiatPricesFresh, SAVED_RATES_KEPT_MS, usableCoinGeckoRates } from './fiatRateSource';

const rates = { USD: 1, EUR: 1.1, GBP: 1.3 };
const NOW = 1_800_000_000_000;
const HOUR = 60 * 60_000;

describe('CoinGecko\'s saved rates', () => {
  it('price fiat while they are young, even when Monobank\'s are fresher', () => {
    expect(usableCoinGeckoRates(rates, NOW - 60_000, NOW - 1_000, NOW)).toBe(rates);
    expect(usableCoinGeckoRates(rates, NOW - SAVED_RATES_KEPT_MS + 1, NOW, NOW)).toBe(rates);
  });

  it('give way once old to Monobank\'s that came after them on this visit', () => {
    expect(usableCoinGeckoRates(rates, NOW - 7 * HOUR, NOW - 60_000, NOW)).toBeNull();
    // (and to any of this visit when it isn't known when they came)
    expect(usableCoinGeckoRates(rates, 0, NOW - 60_000, NOW)).toBeNull();
  });

  it('don\'t give way to Monobank\'s older than they are, nor while none came on this visit', () => {
    // a tab left open overnight: Monobank answered at 22:00, CoinGecko at 23:00, then neither
    expect(usableCoinGeckoRates(rates, NOW - 7 * HOUR, NOW - 8 * HOUR, NOW)).toBe(rates);
    expect(usableCoinGeckoRates(rates, NOW - 7 * HOUR, 0, NOW)).toBe(rates);
    expect(usableCoinGeckoRates(rates, 0, 0, NOW)).toBe(rates);
    expect(usableCoinGeckoRates(null, NOW, 0, NOW)).toBeNull();
  });

  it('saved "in the future" (the clock was put back since) aren\'t young: their time isn\'t known', () => {
    expect(ageOf(NOW + 24 * HOUR, NOW)).toBeNull();
    expect(usableCoinGeckoRates(rates, NOW + 24 * HOUR, NOW - 60_000, NOW)).toBeNull();
    expect(usableCoinGeckoRates(rates, NOW + 24 * HOUR, 0, NOW)).toBe(rates);
  });
});

describe('a fiat holding\'s price is fresh', () => {
  const sources = { coinGeckoRates: rates, coinGeckoFresh: false, coinGeckoAt: 0, monobankFresh: false, now: NOW };

  it('by CoinGecko for a currency its rates have, by Monobank for any other', () => {
    const cgOnly = { ...sources, coinGeckoFresh: true };
    expect(fiatFresh('eur', cgOnly)).toBe(true);
    // (Monobank has the Belarusian ruble, CoinGecko doesn't)
    expect(fiatFresh('BYN', cgOnly)).toBe(false);
    const monoOnly = { ...sources, monobankFresh: true };
    expect(fiatFresh('EUR', monoOnly)).toBe(false);
    expect(fiatFresh('BYN', monoOnly)).toBe(true);
    // old CoinGecko rates that gave way: Monobank prices them all
    expect(fiatFresh('EUR', { ...monoOnly, coinGeckoRates: null })).toBe(true);
    expect(fiatFresh('USD', { ...sources, coinGeckoRates: null })).toBe(true);
  });

  it('by CoinGecko\'s rates that are still young, though CoinGecko doesn\'t answer now', () => {
    expect(fiatFresh('EUR', { ...sources, coinGeckoAt: NOW - 20 * 60_000 })).toBe(true);
    expect(fiatFresh('EUR', { ...sources, coinGeckoAt: NOW - 7 * HOUR })).toBe(false);
    expect(fiatFresh('EUR', { ...sources, coinGeckoAt: NOW + HOUR })).toBe(false);
  });

  it('for the whole portfolio only when each one is; with no fiat but USD, once any rates came', () => {
    const s = { ...sources, coinGeckoFresh: true };
    expect(fiatPricesFresh(['EUR', 'GBP', 'USD'], s)).toBe(true);
    expect(fiatPricesFresh(['EUR', 'BYN'], s)).toBe(false);
    expect(fiatPricesFresh(['USD'], s)).toBe(true);
    expect(fiatPricesFresh([], sources)).toBe(false);
  });
});
