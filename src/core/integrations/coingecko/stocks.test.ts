// Stocks and funds from CoinGecko: what is read of its answers, and which price can be counted on.
import axios from 'axios';
import apiClient, { STOCKS_PER_REQUEST } from './apiClient';
import { isReliable, readStockPrices, readStocks, RELIABLE_FOR_MS, RELIABLE_VOLUME_USD } from './stocks';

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

it('the prices: with what was traded and when it was new; none is made of one without a price', () => {
  expect(readStockPrices([paper('nvidia'), paper('quiet', { current_price: 5, total_volume: null, last_updated: 'soon' }),
    paper('none', { current_price: null }), paper('zero', { current_price: 0 }), paper('text', { current_price: '5' }), paper('bare', null), null]))
    .toEqual({
      nvidia: { usd: 140.85, volume: 35944064, at: Date.parse('2026-12-26T11:39:20Z') },
      quiet: { usd: 5, volume: 0, at: 0 },
    });
});

it('a price is counted on while its paper is traded enough and it isn\'t old', () => {
  const now = 1e12;
  const p = { usd: 1, volume: RELIABLE_VOLUME_USD, at: now - RELIABLE_FOR_MS };
  expect(isReliable(p, now)).toBe(true);
  expect(isReliable({ ...p, volume: RELIABLE_VOLUME_USD - 1 }, now)).toBe(false);
  // (T. Rowe Price: 32 days old, and still told with the volume of that day)
  expect(isReliable({ ...p, at: p.at - 1 }, now)).toBe(false);
  expect(isReliable({ ...p, at: 0 }, now)).toBe(false);
});

describe('the requests', () => {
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
