import { act, renderHook, waitFor } from '@testing-library/react';
import useCoinGeckoLoader from './useCoinGeckoLoader';
import useCoinGeckoRatesLoader from './useCoinGeckoRatesLoader';
import useRefreshTracker from '../../refresh/useRefreshTracker';
import inMemoryStorageFactory from '../../../web/storage/InMemoryStorageFactory';
import ApiResponse from '../../domain/ApiResponse';
import StorageFactory from '../../domain/StorageFactory';
import StorageRepositoryFactory from '../../../web/storage/StorageRepositoryFactory';
import InMemoryStorage from '../../../web/storage/InMemoryStorage';
import { activeUnder } from '../../refresh/refreshState';
import { coinGeckoFailed, coinGeckoPausedFor } from './gate';
import { makeDirectory } from './directory';
import { expectLogs } from '../../../testLogs';

expectLogs(/^Error fetching (currencies|prices|exchange rates) from coingecko/);

const { api } = vi.hoisted(() => ({ api: { fetchCurrencies: vi.fn(), fetchPrices: vi.fn(), fetchFiatRates: vi.fn(), fetchMarketCaps: vi.fn() } }));
vi.mock('./apiClient', () => ({ default: api }));

// a directory of believable size (a reply with hardly any coins is taken for a broken one)
const filler = Object.fromEntries(Array.from({ length: 1_000 }, (_, i) => [`F${i}`, { id: `filler-${i}`, symbol: `f${i}`, name: `Filler ${i}` }]));
const directory = {
  BTC: { id: 'bitcoin', symbol: 'btc', name: 'Bitcoin' },
  XDAI: { id: 'xdai', symbol: 'xdai', name: 'XDAI' },
  USDT: { id: 'tether', symbol: 'usdt', name: 'Tether', platforms: { ethereum: '0x' } },
  ODD: { id: 'odd-coin', symbol: 'odd', name: 'Odd' },
  ...filler,
};

beforeEach(() => {
  api.fetchCurrencies.mockReset(); api.fetchPrices.mockReset(); api.fetchFiatRates.mockReset();
  // (the market caps, unless a test answers them: on their way all along)
  api.fetchMarketCaps.mockReset().mockReturnValue(new Promise<never>(() => undefined));
});

describe('CoinGecko: is a price still on the way?', () => {
  it('yes while the coin directory loads, no once it failed to load', async () => {
    let fail: (r: unknown) => void = () => {};
    api.fetchCurrencies.mockReturnValue(new Promise((r) => { fail = r; }));
    const { result } = renderHook(() => useCoinGeckoLoader(inMemoryStorageFactory, ['ODD'], useRefreshTracker()));
    expect(result.current.coinGeckoPricePending('ODD')).toBe(true);
    await act(async () => fail(ApiResponse.fail(0, 'blocked')));
    expect(result.current.coinGeckoPricePending('ODD')).toBe(false);
    expect(result.current.coinGeckoMayHavePrice('ODD')).toBe(true); // it didn't say
  });

  it('yes for a listed coin until CoinGecko answers, no for a coin it does not list', async () => {
    api.fetchCurrencies.mockResolvedValue(ApiResponse.success(200, { currencies: directory, tokens: {} }));
    let answer: (r: unknown) => void = () => {};
    api.fetchPrices.mockReturnValue(new Promise((r) => { answer = r; }));
    const { result } = renderHook(() => useCoinGeckoLoader(inMemoryStorageFactory, ['ODD', 'NOPE'], useRefreshTracker()));
    await waitFor(() => expect(api.fetchPrices).toHaveBeenCalled());
    expect(result.current.coinGeckoPricePending('ODD')).toBe(true);
    expect(result.current.coinGeckoPricePending('NOPE')).toBe(false);
    expect(['ODD', 'NOPE'].map(result.current.coinGeckoMayHavePrice)).toEqual([true, false]);
    expect(result.current.coinGeckoMayHavePrice('WXDAI')).toBe(true); // XDAI's price stands for it
    // answered without a price for ODD: none is coming
    await act(async () => answer(ApiResponse.success(200, { btc: { usd: 60000 } })));
    expect(result.current.coinGeckoPricePending('ODD')).toBe(false);
    expect(result.current.coinGeckoPricePending('BTC')).toBe(false); // it has a price
    expect(result.current.coinGeckoMayHavePrice('ODD')).toBe(false);
  });
});

describe('CoinGecko: which prices came lately', () => {
  it('only those it gave on this visit, by coin: not one saved earlier that it no longer gives', async () => {
    const storage = new InMemoryStorage();
    storage.setItem('coinGeckoPrices', JSON.stringify({ odd: { usd: 7 }, btc: { usd: 1 } }));
    const [repo, nullable] = StorageRepositoryFactory(storage);
    api.fetchCurrencies.mockResolvedValue(ApiResponse.success(200, { currencies: directory, tokens: {} }));
    api.fetchPrices.mockResolvedValue(ApiResponse.success(200, { btc: { usd: 60000 } })); // ODD left out
    const asked = Date.now();
    const { result } = renderHook(() => useCoinGeckoLoader({ createStorage: repo, createStorageNullable: nullable }, ['BTC', 'ODD'], useRefreshTracker()));
    expect(result.current.coinGeckoPricesSince(0)).toEqual({});
    expect(result.current.coinGeckoVisitPrices).toEqual({});
    await waitFor(() => expect(result.current.coinGeckoPrices.btc).toEqual({ usd: 60000 }));
    expect(result.current.coinGeckoPrices.odd).toEqual({ usd: 7 }); // the dashboard still has it
    expect(result.current.coinGeckoPricesSince(asked)).toEqual({ btc: { usd: 60000 } });
    expect(result.current.coinGeckoVisitPrices).toEqual({ btc: { usd: 60000 } });
    expect(result.current.coinGeckoPricesSince(Date.now() + 1)).toEqual({});
  });

  it('the saved ones are the wallet\'s: kept in its own storage, and not written over before they are read', async () => {
    const market = new InMemoryStorage();
    const own = new InMemoryStorage();
    own.setItem('coinGeckoPrices', JSON.stringify({ odd: { usd: 7 } }));
    const stores = [market, own].map((s) => { const [repo, nullable] = StorageRepositoryFactory(s); return { createStorage: repo, createStorageNullable: nullable }; });
    api.fetchCurrencies.mockResolvedValue(ApiResponse.success(200, { currencies: directory, tokens: {} }));
    api.fetchPrices.mockResolvedValue(ApiResponse.success(200, { btc: { usd: 60000 } }));
    const { result, rerender } = renderHook(({ read, coins }) => useCoinGeckoLoader(stores[0], coins, useRefreshTracker(), true, stores[1], read),
      { initialProps: { read: false, coins: ['BTC', 'ODD'] } });
    await waitFor(() => expect(result.current.coinGeckoPrices.btc).toEqual({ usd: 60000 }));
    expect(JSON.parse(own.getItem('coinGeckoPrices')!)).toEqual({ odd: { usd: 7 } });
    // (read now; the set of coins changing has the prices saved)
    rerender({ read: true, coins: ['BTC', 'ODD', 'NOPE'] });
    await waitFor(() => expect(JSON.parse(own.getItem('coinGeckoPrices')!)).toEqual({ btc: { usd: 60000 }, odd: { usd: 7 } }), { timeout: 3_000 });
    expect(market.getItem('coinGeckoPrices')).toBeNull();
  });
});

describe('CoinGecko: requests stay within its rate limit', () => {
  // a device no other test wrote to (the coin directory is saved there)
  const device = (): StorageFactory => {
    const [repo, nullable] = StorageRepositoryFactory(new InMemoryStorage());
    return { createStorage: repo, createStorageNullable: nullable };
  };
  const coinsAsked = (call: number) => Object.keys(api.fetchPrices.mock.calls[call][0]).sort();
  // in steps, so React renders (and starts the timers of its effects) between them, as in a browser
  const flush = async (ms: number) => {
    for (let t = 0; t < ms; t += 100) await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(100, ms - t)); });
  };

  beforeEach(() => {
    vi.useFakeTimers();
    api.fetchCurrencies.mockResolvedValue(ApiResponse.success(200, { currencies: directory, tokens: {} }));
  });
  afterEach(() => vi.useRealTimers());

  it('opening a wallet sends one request, even while its holdings are still arriving', async () => {
    api.fetchPrices.mockResolvedValue(ApiResponse.success(200, {}));
    const storage = device();
    const { rerender } = renderHook(({ coins }) => useCoinGeckoLoader(storage, coins, useRefreshTracker()),
      { initialProps: { coins: ['BTC'] } });
    await flush(100);
    rerender({ coins: ['BTC', 'ODD'] });
    await flush(600);
    expect(api.fetchPrices).toHaveBeenCalledTimes(1);
    expect(coinsAsked(0)).toEqual(['BTC', 'ODD', 'USDT']);
  });

  it('coins added while a request is on its way are asked for right after it, not alongside', async () => {
    let answer: (r: unknown) => void = () => undefined;
    api.fetchPrices.mockReturnValueOnce(new Promise((r) => { answer = r; }))
      .mockResolvedValue(ApiResponse.success(200, {}));
    const storage = device();
    const { rerender } = renderHook(({ coins }) => useCoinGeckoLoader(storage, coins, useRefreshTracker()),
      { initialProps: { coins: ['BTC'] } });
    await flush(800);
    expect(api.fetchPrices).toHaveBeenCalledTimes(1);
    rerender({ coins: ['BTC', 'ODD'] });
    await flush(800);
    expect(api.fetchPrices).toHaveBeenCalledTimes(1);   // nothing sent alongside
    await act(async () => answer(ApiResponse.success(200, {})));
    await flush(1_100);
    expect(api.fetchPrices).toHaveBeenCalledTimes(2);
    expect(coinsAsked(1)).toContain('ODD');
  });

  it('asks only for the held and popular coins, every tick, never the rest of the directory', async () => {
    api.fetchPrices.mockResolvedValue(ApiResponse.success(200, {}));
    renderHook(() => useCoinGeckoLoader(device(), ['ODD'], useRefreshTracker()));
    await flush(65_000); // opening and two ticks
    expect(api.fetchPrices).toHaveBeenCalledTimes(3);
    [0, 1, 2].forEach((call) => expect(coinsAsked(call)).toEqual(['BTC', 'ODD', 'USDT']));
  });

  it('asks for XDAI\'s price for WXDAI, which CoinGecko has no coin of its own for', async () => {
    api.fetchPrices.mockResolvedValue(ApiResponse.success(200, {}));
    renderHook(() => useCoinGeckoLoader(device(), ['WXDAI'], useRefreshTracker()));
    await flush(1_000);
    expect(coinsAsked(0)).toEqual(['BTC', 'USDT', 'XDAI']);
  });

  it('asks for GRAM\'s price for TON, renamed to it: one may still come for it, and it has one once that came', async () => {
    api.fetchCurrencies.mockResolvedValue(ApiResponse.success(200, { currencies:
      { ...directory, GRAM: { id: 'the-open-network', symbol: 'gram', name: 'Gram (prev. Toncoin)' } }, tokens: {}, rest: [] }));
    api.fetchPrices.mockResolvedValue(ApiResponse.success(200, { gram: { usd: 0.7 } }));
    const { result } = renderHook(() => useCoinGeckoLoader(device(), ['TON'], useRefreshTracker()));
    await flush(1_000);
    expect(api.fetchPrices).toHaveBeenCalled();
    expect(coinsAsked(0)).toContain('GRAM');
    expect(coinsAsked(0)).not.toContain('TON');
    expect(result.current.coinGeckoPricePending('TON')).toBe(false);
  });

  it('asks for a coin picked in the add-asset dialog at once, but not for one whose price just came', async () => {
    api.fetchPrices.mockResolvedValueOnce(ApiResponse.success(200, { btc: { usd: 60000 } }))
      .mockResolvedValue(ApiResponse.success(200, { odd: { usd: 2 } }));
    const { result } = renderHook(() => useCoinGeckoLoader(device(), ['BTC'], useRefreshTracker()));
    await flush(800);
    expect(api.fetchPrices).toHaveBeenCalledTimes(1);
    act(() => result.current.prefetchCoinGeckoPrice('BTC')); // came a moment ago
    act(() => result.current.prefetchCoinGeckoPrice('odd'));
    await flush(100);
    expect(api.fetchPrices).toHaveBeenCalledTimes(2);
    expect(coinsAsked(1)).toEqual(['ODD']);
    expect(result.current.coinGeckoPrices.odd).toEqual({ usd: 2 });
  });

  it('a coin saved right after it was picked costs no second request, and its price is saved', async () => {
    api.fetchPrices.mockResolvedValueOnce(ApiResponse.success(200, { btc: { usd: 60000 } }))
      .mockResolvedValue(ApiResponse.success(200, { odd: { usd: 2 } }));
    const kept = new InMemoryStorage();
    const [repo, nullable] = StorageRepositoryFactory(kept);
    const storage: StorageFactory = { createStorage: repo, createStorageNullable: nullable };
    const { result, rerender } = renderHook(({ coins }) => useCoinGeckoLoader(storage, coins, useRefreshTracker()),
      { initialProps: { coins: ['BTC'] } });
    await flush(800);
    act(() => result.current.prefetchCoinGeckoPrice('ODD'));
    await flush(100);
    expect(api.fetchPrices).toHaveBeenCalledTimes(2);
    expect(JSON.parse(kept.getItem('coinGeckoPrices')!).odd).toBeUndefined(); // only looked at
    rerender({ coins: ['BTC', 'ODD'] }); // saved
    await flush(800);
    expect(api.fetchPrices).toHaveBeenCalledTimes(2);
    expect(JSON.parse(kept.getItem('coinGeckoPrices')!).odd).toEqual({ usd: 2 });
  });

  it("doesn't ask for a popular coin picked while the tick's own request is on its way", async () => {
    api.fetchPrices.mockResolvedValueOnce(ApiResponse.success(200, { btc: { usd: 60000 } }))
      .mockReturnValue(new Promise(() => undefined)); // the tick's request: no answer yet
    const { result } = renderHook(() => useCoinGeckoLoader(device(), ['BTC'], useRefreshTracker()));
    await flush(30_600); // the answer at 0.5 s, the tick at 30 s
    expect(api.fetchPrices).toHaveBeenCalledTimes(2);
    act(() => result.current.prefetchCoinGeckoPrice('BTC'));
    await flush(100);
    expect(api.fetchPrices).toHaveBeenCalledTimes(2);
  });

  it("drops a fiat code's price an earlier version kept, but not a coin's with a fiat ticker that is held", async () => {
    const kept = new InMemoryStorage();
    kept.setItem('coinGeckoPrices', JSON.stringify({ uah: { usd: 0.5 }, all: { usd: 3 }, btc: { usd: 1 } }));
    const [repo, nullable] = StorageRepositoryFactory(kept);
    api.fetchPrices.mockResolvedValue(ApiResponse.success(200, { btc: { usd: 60000 } }));
    const { result } = renderHook(() => useCoinGeckoLoader({ createStorage: repo, createStorageNullable: nullable }, ['BTC', 'ALL'], useRefreshTracker()));
    expect(result.current.coinGeckoPrices.uah).toEqual({ usd: 0.5 });
    await flush(800);
    expect(result.current.coinGeckoPrices.btc).toEqual({ usd: 60000 });
    expect(result.current.coinGeckoPrices.uah).toBeUndefined();
    expect(result.current.coinGeckoPrices.all).toEqual({ usd: 3 });
  });

  it('a coin picked during the pause after a failure goes with the next request for the held coins', async () => {
    api.fetchPrices.mockResolvedValueOnce(ApiResponse.fail(429, 'Too many requests'))
      .mockResolvedValue(ApiResponse.success(200, { btc: { usd: 60000 }, odd: { usd: 2 } }));
    const { result } = renderHook(() => useCoinGeckoLoader(device(), ['BTC'], useRefreshTracker()));
    await flush(800);
    act(() => result.current.prefetchCoinGeckoPrice('ODD'));
    await flush(100);
    expect(api.fetchPrices).toHaveBeenCalledTimes(1); // not during the pause
    await flush(62_000);
    expect(api.fetchPrices).toHaveBeenCalledTimes(2);
    expect(coinsAsked(1)).toEqual(['BTC', 'ODD', 'USDT']);
    expect(result.current.coinGeckoPrices.odd).toEqual({ usd: 2 });
  });

  it("a picked coin whose own request failed goes with the next request for the held coins; one CoinGecko doesn't list is dropped", async () => {
    api.fetchPrices.mockResolvedValueOnce(ApiResponse.success(200, { btc: { usd: 60000 } }))   // held
      .mockResolvedValueOnce(ApiResponse.fail(429, 'Too many requests'))                       // the picked coin
      .mockResolvedValue(ApiResponse.success(200, { btc: { usd: 60000 }, odd: { usd: 2 } }));
    const { result } = renderHook(() => useCoinGeckoLoader(device(), ['BTC'], useRefreshTracker()));
    await flush(800);
    act(() => result.current.prefetchCoinGeckoPrice('ODD'));
    act(() => result.current.prefetchCoinGeckoPrice('NOPE')); // not listed: nothing to ask
    await flush(100);
    expect(api.fetchPrices).toHaveBeenCalledTimes(2);
    expect(coinsAsked(1)).toEqual(['ODD']);
    await flush(90_000); // the pause after the failure takes the 30 s and 60 s ticks; the 90 s one goes
    expect(api.fetchPrices).toHaveBeenCalledTimes(3);
    expect(coinsAsked(2)).toEqual(['BTC', 'ODD', 'USDT']);
    expect(result.current.coinGeckoPrices.odd).toEqual({ usd: 2 });
    await flush(30_000); // answered: not asked for again
    expect(coinsAsked(3)).toEqual(['BTC', 'USDT']);
  });

  it("a picked coin's failed requests don't count toward giving up on the held coins", async () => {
    api.fetchPrices.mockReturnValueOnce(new Promise(() => undefined)) // the held coins: no answer yet
      .mockResolvedValue(ApiResponse.fail(429, 'Too many requests'));
    const { result } = renderHook(() => useCoinGeckoLoader(device(), ['ODD'], useRefreshTracker()));
    await flush(800);
    for (const coin of ['F1', 'F2', 'F3']) {
      act(() => result.current.prefetchCoinGeckoPrice(coin));
      await flush(61_000); // past the pause after its failure
    }
    expect(api.fetchPrices).toHaveBeenCalledTimes(4);
    expect(result.current.coinGeckoPricePending('ODD')).toBe(true); // three failures, none of its own
  });

  it('after a failure: one retry as soon as the minute pause is over, shown spinning until then', async () => {
    api.fetchPrices.mockResolvedValueOnce(ApiResponse.fail(429, 'Too many requests'))
      .mockResolvedValue(ApiResponse.success(200, { btc: { usd: 60000 } }));
    const storage = device();
    const { result } = renderHook(() => {
      const tracker = useRefreshTracker();
      return { tracker, loader: useCoinGeckoLoader(storage, ['BTC'], tracker) };
    });
    await flush(800);
    expect(api.fetchPrices).toHaveBeenCalledTimes(1);
    expect(activeUnder(result.current.tracker.current(), 'prices/coingecko')).toBe(true);

    await flush(45_000);                                 // the 30 s tick falls in the pause
    expect(api.fetchPrices).toHaveBeenCalledTimes(1);
    await flush(18_000);                                 // pause over → retried within a couple of seconds
    expect(api.fetchPrices).toHaveBeenCalledTimes(2);
    expect(activeUnder(result.current.tracker.current(), 'prices/coingecko')).toBe(false);
  });
});

describe('CoinGecko while the wallet is locked', () => {
  const device = (): StorageFactory => {
    const [repo, nullable] = StorageRepositoryFactory(new InMemoryStorage());
    return { createStorage: repo, createStorageNullable: nullable };
  };
  const flush = async (ms: number) => {
    for (let t = 0; t < ms; t += 100) await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(100, ms - t)); });
  };
  beforeEach(() => {
    vi.useFakeTimers();
    api.fetchCurrencies.mockResolvedValue(ApiResponse.success(200, { currencies: directory, tokens: {} }));
    api.fetchPrices.mockResolvedValue(ApiResponse.success(200, {}));
  });
  afterEach(() => vi.useRealTimers());

  /** the times, in whole seconds from now, the coin list is asked for over `seconds` (it fails each time) */
  const listAskedAt = async (storage: StorageFactory, seconds: number) => {
    const start = Date.now();
    const at: number[] = [];
    api.fetchCurrencies.mockImplementation(async () => { at.push(Math.round((Date.now() - start) / 1000)); return ApiResponse.fail(0, 'offline'); });
    renderHook(() => useCoinGeckoLoader(storage, ['BTC'], useRefreshTracker(), true));
    for (let t = 0; t < seconds; t++) await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    return at.map((t, i) => (i ? t - at[i - 1] : t));
  };

  it('with no coin list saved, tries it again after 1, 2, 5 and 15 minutes, then hourly', async () => {
    const gaps = await listAskedAt(device(), 2 * 3600);
    // (each a tick of 30 s, and the pause after a failure, later at most)
    // (a try off its time shows as how late it was, in seconds)
    const late = (gap: number, i: number) => (gaps[i] - gap >= 0 && gaps[i] - gap <= 31 ? 'on time' : gaps[i] - gap);
    expect([0, 60, 120, 300, 900, 3600].map(late)).toEqual(Array(6).fill('on time'));
    expect(gaps.length).toBe(6);
  }, 120_000);

  it('says when the coin list is asked for again: not while it is asked, and later after a pause for another failure', async () => {
    const start = Date.now();
    const seconds = (at: number | null | undefined) => (at == null ? at : Math.round((at - start) / 1000));
    let answer: ((r: ApiResponse<unknown>) => void) | undefined;
    api.fetchCurrencies.mockResolvedValueOnce(ApiResponse.fail(0, 'offline'))
      .mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    const { result } = renderHook(() => useCoinGeckoLoader(device(), ['BTC'], useRefreshTracker(), true));
    await flush(1_000);
    expect(api.fetchCurrencies).toHaveBeenCalledTimes(1);
    expect(seconds(result.current.coinListRetryAt)).toBe(60);
    // another request to CoinGecko fails just before then: none goes for a minute after it
    await flush(49_000);
    coinGeckoFailed();
    await flush(20_000);
    expect(api.fetchCurrencies).toHaveBeenCalledTimes(1);
    expect(seconds(result.current.coinListRetryAt)).toBe(110);
    // asked with the first check after that pause (a tick of 30 s): not waited for while the answer is on its way
    await flush(55_000);
    expect(api.fetchCurrencies).toHaveBeenCalledTimes(2);
    expect(result.current.coinListRetryAt).toBeNull();
    await act(async () => { answer?.(ApiResponse.fail(0, 'offline')); });
    expect((result.current.coinListRetryAt ?? 0) - Date.now()).toBeGreaterThan(110_000);
  });

  it('with an old one saved, an hour after a failed download, not before', async () => {
    const stored = new InMemoryStorage();
    stored.setItem('coinGeckoCurrencies', JSON.stringify(directory));
    stored.setItem('coinGeckoCurrenciesFetchedAt', JSON.stringify(Date.now() - 8 * 24 * 3600_000));
    stored.setItem('coinGeckoDirectorySchema', JSON.stringify(4));
    const [repo, nullable] = StorageRepositoryFactory(stored);
    const gaps = await listAskedAt({ createStorage: repo, createStorageNullable: nullable }, 3600 + 60);
    expect(gaps.length).toBe(2);
    expect(gaps[1]).toBeGreaterThanOrEqual(3600);
    expect(gaps[1]).toBeLessThanOrEqual(3600 + 31);
  }, 120_000);

  it('with one an older version saved, as with none: again after 1, 2, 5 and 15 minutes (Tron\'s and TON\'s tokens wait for it)', async () => {
    const stored = new InMemoryStorage();
    stored.setItem('coinGeckoCurrencies', JSON.stringify(directory));
    stored.setItem('coinGeckoCurrenciesFetchedAt', JSON.stringify(Date.now()));
    stored.setItem('coinGeckoDirectorySchema', JSON.stringify(2));
    const [repo, nullable] = StorageRepositoryFactory(stored);
    const gaps = await listAskedAt({ createStorage: repo, createStorageNullable: nullable }, 25 * 60);
    const late = (gap: number, i: number) => (gaps[i] - gap >= 0 && gaps[i] - gap <= 31 ? 'on time' : gaps[i] - gap);
    expect([0, 60, 120, 300, 900].map(late)).toEqual(Array(5).fill('on time'));
  }, 120_000);

  it('leaves the coin list and the prices until the wallet opens', async () => {
    const storage = device();
    const { rerender } = renderHook(({ open }) => useCoinGeckoLoader(storage, ['BTC'], useRefreshTracker(), open),
      { initialProps: { open: false } });
    await flush(65_000); // two ticks
    expect(api.fetchCurrencies).not.toHaveBeenCalled();
    expect(api.fetchPrices).not.toHaveBeenCalled();
    rerender({ open: true });
    await flush(800);
    expect(api.fetchCurrencies).toHaveBeenCalledTimes(1);
    expect(api.fetchPrices).toHaveBeenCalledTimes(1);
  });
});

describe('CoinGecko: the saved coin directory', () => {
  const saved = (schema?: number) => {
    const storage = new InMemoryStorage();
    storage.setItem('coinGeckoCurrencies', JSON.stringify(directory));
    storage.setItem('coinGeckoCurrenciesFetchedAt', JSON.stringify(Date.now()));
    if (schema) storage.setItem('coinGeckoDirectorySchema', JSON.stringify(schema));
    const [repo, nullable] = StorageRepositoryFactory(storage);
    return { storage, factory: { createStorage: repo, createStorageNullable: nullable } as StorageFactory };
  };
  const tokens = { 137: { WETH: [['0x00000000000000000000000000000000000000cc', 'polygon-pos-bridged-weth-polygon-pos']] } };

  it('is loaded again, within the week, when an older version saved it (one without Tron\'s and TON\'s contracts too)', async () => {
    api.fetchCurrencies.mockResolvedValue(ApiResponse.success(200, { currencies: directory, tokens }));
    api.fetchPrices.mockResolvedValue(ApiResponse.success(200, {}));
    const { storage, factory } = saved(2);
    const { result } = renderHook(() => useCoinGeckoLoader(factory, [], useRefreshTracker()));
    await waitFor(() => expect(result.current.coinGeckoTokens).toEqual(tokens));
    expect(JSON.parse(storage.getItem('coinGeckoTokens')!)).toEqual(tokens);
  });

  it('does not hand out contracts an older version saved in another shape, even when the new list does not come', async () => {
    api.fetchCurrencies.mockResolvedValue(ApiResponse.fail(429, 'Too many requests'));
    api.fetchPrices.mockResolvedValue(ApiResponse.success(200, {}));
    const { storage, factory } = saved(1);
    storage.setItem('coinGeckoTokens', JSON.stringify({ 137: { WETH: ['0x00000000000000000000000000000000000000cc', 'polygon-pos-bridged-weth-polygon-pos'] } }));
    const { result } = renderHook(() => useCoinGeckoLoader(factory, [], useRefreshTracker()));
    await waitFor(() => expect(api.fetchCurrencies).toHaveBeenCalled());
    await act(async () => { await Promise.resolve(); });
    expect(result.current.coinGeckoTokens).toBeNull();
  });

  it('is kept for the week once saved by this version, even where the browser could not keep the contracts', async () => {
    api.fetchPrices.mockResolvedValue(ApiResponse.success(200, {}));
    const { factory } = saved(4);
    renderHook(() => useCoinGeckoLoader(factory, [], useRefreshTracker()));
    await act(async () => { await Promise.resolve(); });
    expect(api.fetchCurrencies).not.toHaveBeenCalled();
  });
});

describe('CoinGecko: the prices and the exchange rates keep one pace', () => {
  const device = (): StorageFactory => {
    const [repo, nullable] = StorageRepositoryFactory(new InMemoryStorage());
    return { createStorage: repo, createStorageNullable: nullable };
  };
  const flush = async (ms: number) => {
    for (let t = 0; t < ms; t += 100) await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(100, ms - t)); });
  };
  /** when each request went, in seconds from the start, by what it asked for */
  let sent: [number, string][];
  let start: number;
  const record = (what: string, answer: unknown) => () => {
    sent.push([Math.round((Date.now() - start) / 100) / 10, what]);
    return Promise.resolve(answer);
  };
  const rates = Object.fromEntries(['USD', 'EUR', 'GBP', 'PLN', 'UAH', 'JPY', 'CHF', 'CAD', 'AUD', 'SEK'].map((c) => [c, 1]));
  const open = () => {
    const storage = device();
    renderHook(() => {
      const tracker = useRefreshTracker();
      useCoinGeckoLoader(storage, ['BTC'], tracker);
      useCoinGeckoRatesLoader(storage, tracker);
    });
  };

  beforeEach(() => {
    vi.useFakeTimers();
    sent = [];
    start = Date.now();
    api.fetchCurrencies.mockImplementation(record('list', ApiResponse.success(200, { currencies: directory, tokens: {} })));
  });
  afterEach(() => vi.useRealTimers());

  it('at start: the coin list, the prices, and the rates a second after them', async () => {
    api.fetchPrices.mockImplementation(record('prices', ApiResponse.success(200, {})));
    api.fetchFiatRates.mockImplementation(record('rates', ApiResponse.success(200, rates)));
    open();
    await flush(31_000);
    expect(sent).toEqual([[0, 'list'], [0.6, 'prices'], [1.6, 'rates'], [30, 'prices']]);
  });

  it('while CoinGecko rate-limits: one request a minute in all, the rates\' too, not one each', async () => {
    api.fetchPrices.mockImplementation(record('prices', ApiResponse.fail(429, 'Too many requests')));
    api.fetchFiatRates.mockImplementation(record('rates', ApiResponse.fail(429, 'Too many requests')));
    open();
    await flush(300_000);
    expect(sent.slice(0, 2)).toEqual([[0, 'list'], [0.6, 'prices']]);
    // after the first failure each one goes a minute after the one before, whichever part asks
    const after = sent.slice(1).map(([at]) => at);
    after.slice(1).forEach((at, i) => expect(at - after[i]).toBeGreaterThanOrEqual(60));
    expect(sent.length).toBeLessThanOrEqual(7);
    // (the rates get their turn too, as soon as a pause is over)
    expect(sent.some(([, what]) => what === 'rates')).toBe(true);
  });

  it('while only the rates fail: they wait longer each time, and the prices go on', async () => {
    api.fetchPrices.mockImplementation(record('prices', ApiResponse.success(200, {})));
    api.fetchFiatRates.mockImplementation(record('rates', ApiResponse.fail(500, 'Server error')));
    open();
    await flush(600_000);
    // 1, then 5 minutes after the one before (the next, 10 minutes after, is past the end)
    expect(sent.filter(([, what]) => what === 'rates').map(([at]) => at)).toEqual([1.6, 62, 362]);
    // (each one keeps CoinGecko waiting a minute: the prices skip the ticks in it, not the rest)
    expect(sent.filter(([, what]) => what === 'prices').length).toBeGreaterThanOrEqual(14);
  });
});

describe('CoinGecko: which coin a symbol stands for, by market cap', () => {
  const flush = async (ms: number) => {
    for (let t = 0; t < ms; t += 1000) await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(1000, ms - t)); });
  };
  const device = () => {
    const storage = new InMemoryStorage();
    const [repo, nullable] = StorageRepositoryFactory(storage);
    return { storage, factory: { createStorage: repo, createStorageNullable: nullable } as StorageFactory };
  };
  // the list as CoinGecko gives it: an impostor PUMP first
  const list = [
    { id: 'big-pump', symbol: 'pump', name: 'Big Pump', platforms: { ethereum: '0x00000000000000000000000000000000000000a1' } },
    { id: 'pump-fun', symbol: 'pump', name: 'Pump.fun' },
    { id: 'bitcoin', symbol: 'btc', name: 'Bitcoin' },
    { id: 'tether', symbol: 'usdt', name: 'Tether', platforms: { ethereum: '0xdac17f958d2ee523a2206206994597c13d831ec7' } },
    ...Array.from({ length: 1_000 }, (_, i) => ({ id: `filler-${i}`, symbol: `f${i}`, name: `Filler ${i}` })),
  ];
  const CAPS = { 'pump-fun': 9e8, bitcoin: 2e12 };
  /** a directory of `list` saved on the device, made with `caps` at `at` */
  const saved = (storage: InMemoryStorage, { caps = null as typeof CAPS | null, at = Date.now(), withRest = true } = {}) => {
    const made = makeDirectory(list, caps);
    storage.setItem('coinGeckoCurrencies', JSON.stringify(made.currencies));
    storage.setItem('coinGeckoTokens', JSON.stringify(made.tokens));
    if (withRest) storage.setItem('coinGeckoDirectoryRest', JSON.stringify({ of: at, coins: made.rest }));
    storage.setItem('coinGeckoCurrenciesFetchedAt', JSON.stringify(at));
    storage.setItem('coinGeckoDirectorySchema', JSON.stringify(4));
  };
  const page = (n: number) => ApiResponse.success(200, n === 2 ? { 'pump-fun': 9e8 } : { [`coin-${n}`]: n });
  beforeEach(() => {
    vi.useFakeTimers();
    api.fetchCurrencies.mockImplementation(async (caps: typeof CAPS | null) => ApiResponse.success(200, makeDirectory(list, caps)));
    api.fetchPrices.mockResolvedValue(ApiResponse.success(200, {}));
  });
  afterEach(() => vi.useRealTimers());

  it('asked a page every two minutes, not while the directory\'s download takes up CoinGecko\'s count; the directory is made again on the device with each', async () => {
    const pagesAt: number[] = [];
    const start = Date.now();
    api.fetchMarketCaps.mockImplementation(async (n: number) => {
      pagesAt.push(Math.round((Date.now() - start) / 1000));
      return page(n);
    });
    const { storage, factory } = device();
    const { result } = renderHook(() => useCoinGeckoLoader(factory, ['BTC'], useRefreshTracker()));
    await flush(2_000);
    expect(api.fetchCurrencies).toHaveBeenCalledTimes(1);
    expect(api.fetchCurrencies.mock.calls[0][0]).toBeNull(); // (none yet: each symbol's coin is the first of the list)
    expect(result.current.coinGeckoCurrencies?.PUMP.id).toBe('big-pump');
    await flush(4 * 60_000);
    expect(pagesAt).toHaveLength(2);
    expect(pagesAt[0]).toBeGreaterThanOrEqual(120); // (two minutes after the directory was asked for)
    // made again with the pages so far: PUMP's coins are on page 2
    expect(result.current.coinGeckoCurrencies?.PUMP.id).toBe('pump-fun');
    expect(JSON.parse(storage.getItem('coinGeckoCurrencies')!).PUMP.id).toBe('pump-fun');
    // (the impostor is among the coins left out now: its contract with it)
    expect(result.current.coinGeckoTokens?.[1]?.PUMP).toEqual([['0x00000000000000000000000000000000000000a1', 'big-pump']]);
    await flush(5 * 60_000);
    expect(pagesAt).toHaveLength(4);
    pagesAt.slice(1).forEach((at, i) => expect(at - pagesAt[i]).toBeGreaterThanOrEqual(120));
    expect(JSON.parse(storage.getItem('coinGeckoMarketCaps')!)).toEqual({ 'coin-1': 1, 'pump-fun': 9e8, 'coin-3': 3, 'coin-4': 4 });
    await flush(3 * 3_600_000);
    expect(api.fetchCurrencies).toHaveBeenCalledTimes(1);
    expect(api.fetchMarketCaps).toHaveBeenCalledTimes(4);
  }, 120_000);

  it('the pages that came are kept: the next visit goes on from there', async () => {
    api.fetchMarketCaps.mockImplementation(async (n: number) => page(n));
    const { storage, factory } = device();
    saved(storage);
    const first = renderHook(() => useCoinGeckoLoader(factory, ['BTC'], useRefreshTracker()));
    await flush(4 * 60_000);
    expect(api.fetchMarketCaps.mock.calls.map(([n]) => n)).toEqual([1, 2]);
    first.unmount();
    const { result } = renderHook(() => useCoinGeckoLoader(factory, ['BTC'], useRefreshTracker()));
    await flush(2_000);
    expect(result.current.coinGeckoCurrencies?.PUMP.id).toBe('pump-fun'); // (as made with them)
    await flush(6 * 60_000);
    expect(api.fetchMarketCaps.mock.calls.map(([n]) => n)).toEqual([1, 2, 3, 4]);
    expect(JSON.parse(storage.getItem('coinGeckoMarketCaps')!)).toEqual({ 'coin-1': 1, 'pump-fun': 9e8, 'coin-3': 3, 'coin-4': 4 });
  }, 120_000);

  it('again weekly: the caps there are serve until the new round is done, then only its own', async () => {
    const { storage, factory } = device();
    saved(storage);
    const weekAgo = Date.now() - 8 * 24 * 3_600_000;
    storage.setItem('coinGeckoMarketCaps', JSON.stringify({ 'pump-fun': 9e8, gone: 5 }));
    storage.setItem('coinGeckoMarketCapsAt', JSON.stringify(weekAgo));
    storage.setItem('coinGeckoMarketCapsRound', JSON.stringify({ startedAt: weekAgo, next: 5, caps: { 'pump-fun': 9e8, gone: 5 } }));
    storage.setItem('coinGeckoDirectoryRankedAt', JSON.stringify(weekAgo));
    api.fetchMarketCaps.mockImplementation(async (n: number) => ApiResponse.success(200, { [`coin-${n}`]: n, ...(n === 3 ? { 'pump-fun': 8e8 } : {}) }));
    const { result } = renderHook(() => useCoinGeckoLoader(factory, ['BTC'], useRefreshTracker()));
    await flush(4 * 60_000);
    expect(api.fetchMarketCaps.mock.calls.map(([n]) => n)).toEqual([1, 2]);
    expect(JSON.parse(storage.getItem('coinGeckoMarketCaps')!)).toEqual({ 'pump-fun': 9e8, gone: 5, 'coin-1': 1, 'coin-2': 2 });
    expect(result.current.coinGeckoCurrencies?.PUMP.id).toBe('pump-fun');
    await flush(5 * 60_000);
    expect(JSON.parse(storage.getItem('coinGeckoMarketCaps')!)).toEqual({ 'coin-1': 1, 'coin-2': 2, 'pump-fun': 8e8, 'coin-3': 3, 'coin-4': 4 });
  }, 120_000);

  it('none in the first minute of a visit', async () => {
    const { storage, factory } = device();
    saved(storage);
    renderHook(() => useCoinGeckoLoader(factory, ['BTC'], useRefreshTracker()));
    await flush(50_000);
    expect(api.fetchMarketCaps).not.toHaveBeenCalled();
    await flush(31_000);
    expect(api.fetchMarketCaps).toHaveBeenCalledTimes(1);
  });

  it('a page that fails: those that came are kept, CoinGecko is left alone a while, and it is asked again in five minutes', async () => {
    api.fetchMarketCaps.mockImplementationOnce(async (n: number) => page(n))
      .mockResolvedValueOnce(ApiResponse.fail(429, 'Too many requests'))
      .mockImplementation(async (n: number) => page(n));
    const { storage, factory } = device();
    saved(storage);
    renderHook(() => useCoinGeckoLoader(factory, ['BTC'], useRefreshTracker()));
    await flush(210_000);
    expect(api.fetchMarketCaps.mock.calls.map(([n]) => n)).toEqual([1, 2]);
    expect(JSON.parse(storage.getItem('coinGeckoMarketCaps')!)).toEqual({ 'coin-1': 1 }); // (page 1's: kept and used)
    expect(coinGeckoPausedFor()).toBeGreaterThan(0);
    await flush(3 * 60_000);
    expect(api.fetchMarketCaps).toHaveBeenCalledTimes(2);
    await flush(7 * 60_000);
    // the page that failed, then the rest
    expect(api.fetchMarketCaps.mock.calls.map(([n]) => n)).toEqual([1, 2, 2, 3, 4]);
    expect(JSON.parse(storage.getItem('coinGeckoMarketCaps')!)).toEqual({ 'coin-1': 1, 'pump-fun': 9e8, 'coin-3': 3, 'coin-4': 4 });
  }, 120_000);

  it('the pages that came wait for the unlock, and go on from there', async () => {
    api.fetchMarketCaps.mockImplementation(async (n: number) => page(n));
    const { storage, factory } = device();
    saved(storage);
    const { rerender } = renderHook(({ active }) => useCoinGeckoLoader(factory, ['BTC'], useRefreshTracker(), active), { initialProps: { active: true } });
    await flush(100_000);
    expect(api.fetchMarketCaps.mock.calls.map(([n]) => n)).toEqual([1]);
    rerender({ active: false });
    await flush(20 * 60_000);
    expect(api.fetchMarketCaps).toHaveBeenCalledTimes(1);
    rerender({ active: true });
    await flush(7 * 60_000);
    expect(api.fetchMarketCaps.mock.calls.map(([n]) => n)).toEqual([1, 2, 3, 4]);
  }, 120_000);

  it('a saved directory older than the market caps is made again on the device, not downloaded', async () => {
    const { storage, factory } = device();
    saved(storage);
    storage.setItem('coinGeckoMarketCaps', JSON.stringify(CAPS));
    storage.setItem('coinGeckoMarketCapsAt', JSON.stringify(Date.now()));
    const { result } = renderHook(() => useCoinGeckoLoader(factory, ['BTC'], useRefreshTracker()));
    await flush(2_000);
    expect(result.current.coinGeckoCurrencies?.PUMP.id).toBe('pump-fun');
    expect(api.fetchCurrencies).not.toHaveBeenCalled();
    expect(api.fetchMarketCaps).not.toHaveBeenCalled();
  });

  it('…nor with coins left out that don\'t go with it (the browser kept only one of the two)', async () => {
    const { storage, factory } = device();
    saved(storage);
    // the coins left out as made with PUMP's coin told by the caps, the directory as it was before
    storage.setItem('coinGeckoDirectoryRest', JSON.stringify({ of: JSON.parse(storage.getItem('coinGeckoCurrenciesFetchedAt')!), coins: makeDirectory(list, CAPS).rest }));
    storage.setItem('coinGeckoMarketCaps', JSON.stringify(CAPS));
    storage.setItem('coinGeckoMarketCapsAt', JSON.stringify(Date.now()));
    const { result } = renderHook(() => useCoinGeckoLoader(factory, ['BTC'], useRefreshTracker()));
    await flush(2_000);
    // (not made of them, which would leave pump-fun out: downloaded)
    expect(api.fetchCurrencies).toHaveBeenCalledTimes(1);
    expect(result.current.coinGeckoCurrencies?.PUMP.id).toBe('pump-fun');
  });

  it('where the browser can\'t keep the coins it leaves out: downloaded once the round of pages is done, not after each page', async () => {
    api.fetchMarketCaps.mockImplementation(async (n: number) => page(n));
    const { storage, factory } = device();
    saved(storage);
    // four short visits, a page each; the coins left out lost after each
    for (let visit = 1; visit <= 4; visit++) {
      const { unmount } = renderHook(() => useCoinGeckoLoader(factory, ['BTC'], useRefreshTracker()));
      await flush(100_000);
      expect(api.fetchMarketCaps).toHaveBeenCalledTimes(visit);
      expect(api.fetchCurrencies).toHaveBeenCalledTimes(visit < 4 ? 0 : 1);
      unmount();
      storage.removeItem('coinGeckoDirectoryRest');
    }
    expect(api.fetchCurrencies.mock.calls[0][0]).toEqual({ 'coin-1': 1, 'pump-fun': 9e8, 'coin-3': 3, 'coin-4': 4 });
    expect(JSON.parse(storage.getItem('coinGeckoCurrencies')!).PUMP.id).toBe('pump-fun');
  }, 120_000);

  it('…downloaded with them where the coins it leaves out aren\'t kept (saved by an earlier version)', async () => {
    const { storage, factory } = device();
    saved(storage, { withRest: false });
    storage.setItem('coinGeckoMarketCaps', JSON.stringify(CAPS));
    storage.setItem('coinGeckoMarketCapsAt', JSON.stringify(Date.now()));
    const { result } = renderHook(() => useCoinGeckoLoader(factory, ['BTC'], useRefreshTracker()));
    await flush(2_000);
    expect(api.fetchCurrencies).toHaveBeenCalledTimes(1);
    expect(api.fetchCurrencies.mock.calls[0][0]).toEqual(CAPS);
    expect(result.current.coinGeckoCurrencies?.PUMP.id).toBe('pump-fun');
    // (and with them kept from now on: no other download)
    await flush(2 * 3_600_000);
    expect(api.fetchCurrencies).toHaveBeenCalledTimes(1);
  }, 120_000);

  it('market caps that come while the directory is on its way: it is made with them once it comes, and downloaded once', async () => {
    let answer: () => void = () => undefined;
    api.fetchCurrencies.mockImplementation((caps: typeof CAPS | null) =>
      new Promise((r) => { answer = () => r(ApiResponse.success(200, makeDirectory(list, caps))); }));
    api.fetchMarketCaps.mockImplementation(async (n: number) => page(n));
    const { storage, factory } = device();
    saved(storage, { at: Date.now() - 8 * 24 * 3_600_000 }); // (a week old: downloaded again)
    const { result } = renderHook(() => useCoinGeckoLoader(factory, ['BTC'], useRefreshTracker()));
    await flush(9 * 60_000);
    expect(api.fetchMarketCaps).toHaveBeenCalledTimes(4);
    // (the saved one isn't made again meanwhile: the download is)
    expect(result.current.coinGeckoCurrencies?.PUMP.id).toBe('big-pump');
    await act(async () => answer());
    await flush(1_000);
    expect(api.fetchCurrencies).toHaveBeenCalledTimes(1);
    expect(result.current.coinGeckoCurrencies?.PUMP.id).toBe('pump-fun');
    expect(JSON.parse(storage.getItem('coinGeckoDirectoryRankedAt')!)).toBe(JSON.parse(storage.getItem('coinGeckoMarketCapsAt')!));
    await flush(2 * 3_600_000);
    expect(api.fetchCurrencies).toHaveBeenCalledTimes(1);
  }, 120_000);
});
