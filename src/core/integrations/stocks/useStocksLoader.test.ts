// The prices of the stocks held: asked for only while there are any and the wallet is open, CoinGecko in turn with the other
// requests to it, Binance beside it; and the list to search.
import { act, renderHook } from '@testing-library/react';
import apiClient from '../coingecko/apiClient';
import { coinGeckoFailed, coinGeckoPausedFor, COINGECKO_FAILURE_PAUSE_MS } from '../coingecko/gate';
import binanceStocks from './binanceStocks';
import gateStocks from './gateStocks';
import { STOCK_PRICES_MS } from './useHeldPrices';
import useStocksLoader, { BINANCE_PRICES_MS, BINANCE_RETRY_MS, COINGECKO_RETRY_MS } from './useStocksLoader';
import { LISTS_TTL_MS } from './useContracts';
import type { Stock, StockPrices } from './stocks';
import { RETRY_DELAYS_MS } from '../../refresh/refreshState';
import ApiResponse from '../../domain/ApiResponse';
import StorageFactory from '../../domain/StorageFactory';
import StorageRepositoryFactory from '../../../web/storage/StorageRepositoryFactory';
import InMemoryStorage from '../../../web/storage/InMemoryStorage';

const NOW = Date.parse('2026-12-26T12:00:00Z');
const spied = () => vi.spyOn(binanceStocks, 'fetchContracts');
let contracts: ReturnType<typeof spied>;
const spiedGate = () => vi.spyOn(gateStocks, 'fetchContracts');
let gateContracts: ReturnType<typeof spiedGate>;
beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  // (Binance and Gate turn the device away, unless a test says otherwise)
  contracts = spied().mockImplementation(async () => fails<string[]>());
  gateContracts = spiedGate().mockImplementation(async () => fails<string[]>());
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

const device = (storage = new InMemoryStorage()): StorageFactory => {
  const [repo, nullable] = StorageRepositoryFactory(storage);
  return { createStorage: repo, createStorageNullable: nullable };
};
const price = (usd: number) => ({ usd, busy: true, at: NOW });
/** CoinGecko's answers: a price for each id asked for but `without` */
const answers = (without: string[] = []) => vi.spyOn(apiClient, 'fetchStockPrices').mockImplementation(async (ids) =>
  ApiResponse.success(200, Object.fromEntries(ids.filter((id) => !without.includes(id)).map((id) => [id, price(id.length)])) as StockPrices));
const fails = <T>() => ApiResponse.fail(429, 'too many') as ApiResponse<T>;
type Given = { needed: string[], active?: boolean, read?: boolean };
const open = (given: Given, storage = new InMemoryStorage(), wallet = storage) => {
  const [a, b] = [device(storage), device(wallet)];
  return renderHook(({ needed, active = true, read = true }: Given) => useStocksLoader(a, needed.map((id) => ({ id, ticker: id.toUpperCase(), type: id === 'oil' ? 'commodity' as const : 'stock' as const })), active, b, read), { initialProps: given });
};

describe('the prices', () => {
  it('none held: nothing is asked for', async () => {
    const ask = answers(), list = vi.spyOn(apiClient, 'fetchStocks');
    open({ needed: [] });
    await pass(3 * STOCK_PRICES_MS);
    expect([ask.mock.calls.length, list.mock.calls.length, contracts.mock.calls.length]).toEqual([0, 0, 0]);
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
    await pass(STOCK_PRICES_MS + 15_000);
    expect(coinGeckoPausedFor()).toBeGreaterThan(0); // (the coins' prices wait too: CoinGecko counts all together)
    await pass(40 * 60_000);
    const gaps = at.slice(1).map((t, i) => Math.round((t - at[i]) / 60_000));
    expect(gaps.slice(0, 4)).toEqual([...COINGECKO_RETRY_MS, COINGECKO_RETRY_MS[2]].map((ms) => ms / 60_000));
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

describe('what is known of a price', () => {
  const apple = { id: 'apple', ticker: 'APPLE', type: 'stock' as const };
  const known = (l: ReturnType<typeof useStocksLoader>) => [l.stockAsked(apple, 'tried'), l.stockAsked(apple, 'answered'), l.stockCame(apple) > 0];

  it('neither asked yet; then answered, with the time it came', async () => {
    answers();
    const { result } = open({ needed: ['apple'] });
    expect(known(result.current)).toEqual([false, false, false]);
    await pass(1_000);
    // (Binance turned the device away: not waited for)
    expect(known(result.current)).toEqual([true, true, true]);
    expect(result.current.stockCame(apple)).toBeGreaterThanOrEqual(NOW);
  });

  it('a failure is an attempt, not an answer; one saved earlier didn\'t come on this visit', async () => {
    answers();
    const storage = new InMemoryStorage();
    const first = open({ needed: ['apple'] }, storage);
    await pass(1_000);
    first.unmount();
    vi.spyOn(apiClient, 'fetchStockPrices').mockImplementation(async () => fails<StockPrices>());
    const { result } = open({ needed: ['apple'] }, storage);
    await pass(1_500);
    expect(result.current.stockPrices.apple.usd).toBe(5);
    expect(known(result.current)).toEqual([true, false, false]);
  });

  it('one added while a source pauses after a failure is asked about once, at once: not "on its way" till the pause ends', async () => {
    const quiet = { id: 'quiet', ticker: 'QUIET', type: 'stock' as const };
    answers(['quiet']);
    const { result, rerender } = open({ needed: ['apple'] });
    await pass(20 * 60_000); // (Binance has failed three times: an hour's pause)
    const before = contracts.mock.calls.length;
    rerender({ needed: ['apple', 'quiet'] });
    expect(result.current.stockAsked(quiet, 'tried')).toBe(false);
    await pass(1_000);
    await pass(1_000);
    expect([result.current.stockAsked(quiet, 'tried'), result.current.stockAsked(quiet, 'answered')]).toEqual([true, true]);
    expect(result.current.stockPrices.quiet).toBeUndefined();
    // (once: the pause goes on as it was, neither ended nor longer)
    await pass(30 * 60_000);
    expect(contracts.mock.calls.length).toBe(before + 1);
    await pass(30 * 60_000);
    expect(contracts.mock.calls.length).toBe(before + 2);
  });

  it('one added while CoinGecko pauses gets its price as soon as CoinGecko may be asked, and the others go on with it', async () => {
    const ask = vi.spyOn(apiClient, 'fetchStockPrices').mockImplementation(async () => fails<StockPrices>());
    const { result, rerender } = open({ needed: ['apple'] });
    await pass(8 * 60_000); // (failed at 0, 1 and 6 minutes: a pause until 16)
    expect(ask).toHaveBeenCalledTimes(3);
    const now = answers();
    rerender({ needed: ['apple', 'tesla'] });
    await pass(1_000);
    await pass(1_000);
    expect(result.current.stockPrices).toEqual({ apple: price(5), tesla: price(5) });
    now.mockClear();
    await pass(STOCK_PRICES_MS + 16_000);
    expect(now).toHaveBeenCalledTimes(1);
  });

  it('Refresh asks at once, also after a failure, but not for what has just come', async () => {
    const ask = answers();
    const { result } = open({ needed: ['apple'] });
    await pass(1_000);
    await act(async () => { await result.current.refreshStockPrices(); });
    expect(ask).toHaveBeenCalledTimes(1);
    await pass(20_000);
    await act(async () => { await result.current.refreshStockPrices(); });
    expect(ask).toHaveBeenCalledTimes(2);
    expect(contracts.mock.calls.length).toBeGreaterThan(1);
  });
});

describe('Binance beside CoinGecko', () => {
  const papers = ['stock:APPLE', 'commodity:OIL', ...Array.from({ length: 60 }, (_, i) => `stock:X${i}`)];
  const binance = (usd: number, at = NOW) => {
    contracts.mockImplementation(async () => ApiResponse.success(200, papers));
    return vi.spyOn(binanceStocks, 'fetchPrices').mockImplementation(async (names) =>
      ApiResponse.success(200, Object.fromEntries(names.map((name) => [name, { usd, busy: true, at }]))));
  };

  it('its price is the one gone by; a paper it has no contract on is CoinGecko\'s alone', async () => {
    answers();
    const ask = binance(5.1);
    const { result } = open({ needed: ['apple', 'quiet'] });
    await pass(1_000);
    expect(result.current.stockPrices).toEqual({ apple: { usd: 5.1, busy: true, at: NOW }, quiet: price(5) });
    expect(ask.mock.calls).toEqual([[['stock:APPLE']]]);
  });

  it('a stock and a commodity of one ticker each have their own', async () => {
    answers();
    contracts.mockImplementation(async () => ApiResponse.success(200, papers));
    vi.spyOn(binanceStocks, 'fetchPrices').mockImplementation(async (names) =>
      ApiResponse.success(200, Object.fromEntries(names.map((name) => [name, { usd: 3.1, busy: true, at: NOW }]))));
    const { result } = renderHook(() => useStocksLoader(kept, twoOils));
    await pass(1_000);
    expect(Object.fromEntries(Object.entries(result.current.stockPrices).map(([id, p]) => [id, p.usd]))).toEqual({ oil: 3.1, 'oil-inc': 7 });
  });
  const kept = device(), twoOils = [{ id: 'oil', ticker: 'OIL', type: 'commodity' as const }, { id: 'oil-inc', ticker: 'OIL', type: 'stock' as const }];

  it('is asked for no prices while none held has a contract; what it has contracts on is asked for once a week', async () => {
    answers();
    const ask = binance(5);
    const storage = new InMemoryStorage();
    const { rerender, unmount } = open({ needed: ['quiet'] }, storage);
    await pass(1_000); // (what came is shown once its act ends)
    await pass(3 * STOCK_PRICES_MS);
    expect([ask.mock.calls.length, contracts.mock.calls.length]).toEqual([0, 1]);
    rerender({ needed: ['quiet', 'apple'] });
    await pass(1_000);
    expect(ask).toHaveBeenCalledTimes(1);
    unmount();
    vi.setSystemTime(NOW + LISTS_TTL_MS + 3_600_000);
    open({ needed: ['apple'] }, storage);
    await pass(1_000);
    expect(contracts).toHaveBeenCalledTimes(2);
  });

  it('where it doesn\'t answer, CoinGecko\'s prices come all the same, and it is asked later and later', async () => {
    const at: number[] = [];
    contracts.mockImplementation(async () => { at.push(Date.now()); return fails<string[]>(); });
    const ask = answers();
    const { result } = open({ needed: ['apple'] });
    await pass(1_000);
    expect(result.current.stockPrices).toEqual({ apple: price(5) });
    await pass(3 * 3_600_000);
    expect(at.slice(1).map((t, i) => Math.round((t - at[i]) / 60_000)).slice(0, 3)).toEqual(BINANCE_RETRY_MS.map((ms) => ms / 60_000));
    expect(ask.mock.calls.length).toBeGreaterThan(30);
  });

  it('is asked at once, the market-data screen waits for it; CoinGecko a little later, the coins\' prices first', async () => {
    const ask = answers();
    open({ needed: ['apple'] });
    await pass(10);
    expect([contracts.mock.calls.length, ask.mock.calls.length]).toEqual([1, 0]);
    await pass(1_000);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('a first price is to come until all were asked, or only CoinGecko is left and may not be; never after an earlier visit', async () => {
    const quiet = { id: 'quiet', ticker: 'QUIET', type: 'stock' as const }, apple = { id: 'apple', ticker: 'APPLE', type: 'stock' as const };
    const storage = new InMemoryStorage();
    answers(['quiet']);
    binance(7);
    const first = open({ needed: ['quiet'] }, storage);
    expect(first.result.current.firstPriceComing(quiet)).toBe(true);
    await pass(100); // Binance has no contract on it; CoinGecko wasn't asked yet
    expect(first.result.current.firstPriceComing(quiet)).toBe(true);
    for (let i = 0; i < 3; i++) await pass(1_000); // (then Gate, once the two had no price)
    expect(first.result.current.firstPriceComing(quiet)).toBe(false);
    first.unmount();

    // the next visit knows of no price, and that there was none
    const next = open({ needed: ['quiet'] }, storage);
    expect(next.result.current.stockPrices).toEqual({});
    expect(next.result.current.firstPriceComing(quiet)).toBe(false);
    next.unmount();

    // CoinGecko has to be left alone: only Binance is waited for
    coinGeckoFailed();
    let reply: (() => void) | undefined;
    contracts.mockImplementation(() => new Promise((r) => { reply = () => r(fails<string[]>()); }));
    const held = open({ needed: ['apple'] });
    await pass(1_000);
    expect(held.result.current.firstPriceComing(apple)).toBe(true);
    reply?.();
    await pass(10);
    expect(held.result.current.firstPriceComing(apple)).toBe(false);
  });

  it('CoinGecko asked to wait doesn\'t hold it back; its price is there on the next visit, kept with the wallet', async () => {
    answers();
    binance(7);
    coinGeckoFailed();
    const [storage, wallet] = [new InMemoryStorage(), new InMemoryStorage()];
    const { result, unmount } = open({ needed: ['apple'] }, storage, wallet);
    await pass(1_000);
    expect(result.current.stockPrices.apple.usd).toBe(7);
    unmount();
    expect(storage.getItem('binanceStockPrices')).toBeNull();
    expect(open({ needed: ['apple'], active: false }, storage, wallet).result.current.stockPrices.apple.usd).toBe(7);
  });

  it('is asked every 15 seconds, as for coins, and what came is shown at once; CoinGecko every 5 minutes as before', async () => {
    const slow = answers();
    const at: number[] = [];
    contracts.mockImplementation(async () => ApiResponse.success(200, papers));
    // (an answer takes a while: the next request is still 15 seconds after this one, not 30)
    vi.spyOn(binanceStocks, 'fetchPrices').mockImplementation(async (names) => {
      at.push(Date.now());
      await new Promise((r) => { setTimeout(r, 700); });
      return ApiResponse.success(200, Object.fromEntries(names.map((name) => [name, { usd: 5 + at.length / 100, busy: true, at: Date.now() }])));
    });
    const { result } = open({ needed: ['apple'] });
    await pass(2_000);
    expect(result.current.stockPrices.apple.usd).toBe(5.01);
    await pass(14_000);
    expect(result.current.stockPrices.apple.usd).toBe(5.02);
    await pass(STOCK_PRICES_MS - 18_000);
    expect(at).toHaveLength(20);
    expect(at.slice(2).map((t, i) => t - at[i + 1])).toEqual(Array(18).fill(BINANCE_PRICES_MS));
    expect(slow).toHaveBeenCalledTimes(1);
    await pass(17_000);
    expect(slow).toHaveBeenCalledTimes(2);
  });

  it('one request at a time, however slow it answers; none while the wallet is locked', async () => {
    answers();
    contracts.mockImplementation(async () => ApiResponse.success(200, papers));
    let [running, most] = [0, 0];
    const ask = vi.spyOn(binanceStocks, 'fetchPrices').mockImplementation(async (names) => {
      most = Math.max(most, ++running);
      await new Promise((r) => { setTimeout(r, 40_000); });
      running -= 1;
      return ApiResponse.success(200, Object.fromEntries(names.map((name) => [name, price(5)])));
    });
    const { rerender } = open({ needed: ['apple'] });
    await pass(3 * 60_000);
    expect(most).toBe(1);
    expect(ask.mock.calls.length).toBeGreaterThan(2);
    rerender({ needed: ['apple'], active: false });
    const before = ask.mock.calls.length;
    await pass(5 * 60_000);
    expect(ask.mock.calls.length).toBe(before);
  });

  it('is saved once in a few minutes, not every time; at once when another is held', async () => {
    answers();
    let usd = 5;
    contracts.mockImplementation(async () => ApiResponse.success(200, papers));
    vi.spyOn(binanceStocks, 'fetchPrices').mockImplementation(async (names) => {
      usd += 0.001;
      return ApiResponse.success(200, Object.fromEntries(names.map((name) => [name, { usd, busy: true, at: Date.now() }])));
    });
    const [storage, wallet] = [new InMemoryStorage(), new InMemoryStorage()];
    const writes = vi.spyOn(wallet, 'setItem');
    const saves = () => writes.mock.calls.filter(([key]) => key === 'binanceStockPrices').length;
    const { result, rerender, unmount } = open({ needed: ['apple'] }, storage, wallet);
    await pass(1_000);
    const first = saves();
    expect(first).toBeGreaterThan(0);
    await pass(3 * 60_000);
    expect(saves()).toBe(first);
    rerender({ needed: ['apple', 'x1'] });
    await pass(1_000);
    await pass(1_000);
    const second = saves();
    expect(second).toBeGreaterThan(first);
    expect(Object.keys(JSON.parse(wallet.getItem('binanceStockPrices') ?? '{}'))).toEqual(['stock:APPLE', 'stock:X1']);
    await pass(3 * 60_000);
    expect(saves()).toBe(second);
    await pass(75_000);
    expect(saves()).toBeGreaterThan(second);
    // (the price shown goes on past the one saved)
    await pass(60_000);
    const shown = result.current.stockPrices.apple.usd;
    unmount();
    expect(JSON.parse(wallet.getItem('binanceStockPrices') ?? '{}')['stock:APPLE'].usd).toBeLessThan(shown);
  });

  it('an old list of contracts that can\'t be had anew serves on, and is asked for once in 5 minutes, not with every price', async () => {
    answers();
    const ask = binance(5);
    const storage = new InMemoryStorage();
    const first = open({ needed: ['apple'] }, storage);
    await pass(1_000);
    first.unmount();
    vi.setSystemTime(NOW + LISTS_TTL_MS + 3_600_000);
    contracts.mockClear();
    ask.mockClear();
    contracts.mockImplementation(async () => fails<string[]>());
    open({ needed: ['apple'] }, storage);
    await pass(4 * 60_000);
    expect(ask.mock.calls.length).toBeGreaterThan(14);
    expect(contracts).toHaveBeenCalledTimes(1);
    await pass(2 * 60_000);
    expect(contracts).toHaveBeenCalledTimes(2);
  });

  it('nothing is drawn anew while Binance has no contract on what is held', async () => {
    answers();
    binance(5);
    let renders = 0;
    renderHook(() => { renders += 1; return useStocksLoader(kept, quiet); });
    await pass(1_000);
    await pass(1_000);
    const before = renders;
    // (under the 4 minutes after which what came is saved anew)
    for (let i = 0; i < 15; i++) await pass(BINANCE_PRICES_MS);
    // (React may draw once more to find that nothing changed)
    expect(renders).toBeLessThanOrEqual(before + 1);
  });
  const quiet = [{ id: 'quiet', ticker: 'QUIET', type: 'stock' as const }];

  it('CoinGecko\'s are saved with every answer, a little sooner or later than 5 minutes', async () => {
    let usd = 5;
    vi.spyOn(apiClient, 'fetchStockPrices').mockImplementation(async (ids) => {
      const wait = usd % 2 ? 900 : 100;
      usd += 1;
      const came = price(usd);
      await new Promise((r) => { setTimeout(r, wait); });
      return ApiResponse.success(200, Object.fromEntries(ids.map((id) => [id, came])));
    });
    const wallet = new InMemoryStorage();
    const { result } = open({ needed: ['apple'] }, new InMemoryStorage(), wallet);
    await pass(2_000);
    for (let i = 0; i < 4; i++) {
      await pass(STOCK_PRICES_MS);
      expect(JSON.parse(wallet.getItem('coinGeckoStockPrices') ?? '{}').apple.usd).toBe(result.current.stockPrices.apple.usd);
    }
    expect(usd).toBeGreaterThan(8);
  });

  it('one that has answered isn\'t turning the device away: after a lost connection it is asked again as soon as for coins', async () => {
    answers();
    const ask = binance(5);
    open({ needed: ['apple'] });
    await pass(1_000);
    const at: number[] = [];
    ask.mockImplementation(async () => { at.push(Date.now()); await new Promise((r) => { setTimeout(r, 300); }); return fails<StockPrices>(); });
    await pass(3_600_000);
    const gaps = at.slice(1).map((t, i) => t - at[i]);
    expect(gaps.slice(0, 4)).toEqual([...RETRY_DELAYS_MS, 60_000]);
    expect(new Set(gaps.slice(2))).toEqual(new Set([60_000]));
  });

  it('90 seconds without a connection: the price moves again within a minute of its return, then every 15 seconds', async () => {
    answers();
    const ask = binance(5);
    const { result } = open({ needed: ['apple'] });
    await pass(1_000);
    ask.mockImplementation(async () => fails<StockPrices>());
    await pass(90_000);
    // (within 10% of CoinGecko's, or it would be another paper's)
    const back = binance(5.2);
    back.mockClear();
    await pass(60_000);
    expect(result.current.stockPrices.apple.usd).toBe(5.2);
    const before = back.mock.calls.length;
    await pass(60_000);
    expect(back.mock.calls.length).toBe(before + 4);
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
    vi.setSystemTime(NOW + LISTS_TTL_MS + 60_000);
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
    vi.setSystemTime(NOW + LISTS_TTL_MS + 60_000);
    expect(await load(result)).toBe(true);
    expect(result.current.stocks).toHaveLength(1900);
    expect(ask).toHaveBeenCalledTimes(3);
  });
});

describe('Gate, where neither of the others can be counted on', () => {
  const papers = (...more: string[]) => [...more, ...Array.from({ length: 60 }, (_, i) => `stock:X${i}`)];
  const gate = (usd: number) => {
    gateContracts.mockImplementation(async () => ApiResponse.success(200, papers('stock:APPLE', 'stock:QUIET')));
    return vi.spyOn(gateStocks, 'fetchPrices').mockImplementation(async (names) =>
      ApiResponse.success(200, Object.fromEntries(names.map((name) => [name, { usd, busy: true, at: Date.now() }]))));
  };
  /** CoinGecko's price of "quiet" is of few trades */
  const thin = (usd = 5) => vi.spyOn(apiClient, 'fetchStockPrices').mockImplementation(async (ids) =>
    ApiResponse.success(200, Object.fromEntries(ids.map((id) => [id, { usd: id === 'quiet' ? usd : 5, busy: id !== 'quiet', at: Date.now() }]))));
  const quiet = { id: 'quiet', ticker: 'QUIET', type: 'stock' as const };
  const settle = async () => { for (let i = 0; i < 4; i++) await pass(1_000); };

  it('is asked for nothing while the others\' prices can be counted on', async () => {
    answers();
    const ask = gate(5.2);
    const { result } = open({ needed: ['apple'] });
    await settle();
    expect([gateContracts.mock.calls.length, ask.mock.calls.length]).toEqual([0, 0]);
    expect(result.current.stockPrices.apple.usd).toBe(5);
  });

  it('is asked about the one they aren\'t sure of alone, and its price is gone by', async () => {
    thin();
    const ask = gate(5.2);
    const { result } = open({ needed: ['apple', 'quiet'] });
    await settle();
    expect(ask.mock.calls).toEqual([[['stock:QUIET']]]);
    expect([result.current.stockPrices.apple.usd, result.current.stockPrices.quiet.usd]).toEqual([5, 5.2]);
    expect(result.current.stockCame(quiet)).toBeGreaterThan(NOW);
  });

  it('a price far from CoinGecko\'s is of another paper', async () => {
    thin();
    gate(50);
    const { result } = open({ needed: ['quiet'] });
    await settle();
    expect(result.current.stockPrices.quiet.usd).toBe(5);
  });

  it('is asked every 5 minutes, half a megabyte each time; what it has contracts on once a week', async () => {
    thin();
    const ask = gate(5.2);
    open({ needed: ['quiet'] });
    await settle();
    await pass(STOCK_PRICES_MS - 15_000);
    expect(ask).toHaveBeenCalledTimes(1);
    await pass(30_000);
    expect(ask).toHaveBeenCalledTimes(2);
    await pass(5 * STOCK_PRICES_MS);
    expect(gateContracts).toHaveBeenCalledTimes(1);
  });

  it('there is still a price to come until it was asked too; none after it said it has none', async () => {
    answers(['quiet', 'else']);
    gate(5.2);
    let answer: (() => void) | undefined;
    vi.spyOn(gateStocks, 'fetchPrices').mockImplementation((names) => new Promise((r) => {
      answer = () => r(ApiResponse.success(200, { [names[0]]: price(5.2) }));
    }));
    const { result, rerender } = open({ needed: ['quiet'] });
    await settle();
    const known = (s = quiet) => [result.current.stockAsked(s, 'tried'), result.current.stockAsked(s, 'answered')];
    expect([known(), result.current.stockPrices.quiet]).toEqual([[false, false], undefined]);
    answer?.();
    await settle();
    expect([known(), result.current.stockPrices.quiet.usd]).toEqual([[true, true], 5.2]);
    // (it has no contract on this one)
    rerender({ needed: ['quiet', 'else'] });
    await settle();
    expect(known({ id: 'else', ticker: 'ELSE', type: 'stock' })).toEqual([false, false]);
    answer?.();
    await settle();
    expect(known({ id: 'else', ticker: 'ELSE', type: 'stock' })).toEqual([true, true]);
  });

  it('where it doesn\'t answer, there is what CoinGecko says, and it is asked later and later', async () => {
    thin();
    const at: number[] = [];
    gateContracts.mockImplementation(async () => { at.push(Date.now()); return fails<string[]>(); });
    const { result } = open({ needed: ['quiet'] });
    await settle();
    expect([result.current.stockPrices.quiet.usd, result.current.stockAsked(quiet, 'tried')]).toEqual([5, true]);
    await pass(40 * 60_000);
    expect(at.slice(1).map((t, i) => Math.round((t - at[i]) / 60_000)).slice(0, 3)).toEqual(COINGECKO_RETRY_MS.map((ms) => ms / 60_000));
  });

  it('its price is there at once on the next visit, kept with the wallet; not asked while the wallet is locked', async () => {
    thin();
    const ask = gate(5.2);
    const [storage, wallet] = [new InMemoryStorage(), new InMemoryStorage()];
    const { result, unmount } = open({ needed: ['quiet'] }, storage, wallet);
    await settle();
    await act(async () => { await result.current.refreshStockPrices(); });
    unmount();
    expect(storage.getItem('gateStockPrices')).toBeNull();
    ask.mockClear();
    const next = open({ needed: ['quiet'], active: false }, storage, wallet);
    expect(next.result.current.stockPrices.quiet.usd).toBe(5.2);
    await pass(2 * STOCK_PRICES_MS);
    expect(ask).not.toHaveBeenCalled();
  });

  it('a price of its alone counts as come on this visit; without a contract on what is held its prices aren\'t asked for', async () => {
    answers(['quiet', 'else']);
    const ask = gate(5.2);
    const { result } = open({ needed: ['quiet'] });
    await settle();
    expect(result.current.stockCame(quiet)).toBeGreaterThan(NOW);
    ask.mockClear();
    open({ needed: ['else'] });
    await settle();
    expect([gateContracts.mock.calls.length, ask.mock.calls.length]).toEqual([2, 0]);
  });

  it('on the next visit its price stays until it answers, not that of a few trades meanwhile; if it doesn\'t answer, that one is gone by', async () => {
    thin();
    const ask = gate(5.2);
    const [storage, wallet] = [new InMemoryStorage(), new InMemoryStorage()];
    const first = open({ needed: ['quiet'] }, storage, wallet);
    await settle();
    first.unmount();
    // (too long ago to be counted on)
    vi.setSystemTime(Date.now() + 3 * 3_600_000);
    let binanceAnswers: () => void = () => undefined, gateAnswers: () => void = () => undefined;
    contracts.mockImplementation(() => new Promise((r) => { binanceAnswers = () => r(fails<string[]>()); }));
    ask.mockImplementation(() => new Promise((r) => { gateAnswers = () => r(fails<StockPrices>()); }));
    const { result } = open({ needed: ['quiet'] }, storage, wallet);
    const usd = () => result.current.stockPrices.quiet.usd;
    expect(usd()).toBe(5.2);
    await settle();
    expect(result.current.stockCame(quiet)).toBeGreaterThan(0);
    expect(usd()).toBe(5.2);
    binanceAnswers();
    await settle();
    expect(usd()).toBe(5.2);
    gateAnswers();
    await settle();
    expect(usd()).toBe(5);
  });

  it('its price of an earlier visit doesn\'t stay over one that can be counted on, nor over that of another paper', async () => {
    const [storage, wallet] = [new InMemoryStorage(), new InMemoryStorage()];
    wallet.setItem('gateStockPrices', JSON.stringify({ 'stock:APPLE': { usd: 5.2, busy: true, at: 1 }, 'stock:QUIET': { usd: 50, busy: true, at: 1 } }));
    thin();
    contracts.mockImplementation(() => new Promise(() => undefined));
    const { result } = open({ needed: ['apple', 'quiet'] }, storage, wallet);
    await settle();
    expect([result.current.stockPrices.apple.usd, result.current.stockPrices.quiet.usd]).toEqual([5, 5]);
  });

  describe('the same tab, locked for a while', () => {
    const HOURS = 3 * 3_600_000;
    const lock = { needed: ['quiet'], active: false }, unlock = { needed: ['quiet'] };
    /** Gate answers when told to */
    const slowGate = (ask: ReturnType<typeof gate>) => {
      const answer = { now: () => undefined as void };
      ask.mockImplementation((names) => new Promise((r) => {
        answer.now = () => r(ApiResponse.success(200, { [names[0]]: { usd: 5.3, busy: true, at: Date.now() } }));
      }));
      return answer;
    };

    it.each([['the balances stay', ['quiet']], ['the balances are hidden meanwhile', []]])('hours later Gate\'s price stays until it answers again (%s)', async (_, needed) => {
      thin();
      const ask = gate(5.2);
      const { result, rerender } = open(unlock);
      await settle();
      expect(result.current.stockPrices.quiet.usd).toBe(5.2);
      rerender({ needed, active: false });
      await pass(HOURS);
      const answer = slowGate(ask);
      rerender(unlock);
      const shown = () => [result.current.stockPrices.quiet.usd, result.current.gateToCome(quiet)];
      expect(shown()).toEqual([5.2, true]);
      await settle();
      expect(shown()).toEqual([5.2, true]);
      answer.now();
      await settle();
      expect(shown()).toEqual([5.3, false]);
    });

    it('also when an answer came just after it was locked', async () => {
      const coinGecko = thin();
      const ask = gate(5.2);
      const { result, rerender } = open(unlock);
      await settle();
      await pass(STOCK_PRICES_MS);
      let late: () => void = () => undefined;
      coinGecko.mockImplementationOnce(() => new Promise((r) => { late = () => r(ApiResponse.success(200, { quiet: { usd: 5, busy: false, at: Date.now() } })); }));
      await pass(STOCK_PRICES_MS);
      rerender(lock);
      late();
      await pass(HOURS);
      slowGate(ask);
      rerender(unlock);
      await settle();
      expect([result.current.stockPrices.quiet.usd, result.current.gateToCome(quiet)]).toEqual([5.2, true]);
    });

    it('a minute later what was asked still counts: nothing is asked again, nothing is waited for', async () => {
      const coinGecko = thin();
      const ask = gate(5.2);
      const { result, rerender } = open(unlock);
      await settle();
      // (Binance, which has none of it, was asked before)
      contracts.mockResolvedValue(ApiResponse.success(200, papers('APPLE')));
      await pass(70_000);
      rerender(lock);
      await pass(10_000);
      rerender(unlock);
      await settle();
      expect([coinGecko.mock.calls.length, ask.mock.calls.length]).toEqual([1, 1]);
      expect([result.current.stockAsked(quiet, 'answered'), result.current.gateToCome(quiet)]).toEqual([true, false]);
    });

    it('one that turned the device away and is left alone for an hour is asked once all the same: Gate waits for that', async () => {
      thin();
      const ask = gate(5.2);
      const { result, rerender } = open(unlock);
      await pass(20 * 60_000);
      const before = [contracts.mock.calls.length, ask.mock.calls.length];
      rerender(lock);
      await pass(10 * 60_000);
      rerender(unlock);
      await settle();
      expect([contracts.mock.calls.length, ask.mock.calls.length]).toEqual([before[0] + 1, before[1] + 1]);
      expect(result.current.gateToCome(quiet)).toBe(false);
    });

    it('one that can be counted on asks Gate nothing after it either', async () => {
      thin();
      gate(5.2);
      const { result, rerender } = open({ needed: ['apple'] });
      await settle();
      rerender({ needed: ['apple'], active: false });
      await pass(HOURS);
      rerender({ needed: ['apple'] });
      await settle();
      expect(gateContracts).not.toHaveBeenCalled();
      expect([result.current.stockPrices.apple.at > NOW + HOURS, result.current.stockAsked({ ...quiet, id: 'apple', ticker: 'APPLE' }, 'answered')]).toEqual([true, true]);
    });
  });

  it('Refresh asks it too', async () => {
    thin();
    const ask = gate(5.2);
    const { result } = open({ needed: ['quiet'] });
    await settle();
    await pass(20_000);
    await act(async () => { await result.current.refreshStockPrices(); });
    expect(ask).toHaveBeenCalledTimes(2);
  });
});
