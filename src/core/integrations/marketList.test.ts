import { marketsDemand, marketsStale, MARKETS_MIN_GAP_MS, MARKETS_TTL_MS, plausibleMarkets } from './marketList';
import { isEarnWrapper } from './binance/binanceApiClient';

const now = 1_800_000_000_000;
const list = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`C${i}`, {}]));

describe('a saved market list', () => {
  it('is due again after a day, or when saved after "now" (the clock went back)', () => {
    expect(marketsStale(now - 3_600_000, now)).toBe(false);
    expect(marketsStale(now - MARKETS_TTL_MS - 1, now)).toBe(true);
    expect(marketsStale(now + 60_000, now)).toBe(true);
    expect(marketsStale(0, now)).toBe(true); // never loaded by this version
  });

  it('is not replaced by a reply with hardly any coins', () => {
    expect(plausibleMarkets(list(900))).toBe(true);
    expect(plausibleMarkets(list(3))).toBe(false);
    expect(plausibleMarkets({})).toBe(false);
    expect(plausibleMarkets(null)).toBe(false);
  });
});

describe('a held coin the market list lacks', () => {
  const markets = { BTC: {}, ETH: {} };
  it('loads the list again when it is over an hour old (a newer listing)', () => {
    expect(marketsDemand(['BTC', 'NEW'], markets, [], now - MARKETS_MIN_GAP_MS - 1, now)).toBe('load');
  });
  it('is remembered as not listed when the list is fresh (a delisted coin left in a wallet)', () => {
    expect(marketsDemand(['BTC', 'OLD', 'OLD'], markets, [], now - 60_000, now)).toEqual(['OLD']);
  });
  it('asks nothing once it is remembered, or when every coin is listed', () => {
    expect(marketsDemand(['BTC', 'OLD'], markets, ['OLD'], now - MARKETS_TTL_MS, now)).toBeNull();
    expect(marketsDemand(['BTC', 'ETH'], markets, [], 0, now)).toBeNull();
  });
});

describe('Binance Simple Earn in the spot balances', () => {
  const markets = { BTC: { symbol: 'BTC', precision: 8 }, LDO: { symbol: 'LDO', precision: 8 } } as never;
  it('takes an LD name the market list lacks for the earn stand-in, also of an earn-only coin', () => {
    expect(isEarnWrapper('LDBTC', markets)).toBe(true);
    expect(isEarnWrapper('LDBFUSD', markets)).toBe(true); // BFUSD isn't traded in spot
  });
  it('keeps a listed coin of its own whose name starts with LD', () => {
    expect(isEarnWrapper('LDO', markets)).toBe(false);
    expect(isEarnWrapper('BTC', markets)).toBe(false);
  });
});
