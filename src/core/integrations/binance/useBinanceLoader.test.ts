import { act, renderHook, waitFor } from '@testing-library/react';
import useBinanceLoader from './useBinanceLoader';
import { binanceFailKind } from './binanceErrors';
import { AccountInfo, BinanceSection, type MoneyStore } from './binanceApiClient';
import useRefreshTracker from '../../refresh/useRefreshTracker';
import { activeUnder, stateOf } from '../../refresh/refreshState';
import StorageFactory from '../../domain/StorageFactory';
import StorageRepositoryFactory from '../../../web/storage/StorageRepositoryFactory';
import InMemoryStorage from '../../../web/storage/InMemoryStorage';
import ApiResponse from '../../domain/ApiResponse';
import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import { expectLogs } from '../../../testLogs';

expectLogs(/^Error fetching currencies from binance: /);

const { api } = vi.hoisted(() => ({
  api: { fetchBinancePrices: vi.fn(), fetchBinanceCurrencies: vi.fn(), getUserInfoAsync: vi.fn() },
}));
vi.mock('./binanceApiClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./binanceApiClient')>();
  return { ...actual, default: api };
});

type OnSection = (section: BinanceSection, info: AccountInfo, error?: unknown) => void;
const coin = (id: string, currency: string) => new AssetDTO(id, currency, '1', currency, 8, AssetType.crypto, true);
/** a device no other test wrote to, optionally with balances saved on an earlier visit */
const device = (saved?: AccountInfo, withMarketList = true): StorageFactory => {
  const storage = new InMemoryStorage();
  if (withMarketList) storage.setItem('binanceCurrencies', JSON.stringify({ BTC: { symbol: 'BTC', precision: 8 } }));
  if (saved) storage.setItem('binanceUserData', JSON.stringify(saved));
  const [repo, nullable] = StorageRepositoryFactory(storage);
  return { createStorage: repo, createStorageNullable: nullable };
};
/** the API answers each section with one coin named after it; `failing` sections fail */
const answering = (failing: BinanceSection[] = []) =>
  async (_k: string, _s: string, _c: unknown, data: AccountInfo | null, sections: Set<BinanceSection>, onSection: OnSection) => {
    const info: AccountInfo = { ...(data || new AccountInfo()) };
    sections.forEach((section) => {
      if (failing.includes(section)) { onSection(section, { ...info }, new TypeError('Failed to fetch')); return; }
      if (section === 'funding') info.funding = [coin('binance_funding_NEW', 'NEW')];
      onSection(section, { ...info });
    });
    return info;
  };

function render(storage: StorageFactory, keys = { key: 'test-key', secret: 'test-secret' }) {
  return renderHook(({ key, secret }) => {
    const tracker = useRefreshTracker();
    return { tracker, ...useBinanceLoader(false, true, storage, storage, true, key, secret, tracker) };
  }, { initialProps: keys });
}

/** a market list of believable size (a reply with hardly any coins is taken for a broken one) */
const markets = Object.fromEntries([['BTC', { symbol: 'BTC', precision: 8 }],
  ...Array.from({ length: 150 }, (_, i) => [`C${i}`, { symbol: `C${i}`, precision: 8 }])]);

beforeEach(() => {
  api.fetchBinancePrices.mockReset().mockResolvedValue(ApiResponse.success(200, {}));
  api.fetchBinanceCurrencies.mockReset().mockResolvedValue(ApiResponse.success(200, markets));
  api.getUserInfoAsync.mockReset();
});

it('its prices stay as they were when a later answer is a failure, as while Binance stops all trading for maintenance', async () => {
  vi.useFakeTimers();
  try {
    api.fetchBinancePrices.mockResolvedValueOnce(ApiResponse.success(200, { BTCUSDT: '60000' }))
      .mockResolvedValue(ApiResponse.fail(0, 'The prices came back nearly empty'));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { result } = render(device());
    await act(async () => { await vi.advanceTimersByTimeAsync(40_000); });
    expect(api.fetchBinancePrices.mock.calls.length).toBeGreaterThan(1);
    expect(result.current.binancePrices).toEqual({ BTCUSDT: '60000' });
    expect(result.current.binancePricesLoaded).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

describe('Binance refresh, section by section', () => {
  it("keeps what Binance says its coins are on the device, for a later visit's balances", async () => {
    const storage = new InMemoryStorage();
    storage.setItem('binanceCurrencies', JSON.stringify({ BTC: { symbol: 'BTC', precision: 8 } }));
    const [repo, nullable] = StorageRepositoryFactory(storage);
    const dev: StorageFactory = { createStorage: repo, createStorageNullable: nullable };
    api.getUserInfoAsync.mockImplementation(async (...args: unknown[]) => {
      const money = args[6] as MoneyStore;
      if (!money.known()) money.save({ odd: { ALL: false }, at: 1 });
      return answering()(...(args.slice(0, 6) as Parameters<ReturnType<typeof answering>>));
    });
    const first = render(dev);
    await waitFor(() => expect(storage.getItem('binanceMoney')).toBe(JSON.stringify({ odd: { ALL: false }, at: 1 })));
    first.unmount();

    api.getUserInfoAsync.mockClear();
    render(dev);
    await waitFor(() => expect(api.getUserInfoAsync).toHaveBeenCalled());
    expect((api.getUserInfoAsync.mock.calls[0][6] as MoneyStore).known()).toEqual({ odd: { ALL: false }, at: 1 });
  });

  it('a failed section keeps its last balances and is retried; the others land', async () => {
    api.getUserInfoAsync.mockImplementation(answering(['funding']));
    const saved = new AccountInfo(undefined, [], [], [], [], [coin('binance_funding_OLD', 'OLD')]);
    const { result } = render(device(saved));
    await waitFor(() => expect(api.getUserInfoAsync).toHaveBeenCalled());
    await act(async () => { await Promise.resolve(); });

    expect(result.current.binanceUserData?.funding?.map((a) => a.currency)).toEqual(['OLD']);
    expect(stateOf(result.current.tracker.current(), 'binance/funding').error?.kind).toBe('retry');
    expect(stateOf(result.current.tracker.current(), 'binance/spot').lastSuccessAt).toBeGreaterThan(0);
    expect(activeUnder(result.current.tracker.current(), 'binance')).toBe(true); // waits for the retry
  });

  it('a manual refresh of a fresh section answers without a request; a stale one loads', async () => {
    api.getUserInfoAsync.mockImplementation(answering());
    const { result } = render(device());
    await waitFor(() => expect(api.getUserInfoAsync).toHaveBeenCalledTimes(1));
    await act(async () => { await result.current.refreshBinance(['funding']); });
    expect(api.getUserInfoAsync).toHaveBeenCalledTimes(1);              // loaded a moment ago

    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 15_000);
    try {
      await act(async () => { await result.current.refreshBinance(['funding']); });
      expect(api.getUserInfoAsync).toHaveBeenCalledTimes(2);
      expect([...api.getUserInfoAsync.mock.calls[1][4]]).toEqual(['funding']); // only that section
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('a load for a wallet replaced meanwhile stores nothing, and the new wallet does not wait for it', async () => {
    let finishOld: OnSection = () => undefined;
    let release: () => void = () => undefined;
    api.getUserInfoAsync.mockImplementationOnce((_k, _s, _c, _d, _sections, onSection: OnSection) => {
      finishOld = onSection;
      return new Promise<void>((r) => { release = r; });
    });
    const { result } = render(device());
    await waitFor(() => expect(api.getUserInfoAsync).toHaveBeenCalledTimes(1));

    // another wallet opens: balances dropped, refresh state reset, its sources loaded
    api.getUserInfoAsync.mockImplementation(answering());
    act(() => { result.current.tracker.reset(); result.current.setBinanceUserData(null); });
    act(() => result.current.loadBinanceUserData());
    // a serial runner: the new load goes after the old one, but it is sent, not joined
    await act(async () => { finishOld('spot', new AccountInfo({ accountType: 'SPOT', balances: [coin('binance_SPOT_OLD', 'OLD')] } as never)); });
    expect(result.current.binanceUserData?.account?.balances?.map((a) => a.currency)).toBeUndefined();
    await act(async () => { release(); });
    await waitFor(() => expect(api.getUserInfoAsync).toHaveBeenCalledTimes(2));
  });

  it('a load queued before new keys were saved is sent with the new keys', async () => {
    let release: () => void = () => undefined;
    // the first load answers funding at once, then keeps going with the other sections
    api.getUserInfoAsync.mockImplementationOnce((_k, _s, _c, _d, _sections, onSection: OnSection) => {
      onSection('funding', new AccountInfo());
      return new Promise<void>((r) => { release = r; });
    });
    const storage = device();
    const { result, rerender } = render(storage, { key: 'old-key', secret: 'old-secret' });
    await waitFor(() => expect(api.getUserInfoAsync).toHaveBeenCalledTimes(1));

    api.getUserInfoAsync.mockImplementation(answering());
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 120_000);
    try {
      let queued: Promise<void> = Promise.resolve();
      act(() => { queued = result.current.refreshBinance(['funding']); });   // queued behind the first
      rerender({ key: 'new-key', secret: 'new-secret' });
      await act(async () => { release(); await queued; });
      const second = api.getUserInfoAsync.mock.calls[1];
      expect([second[0], second[1]]).toEqual(['new-key', 'new-secret']);
    } finally {
      vi.restoreAllMocks();
    }
  });
});

describe('Binance in the demo', () => {
  it('one sample portfolio per demo session: polls, refreshes and the market list arriving keep it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval'] });
    try {
      // a first visit: the market list isn't saved yet and arrives while the demo is open
      const storage = device(undefined, false);
      let marketList: (r: unknown) => void = () => undefined;
      api.fetchBinanceCurrencies.mockReturnValue(new Promise((r) => { marketList = r; }));
      const { result, rerender } = renderHook(({ demo }) => {
        const tracker = useRefreshTracker();
        return { tracker, ...useBinanceLoader(demo, false, storage, storage, false, null, null, tracker) };
      }, { initialProps: { demo: true } });
      await act(async () => { await vi.advanceTimersByTimeAsync(100); });
      const first = result.current.binanceUserData?.account?.balances?.map((a) => a.id);
      expect(first?.length).toBeGreaterThan(0);

      await act(async () => { marketList(ApiResponse.success(200, markets)); });
      expect(result.current.binanceCurrencies).not.toBeNull();
      await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60_000); });           // polls
      await act(async () => {
        const refreshing = result.current.refreshBinance();
        await vi.advanceTimersByTimeAsync(1_000);
        await refreshing;
      });
      rerender({ demo: true });
      expect(result.current.binanceUserData?.account?.balances?.map((a) => a.id)).toEqual(first);
      expect(api.getUserInfoAsync).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('nothing demo is generated outside a demo session', async () => {
    const storage = device();
    const { result } = renderHook(() => {
      const tracker = useRefreshTracker();
      return { tracker, ...useBinanceLoader(false, false, storage, storage, false, null, null, tracker) };
    });
    await act(async () => { await Promise.resolve(); });
    expect(result.current.binanceUserData).toBeNull();
  });
});


describe('Binance market list', () => {
  const at = (fetchedAt: number | null): StorageFactory => {
    const storage = new InMemoryStorage();
    if (fetchedAt !== null) {
      storage.setItem('binanceCurrencies', JSON.stringify({ BTC: { symbol: 'BTC', precision: 8 } }));
      storage.setItem('binanceCurrenciesFetchedAt', JSON.stringify(fetchedAt));
    }
    const [repo, nullable] = StorageRepositoryFactory(storage);
    return { createStorage: repo, createStorageNullable: nullable };
  };
  const loader = (storage: StorageFactory) => renderHook(({ open }) => {
    const tracker = useRefreshTracker();
    return useBinanceLoader(false, false, storage, storage, false, null, null, tracker, open);
  }, { initialProps: { open: false } });
  const settle = () => act(async () => { await Promise.resolve(); });

  it('loads at once when none is saved', async () => {
    const { result } = loader(at(null));
    await waitFor(() => expect(result.current.binanceCurrenciesLoaded).toBe(true));
    expect(api.fetchBinanceCurrencies).toHaveBeenCalledTimes(1);
  });

  it('one that did not come is asked again by its retry, not each time the page renders', async () => {
    api.fetchBinanceCurrencies.mockResolvedValue(ApiResponse.fail(500, 'down'));
    const { rerender } = loader(at(null));
    await waitFor(() => expect(api.fetchBinanceCurrencies).toHaveBeenCalledTimes(1));
    await settle();
    for (let i = 0; i < 3; i++) { rerender({ open: false }); await settle(); }
    expect(api.fetchBinanceCurrencies).toHaveBeenCalledTimes(1);
  });

  it('uses one saved today, without loading it again', async () => {
    const { result, rerender } = loader(at(Date.now() - 3_600_000));
    expect(result.current.binanceCurrenciesLoaded).toBe(true);
    rerender({ open: true });
    await settle();
    expect(api.fetchBinanceCurrencies).not.toHaveBeenCalled();
  });

  it('loads it again a day later in a session that never ends (with the price polling)', async () => {
    vi.useFakeTimers();
    try {
      const { rerender } = loader(at(Date.now() - 23 * 3_600_000));
      rerender({ open: true });
      await act(async () => { await vi.advanceTimersByTimeAsync(30 * 60_000); });
      expect(api.fetchBinanceCurrencies).not.toHaveBeenCalled();
      await act(async () => { await vi.advanceTimersByTimeAsync(60 * 60_000); });
      expect(api.fetchBinanceCurrencies).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the list it has when the reply has hardly any coins', async () => {
    api.fetchBinanceCurrencies.mockResolvedValue(ApiResponse.success(200, { BTC: { symbol: 'BTC', precision: 8 } }));
    const { result } = loader(at(null));
    await waitFor(() => expect(api.fetchBinanceCurrencies).toHaveBeenCalled());
    await settle();
    expect(result.current.binanceCurrencies).toBeNull();
    expect(result.current.binanceCurrenciesLoaded).toBe(false);
  });

  it('loads it again when a held coin is missing from it (a newer listing)', async () => {
    const storage = new InMemoryStorage();
    storage.setItem('binanceCurrencies', JSON.stringify({ BTC: { symbol: 'BTC', precision: 8 } }));
    storage.setItem('binanceCurrenciesFetchedAt', JSON.stringify(Date.now() - 2 * 3_600_000));
    storage.setItem('binanceUserData', JSON.stringify(new AccountInfo(undefined, [], [], [], [], [coin('binance_funding_NEW', 'NEW')])));
    const [repo, nullable] = StorageRepositoryFactory(storage);
    const { rerender } = loader({ createStorage: repo, createStorageNullable: nullable });
    await settle();
    expect(api.fetchBinanceCurrencies).not.toHaveBeenCalled(); // locked: later
    rerender({ open: true });
    await waitFor(() => expect(api.fetchBinanceCurrencies).toHaveBeenCalledTimes(1));
  });

  it("a demo's sample balances do not ask for the list", async () => {
    const storage = new InMemoryStorage();
    storage.setItem('binanceCurrencies', JSON.stringify({ BTC: { symbol: 'BTC', precision: 8 } }));
    storage.setItem('binanceCurrenciesFetchedAt', JSON.stringify(Date.now() - 2 * 3_600_000));
    storage.setItem('binanceUserData', JSON.stringify(new AccountInfo(undefined, [], [], [], [], [coin('binance_funding_NEW', 'NEW')])));
    const [repo, nullable] = StorageRepositoryFactory(storage);
    const factory = { createStorage: repo, createStorageNullable: nullable };
    renderHook(() => useBinanceLoader(true, false, factory, factory, false, null, null, useRefreshTracker(), true));
    await settle();
    expect(api.fetchBinanceCurrencies).not.toHaveBeenCalled();
    expect(storage.getItem('binanceUnlisted')).toBe('[]');
  });

  it('a refresh click also loads a day-old list', async () => {
    const { result } = loader(at(Date.now() - 2 * 24 * 3_600_000));
    await act(async () => { await result.current.refreshBinancePrices(); });
    expect(api.fetchBinanceCurrencies).toHaveBeenCalledTimes(1);
  });

  it('loads an older one again only once the wallet is open', async () => {
    const { result, rerender } = loader(at(Date.now() - 2 * 24 * 3_600_000));
    expect(result.current.binanceCurrenciesLoaded).toBe(true); // the saved one serves meanwhile
    await settle();
    expect(api.fetchBinanceCurrencies).not.toHaveBeenCalled();
    rerender({ open: true });
    await waitFor(() => expect(api.fetchBinanceCurrencies).toHaveBeenCalledTimes(1));
  });
});

describe('Binance switched on', () => {
  const held = (key: string) => [coin(`binance_SPOT_${key}`, key)];
  /** the loader of a wallet whose switch and keys the test changes */
  const loader = () => renderHook(({ on, key }: { on: boolean; key: string }) => {
    const tracker = useRefreshTracker();
    return { tracker, ...useBinanceLoader(false, true, dev, dev, on, key, 's', tracker) };
  }, { initialProps: { on: false, key: 'A' } });
  let dev: StorageFactory;
  beforeEach(() => { dev = device(); });
  const sectionsAsked = () => api.getUserInfoAsync.mock.calls.map((c) => [c[0], [...c[4]].length]);

  it('asks for the spot account alone, and for the rest as soon as it is on', async () => {
    api.getUserInfoAsync.mockImplementation(answering());
    const { result, rerender } = loader();
    await act(async () => { await Promise.resolve(); });
    expect(api.getUserInfoAsync).not.toHaveBeenCalled();
    const answer = await act(async () => result.current.connectBinance({ key: 'A', secret: 's' }));
    expect(api.getUserInfoAsync.mock.calls.map((c) => [...c[4]])).toEqual([['spot']]);
    expect(result.current.binanceUserData).toBeNull(); // (nothing lands until it is taken)
    act(() => { if ('take' in answer) answer.take(); });
    rerender({ on: true, key: 'A' });
    await waitFor(() => expect(result.current.binanceUserData?.funding).toHaveLength(1));
    const rest = [...api.getUserInfoAsync.mock.calls[1][4]];
    expect(rest).toHaveLength(9);
    expect(rest).not.toContain('spot');
    expect(api.getUserInfoAsync).toHaveBeenCalledTimes(2);
  });

  it('tells keys turned down from no answer', async () => {
    const { result } = loader();
    const connect = (key: string) => act(() => result.current.connectBinance({ key, secret: 's' }));
    const failing = (e: unknown) => async (...a: unknown[]) => { (a[5] as OnSection)('spot', new AccountInfo(), e); };
    api.getUserInfoAsync.mockImplementationOnce(failing(Object.assign(new Error('Invalid API-key'), { code: -2015 })));
    expect(await connect('A')).toEqual({ refused: 'rejected' });
    api.getUserInfoAsync.mockImplementationOnce(failing(new TypeError('Failed to fetch')));
    expect(await connect('A')).toEqual({ refused: 'no-answer' });
    const clock = Object.assign(new Error('Timestamp for this request is outside of the recvWindow.'), { code: -1021 });
    api.getUserInfoAsync.mockImplementationOnce(failing(clock));
    expect(await connect('A')).toEqual({ refused: 'clock' });
    api.getUserInfoAsync.mockClear();
    expect(await connect('••••')).toEqual({ refused: 'letters' });
    expect(api.getUserInfoAsync).not.toHaveBeenCalled();
    // (it passes once the clock is right)
    expect([binanceFailKind('spot', clock), binanceFailKind('funding', clock)]).toEqual(['retry', 'retry']);
  });

  it('on, with the time of this device turned down, keeps that as the reason', async () => {
    api.getUserInfoAsync.mockImplementation(async (...a: unknown[]) => {
      (a[4] as Set<BinanceSection>).forEach((section) => (a[5] as OnSection)(section, new AccountInfo(), { code: -1021, message: 'Timestamp' }));
    });
    const { result, rerender } = loader();
    rerender({ on: true, key: 'A' });
    await waitFor(() => expect(stateOf(result.current.tracker.current(), 'binance/spot').error).toMatchObject({ kind: 'retry', why: 'clock' }));
  });

  it('balances asked with the keys it had before do not land, and the new ones\' are asked for', async () => {
    // a load with keys A is on its way…
    let finish = () => undefined as void;
    api.getUserInfoAsync.mockImplementationOnce((_k: string, _s: string, _c: unknown, _d: unknown, sections: Set<BinanceSection>, onSection: OnSection) =>
      new Promise<void>((done) => { finish = () => {
        const info = { ...new AccountInfo(), funding: held('OLD') } as AccountInfo;
        sections.forEach((section) => onSection(section, info));
        done();
      }; }));
    const { result, rerender } = loader();
    rerender({ on: true, key: 'A' });
    await waitFor(() => expect(api.getUserInfoAsync).toHaveBeenCalledTimes(1));
    // …when it is switched off, given keys B and switched on again
    api.getUserInfoAsync.mockImplementation(answering());
    rerender({ on: false, key: 'A' });
    act(() => result.current.setBinanceUserData(null));
    rerender({ on: false, key: 'B' });
    await act(async () => { const a = await result.current.connectBinance({ key: 'B', secret: 's' }); if ('take' in a) a.take(); });
    rerender({ on: true, key: 'B' });
    await act(async () => { finish(); });
    await waitFor(() => expect(result.current.binanceUserData?.funding?.map((a) => a.currency)).toEqual(['NEW']));
    expect(sectionsAsked()).toEqual([['A', 10], ['B', 1], ['B', 9]]);
  });

  it('a section that fails then is left to its retry, not asked again at once', async () => {
    api.getUserInfoAsync.mockImplementation(answering(['funding']));
    const { result, rerender } = loader();
    await act(async () => { const a = await result.current.connectBinance({ key: 'A', secret: 's' }); if ('take' in a) a.take(); });
    rerender({ on: true, key: 'A' });
    await waitFor(() => expect(stateOf(result.current.tracker.current(), 'binance/funding').error).not.toBeNull());
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(sectionsAsked()).toEqual([['A', 1], ['A', 9]]);
  });
});

describe('Binance keys turned down while it is on', () => {
  const DIRECT = ['futuresUsdM', 'futuresCoinM'];
  const refused = Object.assign(new Error('Invalid API-key'), { code: -2015, status: 401 });
  const noNetwork = new TypeError('Failed to fetch');
  let now = 0;
  let spot: unknown;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval'] }); // (the polls are made by hand)
    now = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    spot = refused;
    api.getUserInfoAsync.mockImplementation(async (...a: unknown[]) => {
      (a[4] as Set<BinanceSection>).forEach((section) =>
        (a[5] as OnSection)(section, new AccountInfo(), DIRECT.includes(section) ? undefined : spot));
    });
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  /** on, its first load done; `poll`: the sections asked for a minute (or so) later */
  const start = async () => {
    const view = render(device());
    await act(async () => { await Promise.resolve(); });
    const poll = async (after = 61_000) => {
      api.getUserInfoAsync.mockClear();
      now += after;
      await act(async () => { view.result.current.loadBinanceUserData(); await Promise.resolve(); });
      return api.getUserInfoAsync.mock.calls.flatMap((c) => [...c[4]] as string[]);
    };
    return { ...view, poll };
  };
  /** …turned down three times in a row */
  const waiting = async () => {
    const view = await start();
    expect(await view.poll()).toContain('spot');
    expect(await view.poll()).toContain('spot');
    expect(await view.poll()).toEqual(DIRECT);
    return view;
  };

  it('are asked with every half an hour after three refusals; the futures, asked from here, go on', async () => {
    const { poll } = await waiting();
    expect(await poll(20 * 60_000)).toEqual(DIRECT);
    expect(await poll(10 * 60_000)).toHaveLength(10);
    expect(await poll()).toEqual(DIRECT);
  });

  it('others given meanwhile are asked with at the next poll', async () => {
    const { poll, rerender } = await waiting();
    rerender({ key: 'new-key', secret: 'test-secret' });
    expect(await poll()).toContain('spot');
    expect(api.getUserInfoAsync.mock.calls[0][0]).toBe('new-key');
    expect(await poll()).toContain('spot'); // (counted anew)
  });

  it('are asked with at once by hand, and when the wallet is opened anew; ones that work again are asked as ever', async () => {
    const { poll, result } = await waiting();
    act(() => result.current.tracker.reset());
    expect(await poll(1_000)).toContain('spot');
    expect(await poll()).toEqual(DIRECT);
    api.getUserInfoAsync.mockClear();
    spot = undefined;
    await act(async () => { await result.current.refreshBinance(['spot']); });
    expect(api.getUserInfoAsync).toHaveBeenCalledTimes(1);
    expect(await poll()).toContain('spot');
    spot = refused;
    expect(await poll()).toContain('spot');
    expect(await poll()).toContain('spot');
  });

  it('no answer never makes them wait', async () => {
    spot = noNetwork;
    const { poll, result } = await start();
    for (let i = 0; i < 5; i++) expect(await poll()).toContain('spot');
    spot = refused;
    expect(await poll()).toContain('spot');
    expect(await poll()).toContain('spot');
    expect(await poll()).toContain('spot');
    expect(await poll()).toEqual(DIRECT);
    // (waiting already, and asked by hand with no network: it is known of them no longer)
    spot = noNetwork;
    await act(async () => { await result.current.refreshBinance(['spot']); });
    expect(await poll()).toContain('spot');
  });
});
