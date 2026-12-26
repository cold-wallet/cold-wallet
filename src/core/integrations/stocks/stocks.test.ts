// Stocks and funds: what is read of CoinGecko's and Binance's answers, and which price can be counted on.
import axios from 'axios';
import apiClient, { STOCKS_PER_REQUEST } from '../coingecko/apiClient';
import { bestPrice, isReliable, readStockPrices, readStocks, RELIABLE_FOR_MS } from './stocks';
import binanceStocks, { contractOf } from './binanceStocks';

afterEach(() => { vi.restoreAllMocks(); });

// (as CoinGecko answered on 26.12.2026)
const paper = (id: string, market: unknown = { current_price: 140.85, total_volume: 35944064, last_updated: '2026-12-26T11:39:20Z' }) =>
  ({ id, symbol: id, name: id, asset_type: 'stock', image: 'https://x', tokenized_market_data: market });

it('the list: the ticker as it is written, only what is whole', () => {
  expect(readStocks([
    { id: 'apple', symbol: 'aapl', name: ' Apple ', asset_type: 'stock' },
    { id: 'spdr-s-p-500-etf', symbol: 'spy', name: 'SPDR S&P 500 ETF', asset_type: 'etf' },
    { id: 'gold', symbol: 'xau', name: 'Gold', asset_type: 'commodity' },
    { id: 'house', symbol: 'h', name: 'House', asset_type: 'real_estate' },
    { id: 'x', symbol: '', name: 'X', asset_type: 'stock' }, { symbol: 'y', name: 'Y', asset_type: 'stock' }, null, 'z',
  ])).toEqual([
    { id: 'apple', ticker: 'AAPL', name: 'Apple', type: 'stock' },
    { id: 'spdr-s-p-500-etf', ticker: 'SPY', name: 'SPDR S&P 500 ETF', type: 'etf' },
    { id: 'gold', ticker: 'XAU', name: 'Gold', type: 'commodity' },
  ]);
  expect(readStocks({ error: 'x' })).toEqual([]);
});

it('the prices: with whether enough was traded and when it was new; none is made of one without a price', () => {
  expect(readStockPrices([paper('nvidia'), paper('quiet', { current_price: 5, total_volume: null, last_updated: 'soon' }),
    paper('none', { current_price: null }), paper('zero', { current_price: 0 }), paper('text', { current_price: '5' }), paper('bare', null), null]))
    .toEqual({
      nvidia: { usd: 140.85, busy: true, at: Date.parse('2026-12-26T11:39:20Z') },
      quiet: { usd: 5, busy: false, at: 0 },
    });
  const traded = (volume: number) => readStockPrices([paper('x', { current_price: 5, total_volume: volume })]).x.busy;
  expect([traded(99_999), traded(100_000)]).toEqual([false, true]);
});

it('a price is counted on while its paper is traded enough and it isn\'t old', () => {
  const now = 1e12;
  const p = { usd: 1, busy: true, at: now - RELIABLE_FOR_MS };
  expect(isReliable(p, now)).toBe(true);
  expect(isReliable({ ...p, busy: false }, now)).toBe(false);
  // (T. Rowe Price: 32 days old, and still told with the volume of that day)
  expect(isReliable({ ...p, at: p.at - 1 }, now)).toBe(false);
  expect(isReliable({ ...p, at: 0 }, now)).toBe(false);
});

it('of two prices: Binance\'s, unless it is old or of another paper', () => {
  const now = 1e12;
  const p = (usd: number, busy = true, age = 0) => ({ usd, busy, at: now - age });
  const old = RELIABLE_FOR_MS + 1;
  const best = (a?: ReturnType<typeof p>, b?: ReturnType<typeof p>) => bestPrice(a, b, now)?.usd;
  expect([best(), best(p(1)), best(undefined, p(2))]).toEqual([undefined, 1, 2]);
  expect(best(p(100), p(103))).toBe(103);
  // (Pfizer: few of its tokens are traded, 28% too dear)
  expect(best(p(34.7, false), p(26.99))).toBe(26.99);
  expect(best(p(100), p(111))).toBe(100);
  expect(best(p(100), p(103, true, old))).toBe(100);
  // (neither to be counted on: the newer)
  expect(best(p(100, false, 5), p(103, true, old))).toBe(100);
  expect(best(p(100, false, 2 * old), p(103, true, old))).toBe(103);
});

describe('Binance', () => {
  it('has a contract by the ticker; a class of shares is written together, a paper of another exchange has none', () => {
    const of = (type: 'stock' | 'etf' | 'commodity', ...tickers: string[]) => tickers.map((ticker) => contractOf({ ticker, type }));
    expect(of('stock', 'AAPL', 'BRK.B', 'BRK-B', 'IB01.L', 'VWCE.DE')).toEqual(['stock:AAPL', 'stock:BRKB', 'stock:BRKB', null, null]);
    // (Kanzhun and Brent crude have one ticker)
    expect([of('stock', 'BZ'), of('commodity', 'BZ'), of('etf', 'SPY')]).toEqual([['stock:BZ'], ['commodity:BZ'], ['stock:SPY']]);
  });

  it('its contracts on stocks alone: a coin may have the ticker of one', async () => {
    const on = (baseAsset: string, over: object = {}) => ({ baseAsset, quoteAsset: 'USDT', underlyingType: 'EQUITY', status: 'TRADING', ...over });
    vi.spyOn(axios, 'get').mockResolvedValueOnce({ data: { symbols: [on('AAPL'), on('T', { underlyingType: 'COIN' }), on('XAU', { underlyingType: 'COMMODITY' }),
      on('TSLA', { quoteAsset: 'USDC' }), on('OLD', { status: 'SETTLING' }), on('SAMSUNG', { underlyingType: 'KR_EQUITY' }), null] } })
      .mockResolvedValueOnce({ data: 'blocked' });
    expect((await binanceStocks.fetchContracts()).result).toEqual(['stock:AAPL', 'commodity:XAU']);
    expect((await binanceStocks.fetchContracts()).result).toEqual([]);
  });

  it('is asked for all prices at once, without saying which are held', async () => {
    const get = vi.spyOn(axios, 'get').mockResolvedValueOnce({ data: [{ symbol: 'AAPLUSDT', price: '344.48000', time: 1798288395174 },
      { symbol: 'TSLAUSDT', price: '392.7', time: 5 }, { symbol: 'KOUSDT', price: '0.00000', time: 5 }, { symbol: 'AAPLUSDC', price: '9', time: 5 }] })
      .mockResolvedValueOnce({ data: { code: 0 } });
    expect((await binanceStocks.fetchPrices(['stock:AAPL', 'stock:KO'])).result).toEqual({ 'stock:AAPL': { usd: 344.48, busy: true, at: 1798288395174 } });
    expect(JSON.stringify(get.mock.calls[0])).not.toMatch(/AAPL|KO/);
    expect((await binanceStocks.fetchPrices(['AAPL'])).success).toBe(false);
  });

  it('a contract nobody trades any more isn\'t counted on: its price is as old as its last trade', async () => {
    const now = 1798288400000;
    // (as Binance answers: its list of the running prices, with a contract that has just stopped, is told apart by the time;
    // the other one, of the prices they go by, gives stopped contracts too, all with the time of the answer)
    vi.spyOn(axios, 'get').mockImplementation(async (url) => ({ data: url.endsWith('/premiumIndex')
      ? [{ symbol: 'GONEUSDT', indexPrice: '50', time: now }] : [{ symbol: 'GONEUSDT', price: '50', time: now - RELIABLE_FOR_MS - 1 }] }));
    const gone = (await binanceStocks.fetchPrices(['stock:GONE'])).result?.['stock:GONE'];
    expect(gone && isReliable(gone, now)).toBe(false);
  });

  it('where it turns the device away, that is a failure', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(axios, 'get').mockRejectedValue(new Error('451'));
    expect([(await binanceStocks.fetchContracts()).success, (await binanceStocks.fetchPrices(['AAPL'])).success]).toEqual([false, false]);
  });
});

describe('the requests to CoinGecko', () => {
  const calls = (get: { mock: { calls: unknown[][] } }) => get.mock.calls.map(([url, config]) => [url, (config as { params?: unknown }).params]);

  it('the prices of those asked for, a page as big as it can be; many in parts', async () => {
    const get = vi.spyOn(axios, 'get').mockImplementation(async (_url, config) => ({ data: (config?.params.ids as string).split(',').map((id) => paper(id)) }));
    const ids = Array.from({ length: STOCKS_PER_REQUEST + 1 }, (_, i) => `p${i}`);
    const r = await apiClient.fetchStockPrices(ids);
    expect(Object.keys(r.result ?? {})).toHaveLength(ids.length);
    const url = 'https://api.coingecko.com/api/v3/rwas/markets';
    expect(calls(get)).toEqual([[url, { ids: ids.slice(0, STOCKS_PER_REQUEST).join(','), per_page: 250 }], [url, { ids: 'p250', per_page: 250 }]]);
  });

  it('one that failed, or a broken answer, is a failure, not "no prices"', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(axios, 'get').mockRejectedValueOnce(new Error('429')).mockResolvedValueOnce({ data: { error: 'x' } }).mockRejectedValueOnce(new Error('429'));
    expect((await apiClient.fetchStockPrices(['apple'])).success).toBe(false);
    expect((await apiClient.fetchStockPrices(['apple'])).success).toBe(false);
    expect((await apiClient.fetchStocks()).success).toBe(false);
  });
});
