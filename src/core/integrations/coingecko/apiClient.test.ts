import axios from 'axios';
import apiClient, { MARKET_PAGE_SIZE } from './apiClient';
import { expectLogs } from '../../../testLogs';

expectLogs(/^Error fetching market caps from coingecko: /);

const coin = (id: string, symbol: string, platforms?: { [p: string]: string }) => ({ id, symbol, name: id, ...(platforms ? { platforms } : {}) });
// (as CoinGecko lists them: in no useful order, an impostor first)
const list = [coin('big-pump', 'pump'), coin('pump-fun', 'pump', { solana: 'pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn' }),
  coin('the-ticker-is-eth', 'eth'), coin('ethereum', 'eth'), coin('bitcoin', 'btc'), coin('tail-a', 'tail'), coin('tail-b', 'tail')];

afterEach(() => { vi.restoreAllMocks(); });

describe('the coin directory', () => {
  beforeEach(() => { vi.spyOn(axios, 'get').mockResolvedValue({ data: list }); });

  it('names each symbol\'s coin by the market caps given, the canonical ones over them', async () => {
    const r = await apiClient.fetchCurrencies({ 'pump-fun': 9e8, 'the-ticker-is-eth': 5e12 });
    expect(r.success).toBe(true);
    expect(r.result!.currencies.PUMP.id).toBe('pump-fun');
    expect(r.result!.currencies.ETH.id).toBe('ethereum'); // (canonical, however big an impostor says it is)
    expect(r.result!.currencies.TAIL.id).toBe('tail-a');
  });

  it('with none given: the first of the list, as before', async () => {
    const r = await apiClient.fetchCurrencies(null);
    expect(r.result!.currencies.PUMP.id).toBe('big-pump');
    expect(r.result!.currencies.ETH.id).toBe('ethereum');
  });
});

describe('the market caps', () => {
  it('a page of the biggest coins: those with a market cap', async () => {
    const rest = Array.from({ length: 248 }, (_, i) => ({ id: `coin-${i}`, market_cap: 1e6 + i }));
    const get = vi.spyOn(axios, 'get').mockResolvedValue({ data: [
      { id: 'bitcoin', market_cap: 2e12 }, { id: 'wrapped-solana', market_cap: 8e8, market_cap_rank: null },
      { id: 'no-cap', market_cap: null }, { id: 'zero', market_cap: 0 }, { market_cap: 5 }, ...rest] });
    const r = await apiClient.fetchMarketCaps(3);
    expect(Object.keys(r.result!)).toHaveLength(250);
    expect(r.result!).toMatchObject({ bitcoin: 2e12, 'wrapped-solana': 8e8, 'coin-0': 1e6 });
    expect(r.result!['no-cap'] ?? r.result!.zero).toBeUndefined();
    expect(get.mock.calls[0][0]).toBe('https://api.coingecko.com/api/v3/coins/markets');
    expect((get.mock.calls[0][1] as { params: unknown }).params)
      .toEqual({ vs_currency: 'usd', order: 'market_cap_desc', per_page: MARKET_PAGE_SIZE, page: 3 });
  });

  it('asked to wait, a broken answer, or a page with hardly any: a failure', async () => {
    vi.spyOn(axios, 'get').mockRejectedValueOnce(Object.assign(new Error('x'), { response: { status: 429 } }))
      .mockResolvedValueOnce({ data: { error: 'x' } })
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ data: Array.from({ length: 199 }, (_, i) => ({ id: `c${i}`, market_cap: 1 })) });
    expect((await apiClient.fetchMarketCaps(1)).success).toBe(false);
    expect((await apiClient.fetchMarketCaps(1)).success).toBe(false);
    expect((await apiClient.fetchMarketCaps(1)).success).toBe(false);
    expect((await apiClient.fetchMarketCaps(1)).success).toBe(false);
  });
});
