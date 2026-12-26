// The prices of the stocks held: asked for only while there are any and the wallet is open, in turn with CoinGecko's other
// requests; and the list to search.
import { act, renderHook } from '@testing-library/react';
import apiClient from './apiClient';
import useStocksLoader, { STOCK_PRICES_MS, STOCK_PRICES_RETRY_MS, STOCKS_TTL_MS } from './useStocksLoader';
import { coinGeckoFailed, COINGECKO_FAILURE_PAUSE_MS } from './gate';
import type { Stock, StockPrices } from './stocks';
import ApiResponse from '../../domain/ApiResponse';
import StorageFactory from '../../domain/StorageFactory';
import StorageRepositoryFactory from '../../../web/storage/StorageRepositoryFactory';
import InMemoryStorage from '../../../web/storage/InMemoryStorage';

const NOW = Date.parse('2026-12-26T12:00:00Z');
beforeEach(() => { vi.useFakeTimers({ now: NOW }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

const device = (storage = new InMemoryStorage()): StorageFactory => {
  const [repo, nullable] = StorageRepositoryFactory(storage);
  return { createStorage: repo, createStorageNullable: nullable };
};
const price = (usd: number) => ({ usd, volume: 1e6, at: NOW });
/** CoinGecko's answers: a price for each id asked for but `without` */
const answers = (without: string[] = []) => vi.spyOn(apiClient, 'fetchStockPrices').mockImplementation(async (ids) =>
  ApiResponse.success(200, Object.fromEntries(ids.filter((id) => !without.includes(id)).map((id) => [id, price(id.length)])) as StockPrices));
const fails = <T>() => ApiResponse.fail(429, 'too many') as ApiResponse<T>;
type Given = { needed: string[], active?: boolean, read?: boolean };
const open = (given: Given, storage = new InMemoryStorage(), wallet = storage) => {
  const [a, b] = [device(storage), device(wallet)];
  return renderHook(({ needed, active = true, read = true }: Given) => useStocksLoader(a, needed, active, b, read), { initialProps: given });
};

describe('the prices', () => {
  it('none held: nothing is asked for', async () => {
    const ask = answers(), list = vi.spyOn(apiClient, 'fetchStocks');
    open({ needed: [] });
    await pass(3 * STOCK_PRICES_MS);
    expect([ask.mock.calls.length, list.mock.calls.length]).toEqual([0, 0]);
  });

  it('of those held, each once, in one request; then every 5 minutes', async () => {
    const ask = answers();
    const { result } = open({ needed: ['nvidia', 'apple', 'nvidia'] });
    await pass(1_000);
    expect(ask.mock.calls).toEqual([[['apple', 'nvidia']]]);
    expect(result.current.stockPrices).toEqual({ apple: price(5), nvidia: price(6) });
    await pass(STOCK_PRICES_MS - 2_000);
    expect(ask).toHaveBeenCalledTimes(1);
    await pass(17_000);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('one added is asked for at once, also while a request is on its way', async () => {
    let answer: (() => void) | undefined;
    const ask = answers();
    ask.mockImplementationOnce((ids) => new Promise((r) => { answer = () => r(ApiResponse.success(200, { [ids[0]]: price(1) })); }));
    const { result, rerender } = open({ needed: ['apple'] });
    await pass(1_000);
    rerender({ needed: ['apple', 'tesla'] });
    await pass(2_000);
    expect(ask).toHaveBeenCalledTimes(1);
    answer?.();
    await pass(2_000);
    expect(ask.mock.calls[1]).toEqual([['apple', 'tesla']]);
    expect(Object.keys(result.current.stockPrices)).toEqual(['apple', 'tesla']);
  });

  it('one CoinGecko has no price for isn\'t asked for again and again', async () => {
    const ask = answers(['quiet']);
    const { result } = open({ needed: ['quiet'] });
    await pass(STOCK_PRICES_MS - 1_000);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(result.current.stockPrices).toEqual({});
  });

  it('not while the wallet is locked; at once after it', async () => {
    const ask = answers();
    const { rerender } = open({ needed: ['apple'], active: false });
    await pass(STOCK_PRICES_MS);
    expect(ask).not.toHaveBeenCalled();
    rerender({ needed: ['apple'], active: true });
    await pass(1_000);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('wait while CoinGecko is asked to wait after another request failed', async () => {
    const ask = answers();
    coinGeckoFailed();
    open({ needed: ['apple'] });
    await pass(COINGECKO_FAILURE_PAUSE_MS - 1_000);
    expect(ask).not.toHaveBeenCalled();
    await pass(17_000);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('after a failure are asked for later and later, and what there was stays', async () => {
    const ask = answers();
    const { result } = open({ needed: ['apple'] });
    await pass(1_000);
    const at: number[] = [];
    ask.mockImplementation(async () => { at.push(Date.now()); return fails<StockPrices>(); });
    await pass(STOCK_PRICES_MS + 40 * 60_000);
    const gaps = at.slice(1).map((t, i) => Math.round((t - at[i]) / 60_000));
    expect(gaps.slice(0, 4)).toEqual([...STOCK_PRICES_RETRY_MS, STOCK_PRICES_RETRY_MS[2]].map((ms) => ms / 60_000));
    expect(result.current.stockPrices).toEqual({ apple: price(5) });
  });

  it('are there at once on the next visit, only of those held; kept with the wallet, not with the device', async () => {
    answers();
    const [storage, wallet] = [new InMemoryStorage(), new InMemoryStorage()];
    const { rerender, unmount } = open({ needed: ['apple', 'tesla'] }, storage, wallet);
    await pass(1_000);
    rerender({ needed: ['tesla'] });
    await pass(STOCK_PRICES_MS + 17_000);
    unmount();
    expect(storage.getItem('coinGeckoStockPrices')).toBeNull();
    expect(open({ needed: ['tesla'], active: false }, storage, wallet).result.current.stockPrices).toEqual({ tesla: price(5) });
  });

  it('aren\'t saved over those of the wallet before they are read', async () => {
    answers();
    const wallet = new InMemoryStorage();
    const { result } = open({ needed: ['apple'], read: false }, new InMemoryStorage(), wallet);
    await pass(1_000);
    expect(result.current.stockPrices).toEqual({ apple: price(5) });
    expect(wallet.getItem('coinGeckoStockPrices') ?? '{}').toBe('{}');
  });

  it('nothing goes on once the wallet is gone', async () => {
    const ask = answers();
    const { unmount } = open({ needed: ['apple'] });
    unmount();
    await pass(2 * STOCK_PRICES_MS);
    expect(ask).not.toHaveBeenCalled();
  });
});

describe('the list', () => {
  const list = Array.from({ length: 1900 }, (_, i): Stock => ({ id: `p${i}`, ticker: `P${i}`, name: `Paper ${i}`, type: 'stock' }));
  const load = async (hook: { current: ReturnType<typeof useStocksLoader> }) => {
    let there: boolean | undefined;
    void act(() => { void hook.current.loadStocks().then((r) => { there = r; }); });
    await pass(2_000);
    return there;
  };

  it('is asked for once it is needed, once however often, and kept a week', async () => {
    const ask = vi.spyOn(apiClient, 'fetchStocks').mockResolvedValue(ApiResponse.success(200, list));
    const storage = new InMemoryStorage();
    const { result, unmount } = open({ needed: [] }, storage);
    void act(() => { void result.current.loadStocks(); });
    expect(await load(result)).toBe(true);
    expect(result.current.stocks).toHaveLength(1900);
    expect(ask).toHaveBeenCalledTimes(1);
    unmount();
    const next = open({ needed: [] }, storage).result;
    expect(next.current.stocks).toHaveLength(1900);
    expect(await load(next)).toBe(true);
    expect(ask).toHaveBeenCalledTimes(1);
    vi.setSystemTime(NOW + STOCKS_TTL_MS + 60_000);
    await load(next);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('that failed, or came back nearly empty, isn\'t the list: there is none yet, or the one saved serves', async () => {
    const ask = vi.spyOn(apiClient, 'fetchStocks').mockResolvedValueOnce(ApiResponse.success(200, list.slice(0, 20)))
      .mockResolvedValueOnce(ApiResponse.success(200, list)).mockResolvedValueOnce(fails<Stock[]>());
    const { result } = open({ needed: [] });
    expect(await load(result)).toBe(false);
    expect(result.current.stocks).toBeNull();
    expect(await load(result)).toBe(true);
    vi.setSystemTime(NOW + STOCKS_TTL_MS + 60_000);
    expect(await load(result)).toBe(true);
    expect(result.current.stocks).toHaveLength(1900);
    expect(ask).toHaveBeenCalledTimes(3);
  });
});
