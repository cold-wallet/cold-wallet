import { act, renderHook, waitFor } from '@testing-library/react';
import axios from 'axios';
import ChainAddressLoader, { chainAssetId, withRead } from './ChainAddressLoader';
import useRefreshTracker from '../../refresh/useRefreshTracker';
import { stateOf } from '../../refresh/refreshState';
import { chainScope } from '../../refresh/scopeKeys';
import UserData, { TrackedAddress } from '../../domain/UserData';
import StorageRepositoryFactory from '../../../web/storage/StorageRepositoryFactory';
import InMemoryStorage from '../../../web/storage/InMemoryStorage';
import CoinGeckoCurrencyResponse from '../coingecko/CoinGeckoCurrencyResponse';
import { addressSourceKey } from '../metamask/walletAddresses';
import type { ChainBalance } from './readChains';

const TRON = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const USDT_TRON = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const TON = 'UQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_p0p';
const directory = {
  USDT: { id: 'tether', symbol: 'usdt', name: 'Tether', platforms: { tron: USDT_TRON } },
} as unknown as { [symbol: string]: CoinGeckoCurrencyResponse };

const trx = (value: string, address = TRON): ChainBalance =>
  ({ network: 'tron', address, symbol: 'TRX', decimals: 6, value, formatted: String(Number(value) / 1e6) });
const usdt = (value: string): ChainBalance =>
  ({ network: 'tron', address: TRON, symbol: 'USDT', decimals: 6, value, formatted: String(Number(value) / 1e6), token: USDT_TRON });

describe('what is read of an address, put in place of what was kept', () => {
  it('is its coin and its tokens as they are now; an empty one goes', () => {
    expect(withRead([trx('1'), usdt('5')], { balances: [trx('2'), usdt('0')], missed: [] }, true)).toEqual([trx('2')]);
  });

  it('keeps the tokens kept when they couldn\'t be told (no coin directory)', () => {
    expect(withRead([trx('1'), usdt('5')], { balances: [trx('2')], missed: [] }, false)).toEqual([trx('2'), usdt('5')]);
  });

  it('keeps a token missed this time as it was', () => {
    expect(withRead([trx('1'), usdt('5')], { balances: [trx('2')], missed: [USDT_TRON] }, true)).toEqual([trx('2'), usdt('5')]);
    expect(withRead(undefined, { balances: [trx('2')], missed: [USDT_TRON] }, true)).toEqual([trx('2')]);
  });
});

function open(addresses: TrackedAddress[], { demo = false, coins = directory as typeof directory | null } = {}) {
  const storage = new InMemoryStorage();
  const [repo, nullable] = StorageRepositoryFactory(storage);
  const user = new UserData('u1');
  user.settings.addresses = addresses;
  const hook = renderHook(({ list }) => {
    const tracker = useRefreshTracker();
    return { tracker, ...ChainAddressLoader(demo, !demo, null, list, { createStorage: repo, createStorageNullable: nullable }, user, tracker) };
  }, { initialProps: { list: coins } });
  return { ...hook, storage };
}

describe('a Tron address of the wallet\'s', () => {
  beforeEach(() => {
    vi.spyOn(axios, 'get').mockImplementation(async () => ({
      data: { success: true, data: [{ balance: 2_500_000, trc20: [{ [USDT_TRON]: '1000000' }] }] },
    }));
    vi.spyOn(axios, 'post').mockImplementation(async () => ({ data: { constant_result: ['6'.padStart(64, '0')] } }));
  });
  afterEach(() => vi.restoreAllMocks());

  it('is read as the wallet opens: its holdings, named and on Tron, its source read', async () => {
    const { result } = open([{ network: 'tron', address: TRON, name: 'Main', addedAt: 1 }]);
    const key = addressSourceKey(TRON);
    expect(result.current.chainAwaitedOf(key)).toEqual({ done: 0, total: 0, reading: { network: 'Tron' } });
    await waitFor(() => expect(result.current.chainAssets).toHaveLength(2), { timeout: 5000 });
    const [coin, token] = result.current.chainAssets;
    expect([coin.id, coin.currency, coin.amount, coin.address, coin.addressName, coin.chainId]).toEqual(
      [chainAssetId(trx('0')), 'TRX', '2.5', TRON, 'Main', 728126428]);
    expect([token.currency, token.amount]).toEqual(['USDT', '1']);
    expect(result.current.chainAddressRead(TRON)).toBe(true);
    expect(result.current.chainAwaitedOf(key)).toBeNull();
    expect(result.current.isChainSource(key)).toBe(true);
    expect(result.current.chainSources).toEqual([{ key, state: { ready: true, searched: true, tokens: [chainScope(TRON)], asRead: true } }]);
    expect(stateOf(result.current.tracker.current(), chainScope(TRON)).lastSuccessAt).toBeGreaterThan(0);
  });

  it('that doesn\'t answer is tried again; its failure is quiet till asked for by hand', async () => {
    vi.spyOn(axios, 'get').mockImplementation(() => Promise.reject(Object.assign(new Error('x'), { response: { status: 429 } })));
    const { result } = open([{ network: 'tron', address: TRON, addedAt: 1 }]);
    await waitFor(() => expect(stateOf(result.current.tracker.current(), chainScope(TRON)).error).toBeTruthy(), { timeout: 5000 });
    expect(stateOf(result.current.tracker.current(), chainScope(TRON)).error).toMatchObject({ kind: 'retry', quiet: true });
    await act(async () => { await result.current.refreshChains(addressSourceKey(TRON)); });
    const error = stateOf(result.current.tracker.current(), chainScope(TRON)).error;
    expect(error).toMatchObject({ kind: 'retry', message: 'TronGrid has too many requests from your network just now' });
    expect(error?.quiet).toBeFalsy();
    // (never read: said where it would show, with when it is asked again)
    expect(result.current.chainAwaitedOf(addressSourceKey(TRON))).toEqual({ done: 0, total: 0, reading: {
      network: 'Tron', failed: 'TronGrid has too many requests from your network just now', retryAt: expect.any(Number) } });
  });

  it('read before the coin directory came is read again once it does, its tokens with it', async () => {
    const { result, rerender } = open([{ network: 'tron', address: TRON, addedAt: 1 }], { coins: null });
    await waitFor(() => expect(result.current.chainAddressRead(TRON)).toBe(true), { timeout: 5000 });
    expect(result.current.chainAssets.map((a) => a.currency)).toEqual(['TRX']);
    // (what it holds isn't all known yet: no point of the history takes it as it is)
    expect(result.current.chainSources[0].state.ready).toBe(false);
    rerender({ list: directory });
    // (its token's decimals asked a moment after the account: see DECIMALS_GAP_MS)
    await waitFor(() => expect(result.current.chainAssets.map((a) => a.currency)).toEqual(['TRX', 'USDT']), { timeout: 5000 });
    expect(result.current.chainSources[0].state.ready).toBe(true);
  });

  it('whose token\'s decimals don\'t come shows the rest, and is asked again', async () => {
    vi.spyOn(axios, 'post').mockImplementation(() => Promise.reject(Object.assign(new Error('x'), { response: { status: 429 } })));
    const { result } = open([{ network: 'tron', address: TRON, addedAt: 1 }]);
    await waitFor(() => expect(result.current.chainAddressRead(TRON)).toBe(true), { timeout: 5000 });
    expect(result.current.chainAssets.map((a) => a.currency)).toEqual(['TRX']);
    expect(stateOf(result.current.tracker.current(), chainScope(TRON)).error).toMatchObject({ kind: 'retry', quiet: true });
    expect(result.current.chainSources[0].state.ready).toBe(false);
  });

  it('taken off the wallet takes what was read with it', async () => {
    const { result } = open([{ network: 'tron', address: TRON, addedAt: 1 }]);
    await waitFor(() => expect(result.current.chainAssets).toHaveLength(2), { timeout: 5000 });
    act(() => result.current.forgetChainAddress(TRON));
    expect(result.current.chainAddressRead(TRON)).toBe(false);
  });
});

describe('the demo\'s Tron and TON addresses', () => {
  afterEach(() => vi.restoreAllMocks());

  it('hold a sample, the same all session, and ask nothing', async () => {
    const get = vi.spyOn(axios, 'get');
    const { result, rerender } = open([{ network: 'tron', address: TRON, addedAt: 0 }, { network: 'ton', address: TON, addedAt: 0 }], { demo: true });
    const ids = result.current.chainAssets.map((a) => a.id);
    expect(ids).toContain(chainAssetId({ network: 'tron', symbol: 'TRX', address: TRON }));
    expect(ids).toContain(chainAssetId({ network: 'ton', symbol: 'TON', address: TON }));
    rerender({ list: directory });
    expect(result.current.chainAssets.map((a) => a.id)).toEqual(ids);
    await act(async () => { await result.current.refreshChains(); });
    expect(get).not.toHaveBeenCalled();
  });
});
