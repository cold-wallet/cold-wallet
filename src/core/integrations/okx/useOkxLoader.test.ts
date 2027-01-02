import { act, renderHook, waitFor } from '@testing-library/react';
import useOkxLoader from './useOkxLoader';
import { accountDetails, OkxAccount } from './okxApiClient';
import useRefreshTracker from '../../refresh/useRefreshTracker';
import { stateOf } from '../../refresh/refreshState';
import { OKX_EARN, OKX_FUNDING, OKX_ONCHAIN, OKX_SPOT, okxCoinScope } from '../../refresh/scopeKeys';
import StorageFactory from '../../domain/StorageFactory';
import StorageRepositoryFactory from '../../../web/storage/StorageRepositoryFactory';
import InMemoryStorage from '../../../web/storage/InMemoryStorage';
import ApiResponse from '../../domain/ApiResponse';
import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import { expectLogs } from '../../../testLogs';

expectLogs(/^Error fetching currencies from okx: /, /^could not connect OKX: /, /^failed to load okx\/(spot|sub|earn) from OKX: /);

const { api } = vi.hoisted(() => ({
  api: { fetchPrices: vi.fn(), fetchCurrencies: vi.fn(), fetchSpotBalances: vi.fn(), fetchSubAccountBalances: vi.fn(),
    fetchFundingBalances: vi.fn(), fetchEarnBalances: vi.fn(), fetchOnchainBalances: vi.fn() },
}));
vi.mock('./okxApiClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./okxApiClient')>();
  return { ...actual, default: api };
});

const coin = (type: string, currency: string, amount = '1') =>
  new AssetDTO(`okx_${type}_${currency}`, currency, amount, `${currency} ${type} OKX`, 8, AssetType.crypto, false, false, true);
const amounts = (account: OkxAccount | null) =>
  Object.fromEntries((account?.spotAccountBalances || []).map((a) => [a.currency, a.amount]));
const device = (saved?: OkxAccount): StorageFactory => {
  const storage = new InMemoryStorage();
  storage.setItem('okxCurrencies', JSON.stringify({ BTC: { symbol: 'BTC', precision: 8 } }));
  if (saved) storage.setItem('okxUserData', JSON.stringify(saved));
  const [repo, nullable] = StorageRepositoryFactory(storage);
  return { createStorage: repo, createStorageNullable: nullable };
};

function render(storage: StorageFactory) {
  return renderHook(() => {
    const tracker = useRefreshTracker();
    return { tracker, ...useOkxLoader(false, true, storage, storage, true, 'test-key', 'test-secret', 'test-pass', null, tracker) };
  });
}

beforeEach(() => {
  api.fetchPrices.mockReset().mockResolvedValue(ApiResponse.success(200, {}));
  api.fetchCurrencies.mockReset().mockResolvedValue(ApiResponse.success(200, { BTC: { symbol: 'BTC', precision: 8 } }));
  api.fetchSpotBalances.mockReset();
  api.fetchSubAccountBalances.mockReset();
  api.fetchFundingBalances.mockReset().mockResolvedValue([]);
  api.fetchEarnBalances.mockReset().mockResolvedValue([]);
  api.fetchOnchainBalances.mockReset().mockResolvedValue([]);
});

describe('OKX refresh', () => {
  it('one coin refreshes on its own: only that coin changes, and a coin sold out goes', async () => {
    api.fetchSpotBalances.mockResolvedValueOnce([coin('spot', 'BTC'), coin('spot', 'ETH')]);
    const { result } = render(device());
    await waitFor(() => expect(amounts(result.current.okxUserData)).toEqual({ BTC: '1', ETH: '1' }));

    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 15_000);
    try {
      api.fetchSpotBalances.mockResolvedValueOnce([coin('spot', 'BTC', '2')]);
      await act(async () => { await result.current.refreshOkx([okxCoinScope('BTC')]); });
      expect(api.fetchSpotBalances).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), 'BTC');
      expect(amounts(result.current.okxUserData)).toEqual({ BTC: '2', ETH: '1' });

      api.fetchSpotBalances.mockResolvedValueOnce([]);
      await act(async () => { await result.current.refreshOkx([okxCoinScope('ETH')]); });
      expect(amounts(result.current.okxUserData)).toEqual({ BTC: '2' });
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('an answer without the account keeps the balances shown and is retried', async () => {
    api.fetchSpotBalances.mockRejectedValueOnce(new Error('OKX answered without the trading account balances'));
    const { result } = render(device(new OkxAccount([coin('spot', 'BTC')])));
    await waitFor(() => expect(stateOf(result.current.tracker.current(), 'okx/spot').error).not.toBeNull());
    expect(amounts(result.current.okxUserData)).toEqual({ BTC: '1' });
    expect(stateOf(result.current.tracker.current(), 'okx/spot').error?.kind).toBe('retry');
  });
});

describe('OKX balance answers', () => {
  it('an account holding nothing is empty; an answer without the account is an error', () => {
    expect(accountDetails([{ details: [] }], 'trading account')).toEqual([]);
    expect(() => accountDetails([], 'trading account')).toThrow(/without the trading account/);
    expect(() => accountDetails(undefined, 'sub-account')).toThrow(/without the sub-account/);
  });
});

describe('OKX market list', () => {
  it('one that did not come is asked again by its retry, not each time the page renders', async () => {
    api.fetchCurrencies.mockResolvedValue(ApiResponse.fail(500, 'down'));
    const storage = new InMemoryStorage();
    const [repo, nullable] = StorageRepositoryFactory(storage);
    const dev: StorageFactory = { createStorage: repo, createStorageNullable: nullable };
    const { rerender } = renderHook(() => {
      const tracker = useRefreshTracker();
      return useOkxLoader(false, false, dev, dev, false, null, null, null, null, tracker);
    });
    await waitFor(() => expect(api.fetchCurrencies).toHaveBeenCalledTimes(1));
    await act(async () => { await Promise.resolve(); });
    for (let i = 0; i < 3; i++) { rerender(); await act(async () => { await Promise.resolve(); }); }
    expect(api.fetchCurrencies).toHaveBeenCalledTimes(1);
  });
});

describe('OKX switched on', () => {
  const keys = { key: 'k', secret: 's', pass: ' p ', sub: '' };
  const loader = () => {
    const dev = device();
    return renderHook(({ on, key, sub }: { on: boolean; key: string; sub: string | null }) => {
      const tracker = useRefreshTracker();
      return { tracker, ...useOkxLoader(false, true, dev, dev, on, key, 's', ' p ', sub, tracker) };
    }, { initialProps: { on: false, key: 'k', sub: null as string | null } });
  };
  const apiError = (code: string) => ({ code, msg: 'no' });

  it('asks the trading account with the pass-phrase as typed, then the sub-account once it is on', async () => {
    api.fetchSpotBalances.mockResolvedValue([coin('spot', 'BTC')]);
    api.fetchSubAccountBalances.mockResolvedValue([coin('sub', 'ETH')]);
    const { result, rerender } = loader();
    rerender({ on: false, key: 'k', sub: 'mine' });
    await act(async () => { const a = await result.current.connectOkx({ ...keys, sub: 'mine' }); if ('take' in a) a.take(); });
    expect(api.fetchSpotBalances.mock.calls[0][0]).toEqual({ apiKey: 'k', apiSecret: 's', apiPass: ' p ' });
    expect(api.fetchSubAccountBalances).not.toHaveBeenCalled();
    rerender({ on: true, key: 'k', sub: 'mine' });
    await waitFor(() => expect(result.current.okxUserData?.subAccountBalances).toHaveLength(1));
    expect(api.fetchSpotBalances).toHaveBeenCalledTimes(1);
  });

  it('a failure that comes once it is off, or has other keys, is not said of it', async () => {
    const spot = (r: { current: { tracker: ReturnType<typeof useRefreshTracker> } }) => stateOf(r.current.tracker.current(), 'okx/spot');
    for (const next of [{ on: false, key: 'k', sub: null }, { on: false, key: 'k2', sub: null }]) {
      let fail: (e: unknown) => void = () => undefined;
      api.fetchSpotBalances.mockReset().mockReturnValueOnce(new Promise((_, r) => { fail = r; }));
      const { result, rerender, unmount } = loader();
      rerender({ on: true, key: 'k', sub: null });
      await waitFor(() => expect(api.fetchSpotBalances).toHaveBeenCalledTimes(1));
      rerender(next);
      await act(async () => fail(apiError('50111')));
      expect([spot(result).error, spot(result).running]).toEqual([null, 0]);
      unmount();
    }
  });

  it('on, with one of its two accounts not given, says which; with neither, that the keys are turned down', async () => {
    const error = (r: ReturnType<typeof loader>['result'], part: string) => stateOf(r.current.tracker.current(), `okx/${part}`).error;
    const start = async (spot: string | null, sub: string | null) => {
      api.fetchSpotBalances.mockReset().mockImplementation(() => (spot ? Promise.reject(apiError(spot)) : Promise.resolve([coin('spot', 'BTC')])));
      api.fetchSubAccountBalances.mockReset().mockImplementation(() => (sub ? Promise.reject(apiError(sub)) : Promise.resolve([coin('sub', 'ETH')])));
      const { result, rerender, unmount } = loader();
      rerender({ on: true, key: 'k', sub: 'mine' });
      await waitFor(() => expect(api.fetchSubAccountBalances).toHaveBeenCalled());
      await act(async () => { await Promise.resolve(); });
      const said = ['spot', 'sub'].map((p) => { const e = error(result, p); return e && [e.kind, !!e.quiet, e.why]; });
      unmount();
      return said;
    };
    expect(await start(null, '51000')).toEqual([null, ['unavailable', false, 'no-sub']]);
    expect(await start('50120', null)).toEqual([['fatal', true, 'only-sub'], null]);
    expect(await start('50111', '50111')).toEqual([['fatal', false, undefined], ['unavailable', false, undefined]]);
    expect((await start('50102', '50102'))[0]).toEqual(['retry', false, 'clock']);
  });

  it('goes on with the sub-account alone, where the trading account is closed to the key', async () => {
    api.fetchSpotBalances.mockRejectedValue(apiError('50120'));
    api.fetchSubAccountBalances.mockResolvedValue([coin('sub', 'ETH')]);
    const { result } = loader();
    const connect = (k: typeof keys) => act(() => result.current.connectOkx(k));
    expect(await connect(keys)).toEqual({ refused: 'rejected' });
    expect(await connect({ ...keys, sub: 'mine' })).toHaveProperty('take');
    api.fetchSubAccountBalances.mockRejectedValue(apiError('50120'));
    expect(await connect({ ...keys, sub: 'mine' })).toEqual({ refused: 'rejected' });
    api.fetchSpotBalances.mockRejectedValue(apiError('50102'));
    expect(await connect({ ...keys, sub: 'mine' })).toEqual({ refused: 'clock' });
    api.fetchSpotBalances.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await connect({ ...keys, sub: 'mine' })).toEqual({ refused: 'no-answer' });
    api.fetchSpotBalances.mockClear();
    expect(await connect({ ...keys, pass: 'пароль' })).toEqual({ refused: 'letters' });
    expect(await connect({ ...keys, key: '••••' })).toEqual({ refused: 'letters' });
    expect(api.fetchSpotBalances).not.toHaveBeenCalled();
  });

  it('balances asked with the keys it had before do not land', async () => {
    let answer: (a: AssetDTO[]) => void = () => undefined;
    api.fetchSpotBalances.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    const { result, rerender } = loader();
    rerender({ on: true, key: 'k', sub: null });
    await waitFor(() => expect(api.fetchSpotBalances).toHaveBeenCalledTimes(1));
    rerender({ on: false, key: 'k2', sub: null });
    api.fetchSpotBalances.mockResolvedValue([coin('spot', 'NEW')]);
    await act(async () => { const a = await result.current.connectOkx({ ...keys, key: 'k2' }); if ('take' in a) a.take(); });
    rerender({ on: true, key: 'k2', sub: null });
    await act(async () => { answer([coin('spot', 'OLD')]); });
    expect(amounts(result.current.okxUserData)).toEqual({ NEW: '1' });
  });

  it('reads the funding account and earn once it is on, earn every 5 minutes; one these keys may not read is quiet and takes nothing from the rest', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      api.fetchSpotBalances.mockResolvedValue([coin('spot', 'BTC')]);
      api.fetchFundingBalances.mockResolvedValue([coin('funding', 'USDT', '50')]);
      api.fetchEarnBalances.mockResolvedValue([coin('earn', 'USDT', '200')]);
      api.fetchOnchainBalances.mockResolvedValue([coin('onchain', 'DOT', '2')]);
      const { result, rerender } = loader();
      await act(async () => { const a = await result.current.connectOkx(keys); if ('take' in a) a.take(); });
      rerender({ on: true, key: 'k', sub: null });
      await waitFor(() => expect(result.current.okxUserData?.earnBalances?.map((a) => a.amount)).toEqual(['200']));
      await waitFor(() => expect(OkxAccount.getAllAssets(result.current.okxUserData).map((a) => a.id))
        .toEqual(['okx_spot_BTC', 'okx_funding_USDT', 'okx_earn_USDT', 'okx_onchain_DOT']));
      const calls = () => [api.fetchFundingBalances, api.fetchEarnBalances, api.fetchOnchainBalances].map((f) => f.mock.calls.length);
      expect(calls()).toEqual([1, 1, 1]);
      // a minute on: funding again, earn not yet; five: earn too
      await act(async () => { await vi.advanceTimersByTimeAsync(61_000); });
      expect(calls()).toEqual([2, 1, 1]);
      api.fetchEarnBalances.mockRejectedValue(apiError('50120'));
      await act(async () => { await vi.advanceTimersByTimeAsync(4 * 61_000); });
      expect(api.fetchEarnBalances).toHaveBeenCalledTimes(2);
      const status = result.current.tracker.current();
      expect(stateOf(status, OKX_EARN).error?.kind).toBe('unavailable');
      // (on-chain earn is there as ever)
      expect([OKX_SPOT, OKX_FUNDING, OKX_ONCHAIN].map((k) => stateOf(status, k).error)).toEqual([null, null, null]);
      expect(api.fetchOnchainBalances).toHaveBeenCalledTimes(2);
      expect(result.current.okxUserData?.onchainBalances?.map((a) => a.amount)).toEqual(['2']);
      // (what it held is kept)
      expect(result.current.okxUserData?.earnBalances?.map((a) => a.amount)).toEqual(['200']);
      // not offered: asked again as often as one that loads, not on every tick
      await act(async () => { await vi.advanceTimersByTimeAsync(2 * 61_000); });
      expect(api.fetchEarnBalances).toHaveBeenCalledTimes(2);
      await act(async () => { await vi.advanceTimersByTimeAsync(3 * 61_000); });
      expect(api.fetchEarnBalances).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a sub-account that fails then is not asked again at once', async () => {
    api.fetchSpotBalances.mockResolvedValue([coin('spot', 'BTC')]);
    api.fetchSubAccountBalances.mockRejectedValue(apiError('50120'));
    const { result, rerender } = loader();
    await act(async () => { const a = await result.current.connectOkx({ ...keys, sub: 'mine' }); if ('take' in a) a.take(); });
    rerender({ on: true, key: 'k', sub: 'mine' });
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(api.fetchSubAccountBalances).toHaveBeenCalledTimes(1);
  });
});
