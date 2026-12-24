import { act, renderHook, waitFor } from '@testing-library/react';
import useMetaMaskLoader from './useMetaMaskLoader';
import { applyBalances, balanceRequestFor, BalanceRequest, keptOutsideSearch, withoutUncheckable } from './balanceRequests';
import { stateOf } from '../../refresh/refreshState';
import { headerView } from '../../refresh/describe';
import { addressScope } from '../../refresh/scopeKeys';
import useRefreshTracker from '../../refresh/useRefreshTracker';
import inMemoryStorageFactory from '../../../web/storage/InMemoryStorageFactory';
import UserData from '../../domain/UserData';
import BinanceCurrencyResponse from '../binance/BinanceCurrencyResponse';
import { AddressBalanceResult, MetaMaskAccount } from './MetaMaskWallet';
import CoinGeckoCurrencyResponse from '../coingecko/CoinGeckoCurrencyResponse';
import { CoinGeckoTokenIndex } from '../coingecko/tokenIndex';
import StorageRepositoryFactory from '../../../web/storage/StorageRepositoryFactory';
import InMemoryStorage from '../../../web/storage/InMemoryStorage';
import ApiResponse from '../../domain/ApiResponse';
import { coinGeckoFailed, coinGeckoPausedFor } from '../coingecko/gate';
import { addressSourceKey } from './walletAddresses';
import useWalletCache from '../../../web/storage/walletCache';
import { newCacheKey } from '../../utils/cacheKey';
import { HttpRequestError } from 'viem';

/** a holding's refresh scope, of an address of its own (MetaMask isn't on the device in these tests) */
const ownScope = (id: string) => addressScope(addressSourceKey(id.slice(id.lastIndexOf(' ') + 1)), id);
/** what the history is told of an address's own source (none: it isn't one) */
const sourceOf = (loaded: { addressSources: { key: string; state: unknown }[] }, address: string) =>
  loaded.addressSources.find((s) => s.key === addressSourceKey(address))?.state as
    { ready: boolean; searched: boolean; tokens: string[]; unchecked?: string[]; asRead?: boolean } | undefined;

vi.mock('../../../wagmiConfig', () => ({ wagmiConfig: () => ({}) }));
const { chain, prices } = vi.hoisted(() => ({
  chain: { readContracts: vi.fn(), getPublicClient: vi.fn() },
  prices: { fetchUsdPricesById: vi.fn() },
}));
vi.mock('@wagmi/core', () => ({ readContracts: chain.readContracts, getPublicClient: chain.getPublicClient }));
/** a client of Ethereum's alone: the other chains' own coins don't answer (most tests are of ETH) */
const onEthereum = (client: object) => (_config: unknown, { chainId }: { chainId: number }) => (chainId === 1 ? client : null);
vi.mock('../coingecko/apiClient', () => ({ default: prices }));

const WALLET = '0x000000000000000000000000000000000000beef' as const;
const POL_CONTRACT = '0x0000000000000000000000000000000000001010' as const;
const OLD_WETH = '0x00000000000000000000000000000000000000aa' as const;
const balance = (symbol: string, chainId: number, amount: string, token?: `0x${string}`): AddressBalanceResult =>
  ({ chainId, address: WALLET, decimals: 18, formatted: amount, symbol, value: amount, token });
const account = (...balances: AddressBalanceResult[]): MetaMaskAccount => {
  const acc: MetaMaskAccount = {};
  balances.forEach((b) => { ((acc[b.address] ||= {})[b.symbol] ||= {})[b.chainId] = b; });
  return acc;
};
const symbols = (acc: MetaMaskAccount | null) =>
  acc ? Object.values(acc).flatMap((bySymbol) => Object.entries(bySymbol).flatMap(([s, byChain]) => Object.keys(byChain).map((c) => `${s}@${c}`))).sort() : null;

// today's coin list: POL owns the Polygon contract MATIC used to have; WETH lists Ethereum only
const coinList = {
  POL: { id: 'polygon-ecosystem-token', symbol: 'pol', name: 'POL', platforms: { 'polygon-pos': POL_CONTRACT } },
  MATIC: { id: 'matic-network', symbol: 'matic', name: 'Polygon', platforms: {} },
  WETH: { id: 'weth', symbol: 'weth', name: 'WETH', platforms: { ethereum: '0x00000000000000000000000000000000000000bb' } },
} as unknown as { [symbol: string]: CoinGeckoCurrencyResponse };
// WETH on Polygon is a coin of its own on CoinGecko, left out of the list above
const POLYGON_WETH = '0x00000000000000000000000000000000000000cc' as const;
const leftOut: CoinGeckoTokenIndex = { 137: { WETH: [[POLYGON_WETH, 'polygon-pos-bridged-weth-polygon-pos']] } };
// a coin of its own that took the ETH symbol on Ethereum
const ETH_NAMESAKE = '0x00000000000000000000000000000000000000dd' as const;
// wrapped xDAI: CoinGecko gives it as its xDAI coin's contract on Gnosis
const WXDAI = '0xe91d153e0b41518a2ce8dd3d7944fa863463a97d' as const;
const searched: BalanceRequest[] = [
  { address: WALLET, chainId: 1, symbol: 'ETH' },
  { address: WALLET, chainId: 137, symbol: 'POL', token: POL_CONTRACT },
  { address: WALLET, chainId: 1, symbol: 'WETH', token: '0x00000000000000000000000000000000000000bb' },
];

describe('re-checking a stored MetaMask balance', () => {
  it('uses the contract saved with it, even when the coin list no longer names it there', () => {
    expect(balanceRequestFor(balance('WETH', 137, '0.01', OLD_WETH), coinList))
      .toEqual({ address: WALLET, chainId: 137, symbol: 'WETH', token: OLD_WETH });
  });

  it('falls back to the coin list for balances saved without a contract, and gives up when it has none', () => {
    expect(balanceRequestFor(balance('POL', 137, '95.78'), coinList)?.token).toBe(POL_CONTRACT);
    expect(balanceRequestFor(balance('MATIC', 137, '95.8'), coinList)).toBeNull();
    expect(balanceRequestFor(balance('ETH', 1, '1.5'), coinList)).toEqual({ address: WALLET, chainId: 1, symbol: 'ETH' });
  });

  it('then looks among the coins the list leaves out, naming the coin so it can be judged', () => {
    expect(balanceRequestFor(balance('WETH', 137, '0.01'), coinList, leftOut))
      .toEqual({ address: WALLET, chainId: 137, symbol: 'WETH', token: POLYGON_WETH, coinId: 'polygon-pos-bridged-weth-polygon-pos' });
  });

  it('keeps ETH on Ethereum the chain\'s own coin, whatever token took its symbol', () => {
    const named: CoinGeckoTokenIndex = { 1: { ETH: [[ETH_NAMESAKE, 'the-infinite-garden']] } };
    expect(balanceRequestFor(balance('ETH', 1, '1.5'), coinList, named)).toEqual({ address: WALLET, chainId: 1, symbol: 'ETH' });
  });

  it('reads every chain\'s own coin as such, and a contract kept under its symbol before (WXDAI as XDAI) too', () => {
    expect(balanceRequestFor(balance('BNB', 56, '2'), coinList)).toEqual({ address: WALLET, chainId: 56, symbol: 'BNB' });
    expect(balanceRequestFor(balance('ETH', 8453, '0.3'), coinList)).toEqual({ address: WALLET, chainId: 8453, symbol: 'ETH' });
    expect(balanceRequestFor(balance('XDAI', 100, '7', WXDAI), coinList)).toEqual({ address: WALLET, chainId: 100, symbol: 'XDAI' });
    expect(balanceRequestFor(balance('WXDAI', 100, '7', WXDAI), coinList))
      .toEqual({ address: WALLET, chainId: 100, symbol: 'WXDAI', token: WXDAI });
    // POL on Polygon is read through its contract
    expect(balanceRequestFor(balance('POL', 137, '1', POL_CONTRACT), coinList)?.token).toBe(POL_CONTRACT);
  });

  it('gives up on a balance saved without a contract when several left-out coins share its symbol there', () => {
    const two: CoinGeckoTokenIndex = { 137: { WETH: [[POLYGON_WETH, 'a'], [OLD_WETH, 'b']] } };
    expect(balanceRequestFor(balance('WETH', 137, '0.01'), coinList, two)).toBeNull();
  });

  // the symbol's coin is another one than when the balance was found (each symbol's coin is the one worth the most)
  it('judges a saved contract the directory now leaves out as such', () => {
    expect(balanceRequestFor(balance('WETH', 137, '0.01', POLYGON_WETH), coinList, leftOut))
      .toEqual({ address: WALLET, chainId: 137, symbol: 'WETH', token: POLYGON_WETH, coinId: 'polygon-pos-bridged-weth-polygon-pos' });
  });

  it('does not count a saved contract as the symbol\'s coin when that coin has another contract there', () => {
    expect(balanceRequestFor(balance('WETH', 1, '0.01', OLD_WETH), coinList))
      .toEqual({ address: WALLET, chainId: 1, symbol: 'WETH', token: OLD_WETH, otherCoin: true });
    // (the symbol's own contract, in any case of letters: as it is)
    expect(balanceRequestFor(balance('WETH', 1, '0.01', '0x00000000000000000000000000000000000000BB' as `0x${string}`), coinList))
      .toEqual({ address: WALLET, chainId: 1, symbol: 'WETH', token: '0x00000000000000000000000000000000000000BB' });
    // (nor a contract searched under a symbol of its own)
    const wxdai = { WXDAI: { id: 'wrapped-xdai', symbol: 'wxdai', name: 'WXDAI', platforms: { xdai: '0x00000000000000000000000000000000000000ff' } } } as unknown as typeof coinList;
    expect(balanceRequestFor(balance('WXDAI', 100, '7', WXDAI), wxdai)).toEqual({ address: WALLET, chainId: 100, symbol: 'WXDAI', token: WXDAI });
  });
});

describe('cleaning up after a complete token search', () => {
  it('drops a balance found under an older coin list that nothing can check any more (the MATIC double)', () => {
    const data = account(balance('ETH', 1, '1.5'), balance('POL', 137, '95.78'), balance('MATIC', 137, '95.8'), balance('WETH', 137, '0.01'));
    expect(symbols(withoutUncheckable(data, searched, coinList))).toEqual(['ETH@1', 'POL@137']);
  });

  it('keeps a balance it can check among the coins the list leaves out (WETH on Polygon)', () => {
    const data = account(balance('ETH', 1, '1.5'), balance('MATIC', 137, '95.8'), balance('WETH', 137, '0.01'));
    expect(symbols(withoutUncheckable(data, searched, coinList, leftOut))).toEqual(['ETH@1', 'WETH@137']);
  });

  it('keeps a balance whose contract was saved, though the search no longer covers it', () => {
    const data = account(balance('ETH', 1, '1.5'), balance('WETH', 137, '0.01', OLD_WETH));
    expect(withoutUncheckable(data, searched, coinList)).toBeNull();
  });

  it('changes nothing when every balance is covered', () => {
    expect(withoutUncheckable(account(balance('ETH', 1, '1.5'), balance('POL', 137, '95.78')), searched, coinList)).toBeNull();
  });
});

describe('applying a batch of answers', () => {
  const COPY_B = '0x00000000000000000000000000000000000000ee' as const;
  it.each([
    [balance('WETH', 137, '0.3', COPY_B), balance('WETH', 137, '0', OLD_WETH)],
    [balance('WETH', 137, '0', OLD_WETH), balance('WETH', 137, '0.3', COPY_B)],
  ])('moves a row to the copy the wallet now holds when the old copy answers zero (%#)', (...answers) => {
    const acc = account(balance('WETH', 137, '0.3', OLD_WETH));
    expect(applyBalances(acc, answers)).toBe(true);
    expect(acc[WALLET].WETH[137].token).toBe(COPY_B);
  });

  it('keeps a row whose own contract did not answer', () => {
    const acc = account(balance('WETH', 137, '0.3', OLD_WETH));
    expect(applyBalances(acc, [null, balance('WETH', 137, '0.5', '0x00000000000000000000000000000000000000ee')])).toBe(false);
    expect(acc[WALLET].WETH[137].formatted).toBe('0.3');
  });
});

describe('re-checking what the search no longer covers', () => {
  it('asks again for balances kept by their saved contract, not for ones it covers or can only look up', () => {
    const data = account(balance('ETH', 1, '1.5'), balance('POL', 137, '95.78', POL_CONTRACT), balance('WETH', 137, '0.01', OLD_WETH), balance('MATIC', 137, '95.8'));
    expect(keptOutsideSearch(data, searched)).toEqual([{ address: WALLET, chainId: 137, symbol: 'WETH', token: OLD_WETH }]);
  });

  it('asks again for a balance kept by its contract when the search asks another contract under its symbol', () => {
    const data = account(balance('WETH', 137, '0.2', OLD_WETH));
    const withCopy = [...searched, { address: WALLET, chainId: 137, symbol: 'WETH', token: POLYGON_WETH, coinId: 'polygon-pos-bridged-weth-polygon-pos' }];
    expect(keptOutsideSearch(data, withCopy)).toEqual([{ address: WALLET, chainId: 137, symbol: 'WETH', token: OLD_WETH }]);
  });

  it('leaves a contract kept under a chain\'s own coin\'s symbol to the search, which reads the coin into that row', () => {
    expect(keptOutsideSearch(account(balance('XDAI', 100, '7', WXDAI)), searched)).toEqual([]);
  });

  it('judges them, or doesn\'t count them, when the symbol\'s coin is another one now', () => {
    const data = account(balance('WETH', 137, '0.2', POLYGON_WETH), balance('WETH', 1, '0.3', OLD_WETH));
    expect(keptOutsideSearch(data, [], coinList, leftOut)).toEqual([
      { address: WALLET, chainId: 1, symbol: 'WETH', token: OLD_WETH, otherCoin: true },
      { address: WALLET, chainId: 137, symbol: 'WETH', token: POLYGON_WETH, coinId: 'polygon-pos-bridged-weth-polygon-pos' },
    ]);
  });
});

describe('MetaMask in the demo', () => {
  it('one sample set of tokens per demo session: the market lists arriving keep it', async () => {
    const user = new UserData('demo');
    user.settings.metaMask.enabled = true; // (as the demo's wallet has it)
    const { result, rerender } = renderHook(({ binance, coins }) => {
      const tracker = useRefreshTracker();
      return useMetaMaskLoader(true, false, binance, coins, null, inMemoryStorageFactory, user, tracker);
    }, { initialProps: { binance: null as { [s: string]: BinanceCurrencyResponse } | null, coins: null as typeof coinList | null } });
    await act(async () => { await Promise.resolve(); });
    const first = result.current.metaMaskAssets.map((a) => a.id);
    expect(first.length).toBeGreaterThan(0);

    rerender({ binance: { BTC: { symbol: 'BTC', precision: 8 } as unknown as BinanceCurrencyResponse }, coins: null });
    rerender({ binance: { BTC: { symbol: 'BTC', precision: 8 } as unknown as BinanceCurrencyResponse }, coins: coinList });
    expect(result.current.metaMaskAssets.map((a) => a.id)).toEqual(first);
  });

  it('switched off, its samples go; on again, they are back', async () => {
    const wallet = (enabled: boolean) => {
      const user = new UserData('demo');
      user.settings.metaMask = { ...user.settings.metaMask, enabled };
      return user;
    };
    const { result, rerender } = renderHook(({ user }) =>
      useMetaMaskLoader(true, false, null, null, null, inMemoryStorageFactory, user, useRefreshTracker()), { initialProps: { user: wallet(true) } });
    await act(async () => { await Promise.resolve(); });
    const samples = result.current.metaMaskAssets.map((a) => a.id);
    expect(samples.length).toBeGreaterThan(0);
    rerender({ user: wallet(false) });
    expect(result.current.metaMaskAssets).toEqual([]);
    rerender({ user: wallet(true) });
    expect(result.current.metaMaskAssets.map((a) => a.id)).toEqual(samples);
  });

  it('never asks the MetaMask extension anything on the demo page', async () => {
    const request = vi.fn(async () => ['0x000000000000000000000000000000000000beef']);
    const on = vi.fn();
    (window as unknown as { ethereum: unknown }).ethereum = { isMetaMask: true, request, on, removeListener: () => undefined };
    try {
      const { result } = renderHook(() => {
        const tracker = useRefreshTracker();
        return useMetaMaskLoader(true, false, null, null, null, inMemoryStorageFactory, new UserData('demo'), tracker, false);
      });
      await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
      await act(async () => { await result.current.connectWallet('metamask'); });
      expect(request).not.toHaveBeenCalled();
      expect(on).not.toHaveBeenCalled();
      expect(result.current.walletsHere).toEqual([]);
    } finally {
      delete (window as unknown as { ethereum?: unknown }).ethereum;
    }
  });
});


describe('a stored balance of a coin the list leaves out', () => {
  const binance = { WETH: { symbol: 'WETH', precision: 8 } as unknown as BinanceCurrencyResponse };
  // WETH on Polygon, saved by a version that kept no contract
  function open(tokens: CoinGeckoTokenIndex | null = leftOut) {
    const storage = new InMemoryStorage();
    storage.setItem('metamaskUserData', JSON.stringify(account(balance('WETH', 137, '0.005'))));
    const [repo, nullable] = StorageRepositoryFactory(storage);
    const user = new UserData('u1');
    user.settings.metaMask.enabled = true;
    user.settings.addresses = [{ network: 'evm', address: WALLET, addedAt: 0 }];
    return renderHook(() => {
      const tracker = useRefreshTracker();
      return { tracker, ...useMetaMaskLoader(false, true, binance, coinList, tokens,
        { createStorage: repo, createStorageNullable: nullable }, user, tracker) };
    });
  }
  beforeEach(() => {
    chain.getPublicClient.mockReset().mockReturnValue(null);
    chain.readContracts.mockReset()
      .mockResolvedValueOnce([{ status: 'success', result: 10n ** 16n }])  // balanceOf: 0.01
      .mockResolvedValueOnce([{ status: 'success', result: 18 }]);         // decimals
    prices.fetchUsdPricesById.mockReset();
  });

  it('refreshes on its own and counts as WETH when it is priced like WETH', async () => {
    prices.fetchUsdPricesById.mockResolvedValue(ApiResponse.success(200, { weth: 3000, 'polygon-pos-bridged-weth-polygon-pos': 2996 }));
    const { result } = open();
    const [asset] = result.current.metaMaskAssets;
    expect(result.current.metaMaskRefreshable(asset.id)).toBe(true);
    await act(async () => { await result.current.refreshMetaMaskAsset(asset.id); });
    await waitFor(() => expect(result.current.metaMaskAssets.map((a) => a.amount)).toEqual(['0.01']));
    expect(chain.readContracts.mock.calls[0][1].contracts[0].address).toBe(POLYGON_WETH);
  });

  it('is told to the history as one that can not be read again while those coins are not here', () => {
    const asset = open().result.current.metaMaskAssets[0];
    expect(sourceOf(open().result.current, asset.address ?? '')).toMatchObject({ tokens: [ownScope(asset.id)], unchecked: [] });
    expect(sourceOf(open(null).result.current, asset.address ?? '')).toMatchObject({ tokens: [], unchecked: [asset.id] });
  });

  it('is not counted as WETH when its price says it is another coin', async () => {
    prices.fetchUsdPricesById.mockResolvedValue(ApiResponse.success(200, { weth: 3000, 'polygon-pos-bridged-weth-polygon-pos': 0.4 }));
    const { result } = open();
    await act(async () => { await result.current.refreshMetaMaskAsset(result.current.metaMaskAssets[0].id); });
    await waitFor(() => expect(result.current.metaMaskAssets).toEqual([]));
  });

  it('keeps its last amount while its price could not be checked, and says so', async () => {
    prices.fetchUsdPricesById.mockResolvedValue(ApiResponse.fail(429, 'Too many requests'));
    const { result } = open();
    const id = result.current.metaMaskAssets[0].id;
    await act(async () => { await result.current.refreshMetaMaskAsset(id); });
    expect(result.current.metaMaskAssets.map((a) => a.amount)).toEqual(['0.005']);
    expect(stateOf(result.current.tracker.current(), ownScope(id)).error)
      .toMatchObject({ kind: 'retry', message: 'The price check for this token did not go through' });
  });

  it('keeps CoinGecko waiting a minute when its price check failed, and doesn\'t ask while it waits', async () => {
    prices.fetchUsdPricesById.mockResolvedValue(ApiResponse.fail(429, 'Too many requests'));
    const { result } = open();
    const id = result.current.metaMaskAssets[0].id;
    await act(async () => { await result.current.refreshMetaMaskAsset(id); });
    // (the held coins' prices and the exchange rates wait too)
    expect(coinGeckoPausedFor()).toBeGreaterThan(0);

    // asked again while CoinGecko waits after a failure of any request to it: not asked
    chain.readContracts.mockReset()
      .mockResolvedValueOnce([{ status: 'success', result: 10n ** 16n }])
      .mockResolvedValueOnce([{ status: 'success', result: 18 }]);
    prices.fetchUsdPricesById.mockClear();
    coinGeckoFailed();
    await act(async () => { await result.current.refreshMetaMaskAsset(id); });
    expect(prices.fetchUsdPricesById).not.toHaveBeenCalled();
    expect(result.current.metaMaskAssets.map((a) => a.amount)).toEqual(['0.005']);
  });

  it('stays as it was, settled and not retried, when the familiar coin has no price to compare with', async () => {
    prices.fetchUsdPricesById.mockResolvedValue(ApiResponse.success(200, { 'polygon-pos-bridged-weth-polygon-pos': 2996 }));
    const { result } = open();
    const id = result.current.metaMaskAssets[0].id;
    await act(async () => { await result.current.refreshMetaMaskAsset(id); });
    expect(result.current.metaMaskAssets.map((a) => a.amount)).toEqual(['0.005']);
    expect(stateOf(result.current.tracker.current(), ownScope(id)).error?.kind).toBe('unavailable');
    expect(prices.fetchUsdPricesById).toHaveBeenCalledTimes(1);
  });
});

describe('a stored balance when the symbol\'s coin is another one now', () => {
  const binance = { WETH: { symbol: 'WETH', precision: 8 } as unknown as BinanceCurrencyResponse };
  function open(saved: AddressBalanceResult, coins: typeof coinList) {
    const storage = new InMemoryStorage();
    storage.setItem('metamaskUserData', JSON.stringify(account(saved)));
    const [repo, nullable] = StorageRepositoryFactory(storage);
    const user = new UserData('u1');
    user.settings.metaMask.enabled = true;
    user.settings.addresses = [{ network: 'evm', address: WALLET, addedAt: 0 }];
    return renderHook(({ coins }) => {
      const tracker = useRefreshTracker();
      return { tracker, ...useMetaMaskLoader(false, true, binance, coins, leftOut,
        { createStorage: repo, createStorageNullable: nullable }, user, tracker) };
    }, { initialProps: { coins } });
  }
  const held = () => {
    chain.readContracts.mockReset()
      .mockResolvedValueOnce([{ status: 'success', result: 10n ** 16n }])  // balanceOf: 0.01
      .mockResolvedValueOnce([{ status: 'success', result: 18 }]);         // decimals
  };
  beforeEach(() => {
    chain.getPublicClient.mockReset().mockReturnValue(null);
    prices.fetchUsdPricesById.mockReset();
  });

  afterEach(() => vi.useRealTimers());

  it('a copy is judged again against the new coin of its symbol, not by what it was judged against before', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    prices.fetchUsdPricesById.mockResolvedValue(ApiResponse.success(200, { weth: 3000, 'polygon-pos-bridged-weth-polygon-pos': 2996, 'new-weth': 1 }));
    held();
    const { result, rerender } = open(balance('WETH', 137, '0.005', POLYGON_WETH), coinList);
    await act(async () => { await result.current.refreshMetaMaskAsset(result.current.metaMaskAssets[0].id); });
    await waitFor(() => expect(result.current.metaMaskAssets.map((a) => a.amount)).toEqual(['0.01']));
    // WETH is another coin now: the copy isn't that one
    rerender({ coins: { ...coinList, WETH: { id: 'new-weth', symbol: 'weth', name: 'New' } } as unknown as typeof coinList });
    held();
    vi.setSystemTime(Date.now() + 5 * 60_000); // (not answered at once as just loaded)
    await act(async () => { await result.current.refreshMetaMaskAsset(result.current.metaMaskAssets[0].id); });
    await waitFor(() => expect(result.current.metaMaskAssets).toEqual([]));
    expect(prices.fetchUsdPricesById).toHaveBeenCalledTimes(2);
  });

  it('a contract of the coin that had the symbol before, where the new one has a contract of its own: not counted', async () => {
    held();
    const { result } = open(balance('WETH', 1, '0.005', OLD_WETH), coinList);
    expect(result.current.metaMaskAssets).toHaveLength(1);
    await act(async () => { await result.current.refreshMetaMaskAsset(result.current.metaMaskAssets[0].id); });
    await waitFor(() => expect(result.current.metaMaskAssets).toEqual([]));
    expect(chain.readContracts.mock.calls[0][1].contracts[0].address).toBe(OLD_WETH);
    expect(prices.fetchUsdPricesById).not.toHaveBeenCalled();
  });
});

describe('the tokens already found', () => {
  const binance = { WETH: { symbol: 'WETH', precision: 8 } as unknown as BinanceCurrencyResponse };
  const pass = async (ms: number) => { for (let t = 0; t < ms; t += 1_000) await act(async () => { await vi.advanceTimersByTimeAsync(1_000); }); };
  // a wallet open without MetaMask at hand; `scan`: what is saved of its token search (as saved before each
  // address had its own); `kept`: its address is kept with it
  function open(scan: object, kept = true) {
    const storage = new InMemoryStorage();
    storage.setItem('metamaskUserData', JSON.stringify(account(balance('WETH', 137, '0.2', OLD_WETH))));
    storage.setItem('metamaskScan', JSON.stringify(scan));
    const [repo, nullable] = StorageRepositoryFactory(storage);
    const user = new UserData('u1');
    user.settings.metaMask.enabled = true;
    if (kept) user.settings.metaMask.accounts = { [WALLET]: {} };
    return renderHook(({ allowed }) => useMetaMaskLoader(false, allowed, binance, coinList, leftOut,
      { createStorage: repo, createStorageNullable: nullable }, user, useRefreshTracker()), { initialProps: { allowed: true } });
  }
  const asked = () => chain.readContracts.mock.calls.filter(([, { contracts }]) => contracts[0].functionName === 'balanceOf').length;
  // its search was done a minute ago: it rests half an hour
  const before = { sig: WALLET, index: 0, completedAt: Date.now() - 60_000, updatedAt: 0 };
  beforeEach(() => {
    vi.useFakeTimers();
    chain.getPublicClient.mockReset().mockReturnValue(null);
    chain.readContracts.mockReset().mockImplementation(async (_config: unknown, { contracts }: { contracts: { functionName: string }[] }) =>
      contracts.map((c) => ({ status: 'success', result: c.functionName === 'decimals' ? 18 : 5n * 10n ** 17n })));
  });
  afterEach(() => { vi.useRealTimers(); });

  it('are read again once the wallet opens, then every 10 minutes, not while it is locked', async () => {
    const { result, rerender } = open(before);
    expect(sourceOf(result.current, WALLET)).toMatchObject({ ready: true, searched: true, tokens: [expect.stringMatching(/^address:0x0+beef\//)] });
    await pass(5_000);
    expect(asked()).toBe(1);
    expect(result.current.metaMaskAssets.map((a) => a.amount)).toEqual(['0.5']);
    await pass(9 * 60_000);
    expect(asked()).toBe(1);
    await pass(2 * 60_000);
    expect(asked()).toBe(2);
    rerender({ allowed: false });
    await pass(20 * 60_000);
    expect(asked()).toBe(2);
  });

  it('a network that does not answer is retried quietly, unless a click asked for it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    chain.readContracts.mockReset().mockRejectedValue(new Error('the node is down'));
    for (const tokens of [[balance('WETH', 137, '0.2', OLD_WETH)], [balance('WETH', 137, '0.2', OLD_WETH), balance('USDC', 137, '5', POL_CONTRACT)]]) {
      const storage = new InMemoryStorage();
      storage.setItem('metamaskUserData', JSON.stringify(account(...tokens)));
      storage.setItem('metamaskScan', JSON.stringify(before));
      const [repo, nullable] = StorageRepositoryFactory(storage);
      const user = new UserData('u1');
      user.settings.metaMask.enabled = true;
      user.settings.addresses = [{ network: 'evm', address: WALLET, addedAt: 0 }];
      const { result } = renderHook(() => {
        const tracker = useRefreshTracker();
        return { tracker, ...useMetaMaskLoader(false, true, binance, coinList, leftOut, { createStorage: repo, createStorageNullable: nullable }, user, tracker) };
      });
      const header = () => headerView(result.current.tracker.current(), Date.now());
      await pass(5_000);
      // (MetaMask isn't on this device: the address is a source of its own)
      const scope = ownScope(result.current.metaMaskAssets[0].id);
      expect(stateOf(result.current.tracker.current(), scope).error).toMatchObject({ kind: 'retry', quiet: true });
      expect(header().tone).toBe('idle');
      await pass(120_000); // its retries stay quiet
      expect(header()).toMatchObject({ tone: 'idle', spinning: false });
      await act(async () => { await result.current.refreshMetaMaskAsset(result.current.metaMaskAssets[0].id); });
      expect(header().tone).toBe('warn');
      const calls = chain.readContracts.mock.calls.length;
      await pass(90_000); // and so do the retries of a click
      expect(chain.readContracts.mock.calls.length).toBeGreaterThan(calls);
      expect(header().tone).toBe('warn');
    }
  });

  it('are left to the search until a whole one was done', async () => {
    const { result } = open({ sig: WALLET, index: 300, completedAt: 0, updatedAt: 0 }, false);
    await pass(10_000);
    expect(asked()).toBe(0);
    // (no address: nothing of it is told to the history)
    expect(result.current.addressSources.some((s) => s.state.searched)).toBe(false);
  });
});

describe('the token search', () => {
  const binance = { ETH: { symbol: 'ETH', precision: 8 } as unknown as BinanceCurrencyResponse, WETH: { symbol: 'WETH', precision: 8 } as unknown as BinanceCurrencyResponse };
  // the chain answers balanceOf from this table (zero for anything else) and 18 decimals
  let held: { [contract: string]: bigint } = {};
  beforeEach(() => {
    held = {};
    (window as unknown as { ethereum: unknown }).ethereum = {
        isMetaMask: true,
      request: async ({ method }: { method: string }) => (method === 'eth_accounts' ? [WALLET] : '0x1'),
      on: () => undefined, removeListener: () => undefined,
    };
    chain.readContracts.mockReset().mockImplementation(async (_config: unknown, { contracts }: { contracts: { address: string, functionName: string }[] }) =>
      contracts.map((c) => ({ status: 'success', result: c.functionName === 'decimals' ? 18 : (held[c.address] ?? 0n) })));
    chain.getPublicClient.mockReset().mockImplementation(onEthereum({ getBalance: async () => 15n * 10n ** 17n }));   // 1.5 ETH
    prices.fetchUsdPricesById.mockReset().mockResolvedValue(ApiResponse.success(200, {}));
  });
  afterEach(() => {
    delete (window as unknown as { ethereum?: unknown }).ethereum;
  });

  function searching(saved: MetaMaskAccount, tokens: CoinGeckoTokenIndex | null,
    lists: { binance: typeof binance | null, coins: typeof coinList | null, read?: boolean } = { binance, coins: coinList },
    scan?: object) {
    const storage = new InMemoryStorage();
    storage.setItem('metamaskUserData', JSON.stringify(saved));
    if (scan) storage.setItem('metamaskScan', JSON.stringify({ [WALLET]: scan }));
    const [repo, nullable] = StorageRepositoryFactory(storage);
    const user = new UserData('u1');
    user.settings.metaMask.enabled = true;
    const view = renderHook(({ coins, read, listed }: { coins: typeof coinList | null, read?: boolean, listed: typeof binance | null }) =>
      useMetaMaskLoader(false, true, listed, coins, tokens,
        { createStorage: repo, createStorageNullable: nullable }, user, useRefreshTracker(), true, undefined, read),
    { initialProps: { coins: lists.coins, read: lists.read, listed: lists.binance } as { coins: typeof coinList | null, read?: boolean, listed: typeof binance | null } });
    const scanNow = () => JSON.parse(storage.getItem('metamaskScan') || '{}')[WALLET];
    const done = () => scanNow()?.completedAt > 0;
    return { ...view, done, scanNow };
  }
  const amounts = (assets: { currency: string, amount: string }[]) => assets.map((a) => `${a.currency} ${a.amount}`).sort();

  it('searches the left-out copies too, and keeps ETH on Ethereum whatever token took its symbol', async () => {
    held = { [POLYGON_WETH]: 10n ** 16n };
    prices.fetchUsdPricesById.mockResolvedValue(ApiResponse.success(200, { weth: 3000, 'polygon-pos-bridged-weth-polygon-pos': 2996 }));
    // an index saved by the first build of this change still names a token for ETH on Ethereum
    const { result, done } = searching(account(balance('ETH', 1, '1.5')),
      { ...leftOut, 1: { ETH: [[ETH_NAMESAKE, 'the-infinite-garden']] } });
    await waitFor(() => expect(done()).toBe(true), { timeout: 5_000 });
    expect(amounts(result.current.metaMaskAssets)).toEqual(['ETH 1.5', 'WETH 0.01']);
    const asked = chain.readContracts.mock.calls.flatMap(([, { contracts }]) => contracts.map((c: { address: string }) => c.address));
    expect(asked).not.toContain(ETH_NAMESAKE);
  });

  // the chains' own coins: 1.5 ETH on Ethereum, 2 BNB, 3 xDAI on Gnosis, none on the others
  const natives: { [chainId: number]: bigint } = { 1: 15n * 10n ** 17n, 56: 2n * 10n ** 18n, 100: 3n * 10n ** 18n };
  const everyChain = () => chain.getPublicClient.mockImplementation((_config: unknown, { chainId }: { chainId: number }) =>
    ({ getBalance: async () => natives[chainId] ?? 0n }));
  // (and a contract named for BNB on its own chain: never read as a token, the coin is read as such)
  const BNB_NAMESAKE = '0x00000000000000000000000000000000000000ee';
  const withXdai = { ...coinList, XDAI: { id: 'xdai', symbol: 'xdai', name: 'XDAI', platforms: { xdai: WXDAI } },
    BNB: { id: 'binancecoin', symbol: 'bnb', name: 'BNB', platforms: { 'binance-smart-chain': BNB_NAMESAKE } } } as unknown as typeof coinList;

  it('reads every chain\'s own coin, and WXDAI under its own symbol beside Gnosis\'s xDAI', async () => {
    everyChain();
    held = { [WXDAI]: 7n * 10n ** 18n };
    // found before each chain's own coin was read: WXDAI, kept as XDAI
    const { result, done } = searching(account(balance('XDAI', 100, '7', WXDAI)), leftOut, { binance, coins: withXdai });
    await waitFor(() => expect(done()).toBe(true), { timeout: 5_000 });
    expect(amounts(result.current.metaMaskAssets)).toEqual(['BNB 2', 'ETH 1.5', 'WXDAI 7', 'XDAI 3']);
    const chains = chain.getPublicClient.mock.calls.map(([, { chainId }]) => chainId);
    expect([...new Set(chains)].sort((a, b) => a - b)).toEqual([1, 10, 25, 56, 100, 130, 250, 8453, 42161, 43114]);
    const asked = chain.readContracts.mock.calls.flatMap(([, { contracts }]) => contracts.map((c: { address: string }) => c.address));
    expect(asked).not.toContain(BNB_NAMESAKE);
    const xdai = result.current.metaMaskAssets.find((a) => a.currency === 'XDAI');
    expect(result.current.metaMaskRefreshable(xdai?.id ?? '')).toBe(true);
  });

  it('without the coin lists, every chain\'s own coin is read at once', async () => {
    everyChain();
    const { result } = searching({}, leftOut, { binance: null, coins: null });
    await waitFor(() => expect(amounts(result.current.metaMaskAssets)).toEqual(['BNB 2', 'ETH 1.5', 'XDAI 3']), { timeout: 5_000 });
    expect(chain.readContracts).not.toHaveBeenCalled();
  });

  it('keeps a balance saved without its contract while the left-out coins are not loaded', async () => {
    const { result, done } = searching(account(balance('WETH', 137, '0.01')), null);
    await waitFor(() => expect(done()).toBe(true), { timeout: 5_000 });
    expect(amounts(result.current.metaMaskAssets)).toContain('WETH 0.01');
  });

  it('leaves a balance found with another contract alone when the copy under its symbol answers zero', async () => {
    held = { [OLD_WETH]: 2n * 10n ** 17n };   // 0.2 WETH, saved with its contract
    const { result, done } = searching(account(balance('WETH', 137, '0.2', OLD_WETH)), leftOut);
    await waitFor(() => expect(done()).toBe(true), { timeout: 5_000 });
    expect(amounts(result.current.metaMaskAssets)).toContain('WETH 0.2');
  });

  // in either order: whichever answer lands last must not undo the other
  it.each([
    [[POLYGON_WETH, 'polygon-pos-bridged-weth-polygon-pos'], [OLD_WETH, 'other-weth']],
    [[OLD_WETH, 'other-weth'], [POLYGON_WETH, 'polygon-pos-bridged-weth-polygon-pos']],
  ] as [`0x${string}`, string][][])('of two copies under one symbol, the empty one does not wipe the balance of the held one (%#)', async (...copies) => {
    held = { [POLYGON_WETH]: 10n ** 16n };
    prices.fetchUsdPricesById.mockResolvedValue(ApiResponse.success(200, { weth: 3000, 'polygon-pos-bridged-weth-polygon-pos': 2996, 'other-weth': 2990 }));
    const { result, done } = searching({}, { 137: { WETH: copies } });
    await waitFor(() => expect(done()).toBe(true), { timeout: 5_000 });
    expect(amounts(result.current.metaMaskAssets)).toContain('WETH 0.01');
  });
  it('without the coin lists: ETH is read at once, the address waits for the rest, and Binance\'s coins aren\'t needed', async () => {
    held = { [POLYGON_WETH]: 10n ** 16n };
    prices.fetchUsdPricesById.mockResolvedValue(ApiResponse.success(200, { weth: 3000, 'polygon-pos-bridged-weth-polygon-pos': 2996 }));
    const { result, rerender, done } = searching({}, leftOut, { binance: null, coins: null });
    await waitFor(() => expect(amounts(result.current.metaMaskAssets)).toEqual(['ETH 1.5']), { timeout: 5_000 });
    expect(chain.readContracts).not.toHaveBeenCalled();
    expect(done()).toBe(false);
    expect(result.current.awaitedSearchOf('metamask')).toEqual({ done: 0, total: 0, waiting: true });
    // the directory comes: the search begins, from its start
    rerender({ coins: coinList, listed: null });
    expect(result.current.awaitedSearchOf('metamask')?.waiting).toBeUndefined();
    await waitFor(() => expect(done()).toBe(true), { timeout: 5_000 });
    expect(amounts(result.current.metaMaskAssets)).toEqual(['ETH 1.5', 'WETH 0.01']);
    expect(result.current.awaitedSearchOf('metamask')).toBeNull();
  });

  // the coin lists of the two tests below: a popular coin of the top list (USDT), and two coins of the long
  // tail that Binance lists, as it does WETH
  const contract = (n: number) => '0x' + n.toString(16).padStart(40, '0');
  const USDT = contract(0x7e), ZZA = contract(0xa1), ZZB = contract(0xb1), WETH = '0x00000000000000000000000000000000000000bb';
  const tailCoins = { ...coinList,
    USDT: { id: 'tether', symbol: 'usdt', name: 'Tether', platforms: { ethereum: USDT } },
    ZZA: { id: 'zza', symbol: 'zza', name: 'ZZA', platforms: { ethereum: ZZA } },
    ZZB: { id: 'zzb', symbol: 'zzb', name: 'ZZB', platforms: { ethereum: ZZB } },
  } as unknown as typeof coinList;
  const listedToo = { ...binance, ZZA: { symbol: 'ZZA', precision: 8 }, ZZB: { symbol: 'ZZB', precision: 8 } } as unknown as typeof binance;
  /** how many tokens an address is searched for, with the coins above */
  const searchLength = async () => {
    const probe = searching({}, leftOut, { binance: null, coins: tailCoins });
    await waitFor(() => expect(probe.result.current.awaitedSearchOf('metamask')?.total).toBeGreaterThan(3));
    const total = probe.result.current.awaitedSearchOf('metamask')?.total ?? 0;
    probe.unmount();
    return total;
  };
  /** the contracts asked for balances since `from` (a count of the calls to the chain) */
  const readSince = (from: number) => new Set(chain.readContracts.mock.calls.slice(from)
    .flatMap(([, { contracts }]) => contracts.filter((c: { functionName: string }) => c.functionName === 'balanceOf')
      .map((c: { address: string }) => c.address)));

  it('Binance\'s coins coming while the search is past its popular tokens: it goes back to the ones that moved up', async () => {
    const length = await searchLength();
    // the last token is next: the search is well past its popular ones
    const last = { index: length - 1, completedAt: 0, updatedAt: Date.now(), tailIndex: length - 1 };
    const same = searching({}, leftOut, { binance: null, coins: tailCoins }, last);
    same.rerender({ coins: tailCoins, listed: null });
    expect(same.scanNow().index).toBe(length - 1);
    // (MetaMask answered which accounts it gives, before it is taken away)
    await waitFor(() => expect(same.result.current.awaitedSearchOf('metamask')).not.toBeNull());
    same.unmount();
    const from = chain.readContracts.mock.calls.length;
    const { result, rerender, done } = searching({}, leftOut, { binance: null, coins: tailCoins }, last);
    rerender({ coins: tailCoins, listed: listedToo });
    await waitFor(() => expect(done()).toBe(true), { timeout: 5_000 });
    // from the end of the popular ones it had searched (USDT): every coin that moved up is read, USDT isn't again
    const read = readSince(from);
    expect([WETH, ZZA, ZZB].filter((c) => !read.has(c))).toEqual([]);
    expect(read.has(USDT)).toBe(false);
    await waitFor(() => expect(result.current.awaitedSearchOf('metamask')).toBeNull());
  }, 10_000);

  it('a batch sent before Binance\'s coins came doesn\'t move the search on past the ones that moved up', async () => {
    const length = await searchLength();
    // the chain answers once told to
    let answer = () => undefined as void;
    let held = true;
    const asked = vi.fn();
    const zeros = (contracts: { functionName: string }[]) => contracts.map((c) => ({ status: 'success', result: c.functionName === 'decimals' ? 18 : 0n }));
    chain.readContracts.mockImplementation(async (_config: unknown, { contracts }: { contracts: { functionName: string }[] }) => {
      asked();
      if (held) await new Promise<void>((r) => { answer = r; });
      return zeros(contracts);
    });
    const last = { index: length - 1, completedAt: 0, updatedAt: Date.now(), tailIndex: length - 1 };
    const { rerender, scanNow, done } = searching({}, leftOut, { binance: null, coins: tailCoins }, last);
    await waitFor(() => expect(asked).toHaveBeenCalled(), { timeout: 5_000 });
    const before = chain.readContracts.mock.calls.length;
    rerender({ coins: tailCoins, listed: listedToo });
    const back = scanNow().index;
    held = false;
    await act(async () => { answer(); await new Promise((r) => setTimeout(r, 0)); });
    expect(scanNow().index).toBe(back);
    expect(scanNow().completedAt).toBe(0);
    // and the search goes on from there: the coins that moved up are read, USDT isn't again
    await waitFor(() => expect(done()).toBe(true), { timeout: 5_000 });
    const read = readSince(before);
    expect([WETH, ZZA, ZZB].filter((c) => !read.has(c))).toEqual([]);
    expect(read.has(USDT)).toBe(false);
  }, 15_000);

  it('reads ETH on its own only once the directory saved here was read, and there was none', async () => {
    const { result, rerender } = searching({}, leftOut, { binance: null, coins: null, read: false });
    // (the address is known: MetaMask gave it)
    await waitFor(() => expect(result.current.awaitedSearchOf('metamask')?.waiting).toBe(true));
    await act(async () => { await new Promise((r) => setTimeout(r, 2_500)); });
    expect(chain.getPublicClient).not.toHaveBeenCalled();
    rerender({ coins: null, read: true, listed: null });
    await waitFor(() => expect(amounts(result.current.metaMaskAssets)).toEqual(['ETH 1.5']), { timeout: 5_000 });
  }, 15_000);

  describe('with a network whose nodes refuse', () => {
    beforeEach(() => { vi.useFakeTimers(); vi.spyOn(console, 'warn').mockImplementation(() => undefined); });
    afterEach(() => vi.useRealTimers());
    const pass = async (ms: number) => {
      for (let t = 0; t < ms; t += 500) await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    };
    const REFUSED = { status: 'failure', error: new HttpRequestError({ url: 'https://node.example', status: 429 }) };
    /** the tokens answered by this (their balances: see `held`) */
    const answering = (answers: (c: { address: string, chainId: number }) => boolean) =>
      chain.readContracts.mockImplementation(async (_config: unknown, { contracts }: { contracts: { address: string, chainId: number, functionName: string }[] }) =>
        contracts.map((c) => (answers(c) ? { status: 'success', result: c.functionName === 'decimals' ? 18 : (held[c.address] ?? 0n) } : REFUSED)));
    const asksOf = (chainId: number) => chain.readContracts.mock.calls
      .filter(([, { contracts }]) => contracts.some((c: { chainId: number }) => c.chainId === chainId)).length;
    const nodesUp = () => chain.getPublicClient.mockImplementation(() => ({ getBalance: async () => 0n }));
    const POL = POL_CONTRACT;

    it('the others are searched, it is asked again later, and only then is the address wholly searched', async () => {
      nodesUp();
      held = { [POL]: 5n * 10n ** 18n, [WETH]: 10n ** 18n };
      let up = false;
      answering((c) => c.chainId !== 137 || up);
      const { result, done, scanNow } = searching({}, {}, { binance, coins: tailCoins });
      await pass(4_000);
      expect(done()).toBe(true);
      expect(amounts(result.current.metaMaskAssets)).toEqual(['WETH 1']);
      expect(result.current.addressRead(WALLET)).toBe(false);
      expect(result.current.noteOf(WALLET)).toMatch(/^Not all tokens on Polygon are checked yet/);
      expect(sourceOf(result.current, WALLET)).toMatchObject({ searched: false, asRead: false });
      expect(scanNow().behind).toMatchObject({ 137: { whole: true } });
      // asked again, less and less often
      await pass(60_000);
      expect(asksOf(137)).toBeGreaterThanOrEqual(3);
      expect(asksOf(137)).toBeLessThanOrEqual(4);
      const others = asksOf(1);
      up = true;
      await pass(90_000);
      expect(amounts(result.current.metaMaskAssets)).toEqual(['POL 5', 'WETH 1']);
      expect(result.current.addressRead(WALLET)).toBe(true);
      expect(result.current.noteOf(WALLET)).toBeNull();
      expect(scanNow().behind).toBeUndefined();
      expect(asksOf(1)).toBe(others); // the other networks weren't asked over again
    });

    it('a token\'s decimals refused: it is found the next time, not a day later', async () => {
      nodesUp();
      held = { [WETH]: 10n ** 18n };
      let refusals = 1;
      chain.readContracts.mockImplementation(async (_config: unknown, { contracts }: { contracts: { address: string, functionName: string }[] }) =>
        contracts.map((c) => (c.functionName !== 'decimals' ? { status: 'success', result: held[c.address] ?? 0n }
          : refusals-- > 0 ? REFUSED : { status: 'success', result: 18 })));
      const { result } = searching({}, {}, { binance, coins: tailCoins });
      await pass(4_000);
      expect(result.current.metaMaskAssets).toEqual([]);
      expect(result.current.addressRead(WALLET)).toBe(false);
      await pass(15_000);
      expect(amounts(result.current.metaMaskAssets)).toEqual(['WETH 1']);
      expect(result.current.addressRead(WALLET)).toBe(true);
    });

    it('a token it never reads, while it reads the rest, is passed by after a few tries', async () => {
      nodesUp();
      held = { [ZZB]: 10n ** 18n };
      answering((c) => c.address !== ZZA);
      const { result, scanNow } = searching({}, {}, { binance, coins: tailCoins });
      await pass(5_000);
      expect(result.current.addressRead(WALLET)).toBe(false);
      expect(amounts(result.current.metaMaskAssets)).toEqual(['ZZB 1']);
      await pass(11 * 60_000);
      expect(scanNow().behind).toBeUndefined();
      expect(result.current.addressRead(WALLET)).toBe(true);
    });

    it('no network answers: it is the connection, and the search stays where it is', async () => {
      chain.getPublicClient.mockImplementation(() => ({ getBalance: async () => { throw new Error('offline'); } }));
      let up = false;
      answering(() => up);
      const { result, scanNow } = searching({}, {}, { binance, coins: tailCoins });
      await pass(30_000);
      expect(scanNow()).toBeUndefined();
      expect(asksOf(1)).toBe(1);
      up = true;
      nodesUp();
      await pass(40_000);
      expect(result.current.addressRead(WALLET)).toBe(true);
    });
  });
});

describe('the addresses kept with the wallet', () => {
  const OTHER = '0x000000000000000000000000000000000000cafe' as const;
  const binance = { ETH: { symbol: 'ETH', precision: 8 } as unknown as BinanceCurrencyResponse };
  let balanceOf: string[] = [];
  beforeEach(() => {
    balanceOf = [];
    chain.readContracts.mockReset().mockImplementation(async (_config: unknown, { contracts }: { contracts: { functionName: string }[] }) =>
      contracts.map((c) => ({ status: 'success', result: c.functionName === 'decimals' ? 18 : 0n })));
    chain.getPublicClient.mockReset().mockImplementation(onEthereum({
      getBalance: async ({ address }: { address: string }) => { balanceOf.push(address); return 15n * 10n ** 17n; },
    }));
    prices.fetchUsdPricesById.mockReset().mockResolvedValue(ApiResponse.success(200, {}));
  });
  afterEach(() => {
    delete (window as unknown as { ethereum?: unknown }).ethereum;
  });

  // MetaMask asked which accounts it gives, as the page opens (before anything is clicked)
  const settledOpening = async (result: { current: { walletsHere: unknown[] } }) => {
    await waitFor(() => expect(result.current.walletsHere.length).toBe(1));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  };

  function opened(accounts: string[], { enabled = true, allowed = true, keep = vi.fn() } = {}) {
    const storage = new InMemoryStorage();
    const [repo, nullable] = StorageRepositoryFactory(storage);
    const user = new UserData('u1');
    user.settings.metaMask.enabled = enabled;
    user.settings.metaMask.accounts = Object.fromEntries(accounts.map((a) => [a, {}]));
    const view = renderHook(() => useMetaMaskLoader(false, allowed, binance, coinList, leftOut,
      { createStorage: repo, createStorageNullable: nullable }, user, useRefreshTracker(), true, keep));
    const scans = () => JSON.parse(storage.getItem('metamaskScan') || '{}');
    return { ...view, scans, keep };
  }

  it('are searched without MetaMask on the device, one after the other', async () => {
    const { result, scans } = opened([WALLET, OTHER]);
    await waitFor(() => expect(scans()[OTHER]?.completedAt).toBeGreaterThan(0), { timeout: 10_000 });
    expect(scans()[WALLET].completedAt).toBeGreaterThan(0);
    // (the tokens found are read again too, once one search is done)
    expect([...new Set(balanceOf)]).toEqual([WALLET, OTHER]);
    expect(result.current.metaMaskAssets.map((a) => a.id).sort())
      .toEqual([`metamask ETH Ethereum ${WALLET}`, `metamask ETH Ethereum ${OTHER}`]);
    expect(sourceOf(result.current, WALLET)?.searched).toBe(true);
    expect(sourceOf(result.current, OTHER)?.searched).toBe(true);
    expect(result.current.metaMaskScan).toBeNull();
  }, 15_000);

  it('taken off and added again while a batch is on its way, an address is searched from its start', async () => {
    const many = Object.fromEntries(Array.from({ length: 400 }, (_, i) => ['T' + i, { id: 't' + i, symbol: 't' + i, name: 'T' + i,
      platforms: { ethereum: '0x' + (i + 4096).toString(16).padStart(40, '0') } }])) as unknown as typeof coinList;
    let batches = 0;
    let answer: (() => void) | undefined;
    chain.readContracts.mockImplementation(async (_config: unknown, { contracts }: { contracts: { functionName: string }[] }) => {
      // (the second batch of the search waits)
      if (contracts[0].functionName === 'balanceOf' && ++batches === 2) await new Promise<void>((r) => { answer = r; });
      return contracts.map((c) => ({ status: 'success', result: c.functionName === 'decimals' ? 18 : 0n }));
    });
    const storage = new InMemoryStorage();
    const [repo, nullable] = StorageRepositoryFactory(storage);
    const holding = (list: string[]) => {
      const user = new UserData('u1');
      user.settings.addresses = list.map((address) => ({ network: 'evm', address, addedAt: 0 }));
      return user;
    };
    const { result, rerender } = renderHook(({ user }) => useMetaMaskLoader(false, true, binance, many, {},
      { createStorage: repo, createStorageNullable: nullable }, user, useRefreshTracker()), { initialProps: { user: holding([WALLET]) } });
    const scan = () => JSON.parse(storage.getItem('metamaskScan') || '{}')[WALLET];
    await waitFor(() => expect(answer).toBeTruthy(), { timeout: 8_000 });
    expect(result.current.metaMaskAssets.map((a) => a.currency)).toEqual(['ETH']);
    act(() => { result.current.forgetMetaMaskAddress(WALLET); });
    rerender({ user: holding([]) });
    rerender({ user: holding([WALLET]) });
    await act(async () => { answer?.(); await new Promise((r) => setTimeout(r, 10)); });
    expect(scan()).toBeUndefined(); // (the late answer is of the search before)
    await waitFor(() => expect(scan()?.completedAt).toBeGreaterThan(0), { timeout: 10_000 });
    expect(result.current.metaMaskAssets.map((a) => a.currency)).toEqual(['ETH']);
  }, 20_000);

  it('a search saved for one address before each had its own goes on where it was', () => {
    const storage = new InMemoryStorage();
    storage.setItem('metamaskScan', JSON.stringify({ sig: WALLET, index: 0, completedAt: Date.now() - 60_000, updatedAt: 0, searched: true }));
    const [repo, nullable] = StorageRepositoryFactory(storage);
    const user = new UserData('u1');
    user.settings.metaMask.enabled = true;
    user.settings.metaMask.accounts = { [WALLET]: {}, [OTHER]: {} };
    const { result } = renderHook(() => useMetaMaskLoader(false, true, binance, coinList, leftOut,
      { createStorage: repo, createStorageNullable: nullable }, user, useRefreshTracker()));
    // the old address rests (its tokens count as searched); the new one is searched from the start
    const scan = result.current.metaMaskScan!;
    expect(scan.done * 2).toBe(scan.total);
    expect(sourceOf(result.current, WALLET)?.searched).toBe(true);
    expect(sourceOf(result.current, OTHER)?.searched).toBe(false);
  });

  describe('counted once each', () => {
    // a balance of each address, kept on this device; MetaMask gives the first one here
    // (`answer`: the accounts MetaMask gives on this visit; `lastGiven`: those it gave on the one before)
    const GONE = '0x00000000000000000000000000000000000000dd';
    // (`open`: the wallet is open, its balances read; locked, they aren't)
    function counted(enabled: boolean, { answer = [WALLET], lastGiven, open = false }: { answer?: string[]; lastGiven?: string[]; open?: boolean } = {}) {
      (window as unknown as { ethereum: unknown }).ethereum = {
        isMetaMask: true,
        request: async ({ method }: { method: string }) => (method === 'eth_accounts' ? answer : '0x1'),
        on: () => undefined, removeListener: () => undefined,
      };
      const storage = new InMemoryStorage();
      storage.setItem('metamaskUserData', JSON.stringify(account(
        balance('ETH', 1, '1.5'), { ...balance('ETH', 1, '2'), address: OTHER },
        // and one of an address no longer on the list (kept from before)
        { ...balance('ETH', 1, '3'), address: GONE })));
      if (lastGiven) storage.setItem('metamaskGiven', JSON.stringify(lastGiven));
      counted.storage = storage;
      const [repo, nullable] = StorageRepositoryFactory(storage);
      const user = new UserData('u1');
      user.settings.metaMask.enabled = enabled;
      // (it is on the list too: added by hand, or kept from MetaMask before)
      user.settings.addresses = [{ network: 'evm', address: WALLET, addedAt: 0 }, { network: 'evm', address: OTHER, name: 'Cold', addedAt: 0 }];
      return renderHook(() => useMetaMaskLoader(false, open, binance, coinList, leftOut,
        { createStorage: repo, createStorageNullable: nullable }, user, useRefreshTracker(), true, vi.fn()));
    }
    counted.storage = new InMemoryStorage();
    const mmOf = (assets: { address?: string; isMetaMaskAsset: boolean }[], address: string) =>
      assets.find((a) => a.address === address)?.isMetaMaskAsset;
    const view = (assets: { id: string; amount: string; isMetaMaskAsset: boolean; address?: string; addressName?: string }[]) =>
      assets.map((a) => [a.id, a.amount, a.isMetaMaskAsset, a.address, a.addressName]).sort();

    it('an address MetaMask gives here is MetaMask\'s, not its own too; the others are their own', async () => {
      const { result } = counted(true);
      await settledOpening(result);
      expect(view(result.current.metaMaskAssets)).toEqual([
        [`metamask ETH Ethereum ${WALLET}`, '1.5', true, WALLET, '0x0000…beef'],
        [`metamask ETH Ethereum ${OTHER}`, '2', false, OTHER, 'Cold'],
      ]);
      // (in the history each address is its own, MetaMask's too: nothing there changes when it is locked)
      expect(result.current.addressSources.map((s) => s.key)).toEqual([`address:${WALLET}`, `address:${OTHER}`]);
      // MetaMask's row shows the refresh state of the address it gives; the other's is its own
      expect(result.current.scopesOf('metamask')).toEqual([`address:${WALLET}`]);
      // its refresh state is the address's, whichever source counts it: it never moves
      expect(result.current.addressSources[0].state.tokens).toEqual([`address:${WALLET}/metamask ETH Ethereum ${WALLET}`]);
      expect(result.current.scopesOf(`address:${OTHER}`)).toEqual([`address:${OTHER}`]);
    });

    it('until MetaMask answers, those it gave last time on this device are its: nothing moves on every open', async () => {
      const { result } = counted(true, { lastGiven: [WALLET] });
      expect(mmOf(result.current.metaMaskAssets, WALLET)).toBe(true);
      await settledOpening(result);
      expect(mmOf(result.current.metaMaskAssets, WALLET)).toBe(true);
      // with nothing kept from before, it is its own until MetaMask says otherwise, and what it says is kept
      const first = counted(true, { open: true });
      expect(mmOf(first.result.current.metaMaskAssets, WALLET)).toBe(false);
      await settledOpening(first.result);
      expect(mmOf(first.result.current.metaMaskAssets, WALLET)).toBe(true);
      expect(first.result.current.walletGiven('metamask')).toEqual([WALLET]);
      expect(JSON.parse(counted.storage.getItem('metamaskGiven') || '[]')).toEqual([WALLET]);
    });

    it('what MetaMask answers while the wallet is locked isn\'t kept', async () => {
      const { result } = counted(true, { answer: [], lastGiven: [WALLET] });
      await settledOpening(result);
      expect(JSON.parse(counted.storage.getItem('metamaskGiven') || '[]')).toEqual([WALLET]);
    });

    it('locked now, the address it gave last time is its own once MetaMask has answered', async () => {
      const { result } = counted(true, { answer: [], lastGiven: [WALLET], open: true });
      expect(mmOf(result.current.metaMaskAssets, WALLET)).toBe(true);
      await settledOpening(result);
      expect(mmOf(result.current.metaMaskAssets, WALLET)).toBe(false);
      expect(JSON.parse(counted.storage.getItem('metamaskGiven') || '[]')).toEqual([]);
    });

    it('MetaMask failing to say which accounts it gives is as none, and what it gives later is followed', async () => {
      const on = vi.fn();
      (window as unknown as { ethereum: unknown }).ethereum = {
        isMetaMask: true,
        request: async () => { throw new Error('busy'); }, on, removeListener: () => undefined,
      };
      const user = new UserData('u1');
      user.settings.metaMask.enabled = true;
      const [repo, nullable] = StorageRepositoryFactory(new InMemoryStorage());
      const { result } = renderHook(() => useMetaMaskLoader(false, false, binance, coinList, leftOut,
        { createStorage: repo, createStorageNullable: nullable }, user, useRefreshTracker(), true, vi.fn()));
      await waitFor(() => expect(on).toHaveBeenCalledWith('accountsChanged', expect.any(Function)));
      expect(result.current.walletGiven('metamask')).toEqual([]);
    });

    it('MetaMask failing before it can be asked, what it gave last time no longer counts, and what it gives later does', async () => {
      const { result } = counted(true, { answer: [], lastGiven: [WALLET], open: true });
      // (asked once it is found, a moment later: it throws, not even a failed request)
      const on = vi.fn();
      Object.assign((window as unknown as { ethereum: object }).ethereum, { request: () => { throw new Error('starting'); }, on });
      await waitFor(() => expect(result.current.walletGiven('metamask')).toEqual([]));
      expect(on).toHaveBeenCalledWith('accountsChanged', expect.any(Function));
      expect(mmOf(result.current.metaMaskAssets, WALLET)).toBe(false);
    });

    it('closed before MetaMask is found, it follows none of its changes: nothing would stop that', async () => {
      const { unmount } = counted(true, { open: true });
      const on = vi.fn();
      const request = vi.fn(async () => []);
      Object.assign((window as unknown as { ethereum: object }).ethereum, { request, on });
      unmount();
      await new Promise((r) => setTimeout(r, 20));
      expect(on).not.toHaveBeenCalled();
      expect(request).not.toHaveBeenCalled();
    });

    it('the balances kept of an address not on the list are neither shown nor read again', async () => {
      const { result } = counted(false);
      await settledOpening(result);
      expect(result.current.metaMaskAssets.map((a) => a.address)).not.toContain(GONE);
      expect(result.current.metaMaskRefreshable(`metamask ETH Ethereum ${GONE}`)).toBe(false);
      expect(result.current.metaMaskRefreshable(`metamask ETH Ethereum ${OTHER}`)).toBe(true);
    });

    it('a refresh of MetaMask reads the balances of the addresses it gives; of another address, that one\'s', async () => {
      const { result } = counted(true, { open: true });
      await settledOpening(result);
      balanceOf = [];
      await act(async () => { await result.current.refreshMetaMask('metamask'); });
      expect([...new Set(balanceOf)]).toEqual([WALLET]);
      balanceOf = [];
      await act(async () => { await result.current.refreshMetaMask(`address:${OTHER}`); });
      expect([...new Set(balanceOf)]).toEqual([OTHER]);
    });

    it('MetaMask off, each is its own, under the same holding as before (its history goes on)', async () => {
      const { result } = counted(false);
      await settledOpening(result);
      expect(view(result.current.metaMaskAssets)).toEqual([
        [`metamask ETH Ethereum ${WALLET}`, '1.5', false, WALLET, '0x0000…beef'],
        [`metamask ETH Ethereum ${OTHER}`, '2', false, OTHER, 'Cold'],
      ]);
      expect(result.current.addressSources.map((s) => s.key)).toEqual([`address:${WALLET}`, `address:${OTHER}`]);
      expect(result.current.scopesOf('metamask')).toEqual([]);
      expect(result.current.addressSources[0].state.tokens).toEqual([`address:${WALLET}/metamask ETH Ethereum ${WALLET}`]);
    });
  });

  it('tell the history what they held when last read, be it nothing, while the coin list isn\'t here', () => {
    const storage = new InMemoryStorage();
    storage.setItem('metamaskUserData', JSON.stringify(account(balance('ETH', 1, '1.5'))));
    const done = { index: 0, completedAt: 1, updatedAt: 1, searched: true };
    storage.setItem('metamaskScan', JSON.stringify({ [WALLET]: done, [OTHER]: done }));
    const [repo, nullable] = StorageRepositoryFactory(storage);
    const user = new UserData('u1');
    const NEW = '0x00000000000000000000000000000000000000ee';
    user.settings.addresses = [WALLET, OTHER, NEW].map((address) => ({ network: 'evm', address, addedAt: 0 }));
    const open = (coins: typeof binance | null) => renderHook(() => useMetaMaskLoader(false, false, coins, null, null,
      { createStorage: repo, createStorageNullable: nullable }, user, useRefreshTracker(), false)).result.current;
    const asRead = (coins: typeof binance | null) => [WALLET, OTHER, NEW].map((a) => sourceOf(open(coins), a)?.asRead);
    // (the last one was never searched)
    expect(asRead(binance)).toEqual([true, true, false]);
    // (without Binance's coins, as where Binance doesn't answer, the balances are shown all the same)
    expect(asRead(null)).toEqual([true, true, false]);
    expect(open(null).metaMaskAssets?.map((a) => [a.currency, a.amount, a.decimalScale])).toEqual([['ETH', '1.5', 8]]);
    // (as Settings is told: one that shows nothing isn't said to hold nothing before it was read)
    expect([WALLET, OTHER, NEW].map(open(null).addressRead)).toEqual([true, true, false]);
  });

  it('take the accounts MetaMask gives this site that the wallet has not kept yet', async () => {
    (window as unknown as { ethereum: unknown }).ethereum = {
        isMetaMask: true,
      request: async ({ method }: { method: string }) => (method === 'eth_accounts' ? [WALLET, OTHER] : '0x1'),
      on: () => undefined, removeListener: () => undefined,
    };
    // kept in another case: the same address
    const { keep } = opened([WALLET.toUpperCase().replace('0X', '0x')]);
    await waitFor(() => expect(keep).toHaveBeenCalledWith([OTHER]));
    expect(keep).toHaveBeenCalledTimes(1);
  });

  it('take none while the wallet is locked', async () => {
    (window as unknown as { ethereum: unknown }).ethereum = {
      isMetaMask: true,
      request: async ({ method }: { method: string }) => (method === 'eth_accounts' ? [OTHER] : '0x1'),
      on: () => undefined, removeListener: () => undefined,
    };
    const { result, keep } = opened([WALLET], { allowed: false });
    await waitFor(() => expect(result.current.walletAccounts.metamask).toEqual([OTHER]));
    expect(keep).not.toHaveBeenCalled();
  });

  it('with MetaMask off, it is found and asked nothing; what it gives isn\'t read', async () => {
    const request = vi.fn(async () => [OTHER]);
    const on = vi.fn();
    (window as unknown as { ethereum: unknown }).ethereum = { isMetaMask: true, request, on, removeListener: () => undefined };
    const { result, scans, keep } = opened([WALLET], { enabled: false });
    await settledOpening(result);
    await waitFor(() => expect(scans()[WALLET]?.completedAt).toBeGreaterThan(0), { timeout: 10_000 });
    expect(request).not.toHaveBeenCalled();
    expect(on).not.toHaveBeenCalled();
    expect(keep).not.toHaveBeenCalled();
    expect([...new Set(balanceOf)]).toEqual([WALLET]);
    expect(result.current.addressSources.map((s) => s.key)).toEqual([`address:${WALLET}`]);
  }, 15_000);

  it('connecting on a device without MetaMask does nothing, and says no account was given', async () => {
    const { result } = opened([WALLET]);
    let connected: string | undefined;
    await act(async () => { connected = await result.current.connectWallet('metamask'); });
    expect(connected).toBe('refused');
  });

  it.each([
    ['gives its accounts', async () => [OTHER], 'given'],
    ['is turned down', async () => { throw Object.assign(new Error('User rejected the request.'), { code: 4001 }); }, 'refused'],
    ['is asking since before', async () => { throw Object.assign(new Error('Already pending'), { code: -32002 }); }, 'asking'],
    ['gives none', async () => [], 'refused'],
  ])('connecting says whether MetaMask gave accounts: when it %s', async (_, accounts, expected) => {
    (window as unknown as { ethereum: unknown }).ethereum = {
        isMetaMask: true,
      request: async ({ method }: { method: string }) =>
        (method === 'eth_requestAccounts' ? accounts() : method === 'eth_accounts' ? [] : '0x1'),
      on: () => undefined, removeListener: () => undefined,
    };
    const { result } = opened([]);
    await settledOpening(result);
    let connected: string | undefined;
    await act(async () => { connected = await result.current.connectWallet('metamask'); });
    expect(connected).toBe(expected);
  });

  it('MetaMask\'s accounts are taken when the network it is on doesn\'t answer (only their balance is asked of it)', async () => {
    (window as unknown as { ethereum: unknown }).ethereum = {
        isMetaMask: true,
      request: async ({ method }: { method: string }) => {
        if (method === 'eth_requestAccounts') return [OTHER];
        if (method === 'eth_accounts') return [];
        throw new Error('the node of this network is down');
      },
      on: () => undefined, removeListener: () => undefined,
    };
    const { result, keep } = opened([]);
    await settledOpening(result);
    let connected: string | undefined;
    await act(async () => { connected = await result.current.connectWallet('metamask'); });
    expect(connected).toBe('given');
    expect(result.current.walletAccounts.metamask).toEqual([OTHER]);
    await waitFor(() => expect(keep).toHaveBeenCalledWith([OTHER]));
  });

  it('connecting doesn\'t wait for the network MetaMask is on (it may not answer at all)', async () => {
    (window as unknown as { ethereum: unknown }).ethereum = {
        isMetaMask: true,
      request: ({ method }: { method: string }) => {
        if (method === 'eth_requestAccounts') return Promise.resolve([OTHER]);
        if (method === 'eth_accounts') return Promise.resolve([]);
        return new Promise(() => undefined); // never answers
      },
      on: () => undefined, removeListener: () => undefined,
    };
    const { result } = opened([]);
    await settledOpening(result);
    let connected: string | undefined;
    await act(async () => { connected = await result.current.connectWallet('metamask'); });
    expect(connected).toBe('given');
    expect(result.current.walletAccounts.metamask).toEqual([OTHER]);
  });

  it('all the tokens are searched again when asked, not waiting for the day to pass', () => {
    const storage = new InMemoryStorage();
    const now = Date.now();
    storage.setItem('metamaskScan', JSON.stringify({ [WALLET]: { index: 0, completedAt: now - 60_000, popularAt: now - 60_000, updatedAt: now - 60_000, searched: true } }));
    const [repo, nullable] = StorageRepositoryFactory(storage);
    const user = new UserData('u1');
    user.settings.metaMask.enabled = true;
    user.settings.metaMask.accounts = { [WALLET]: {} };
    const { result } = renderHook(() => useMetaMaskLoader(false, true, binance, coinList, leftOut,
      { createStorage: repo, createStorageNullable: nullable }, user, useRefreshTracker()));
    expect(result.current.metaMaskScan).toBeNull();
    act(() => result.current.searchAllMetaMaskTokens());
    expect(result.current.metaMaskScan).toMatchObject({ done: 0 });
    // it was searched before: the history still has all its balances
    expect(sourceOf(result.current, WALLET)?.searched).toBe(true);
  });

  it('a refresh finds a token that came since, of the source it was asked for, though the search rests', async () => {
    const storage = new InMemoryStorage();
    const now = Date.now();
    const rested = { index: 0, completedAt: now - 5 * 60_000, popularAt: now - 5 * 60_000, updatedAt: now - 5 * 60_000, searched: true };
    storage.setItem('metamaskScan', JSON.stringify({ [WALLET]: rested, [OTHER]: rested }));
    const [repo, nullable] = StorageRepositoryFactory(storage);
    const user = new UserData('u1');
    user.settings.metaMask.accounts = { [WALLET]: {}, [OTHER]: {} };
    const { result } = renderHook(() => useMetaMaskLoader(false, true, binance, coinList, leftOut,
      { createStorage: repo, createStorageNullable: nullable }, user, useRefreshTracker()));
    expect(result.current.metaMaskAssets).toEqual([]);
    act(() => { void result.current.refreshMetaMask('address:' + OTHER); });
    expect(result.current.searchOfSource('address:' + OTHER)).toMatchObject({ done: 0 });
    expect(result.current.searchOfSource('address:' + WALLET)).toBeNull();
    expect(result.current.metaMaskScan).toBeNull(); // (not a search of all the tokens)
    await waitFor(() => expect(result.current.metaMaskAssets.map((a) => a.id)).toEqual([`metamask ETH Ethereum ${OTHER}`]), { timeout: 10_000 });
    await waitFor(() => expect(result.current.searchOfSource('address:' + OTHER)).toBeNull());
    // asked again at once: searched a moment ago
    act(() => { void result.current.refreshMetaMask(); });
    expect(result.current.searchOfSource('address:' + OTHER)).toBeNull();
    expect(result.current.searchOfSource('address:' + WALLET)).toMatchObject({ done: 0 });
  }, 15_000);

  it('a refresh as the wallet opens, before loading is allowed, is searched for once it is; locked, it changes nothing saved', async () => {
    const storage = new InMemoryStorage();
    const now = Date.now();
    const rested = { index: 0, completedAt: now - 5 * 60_000, popularAt: now - 5 * 60_000, updatedAt: now - 5 * 60_000, searched: true };
    const saved = JSON.stringify({ [WALLET]: rested });
    storage.setItem('metamaskScan', saved);
    const [repo, nullable] = StorageRepositoryFactory(storage);
    const user = new UserData('u1');
    user.settings.metaMask.accounts = { [WALLET]: {} };
    const locked = renderHook(() => useMetaMaskLoader(false, false, binance, coinList, leftOut,
      { createStorage: repo, createStorageNullable: nullable }, new UserData('unauthorized'), useRefreshTracker()));
    act(() => { void locked.result.current.refreshMetaMask(); });
    expect(storage.getItem('metamaskScan')).toBe(saved);
    locked.unmount();
    const { result, rerender } = renderHook(({ allowed }) => useMetaMaskLoader(false, allowed, binance, coinList, leftOut,
      { createStorage: repo, createStorageNullable: nullable }, user, useRefreshTracker()), { initialProps: { allowed: false } });
    act(() => { void result.current.refreshMetaMask(); });
    expect(result.current.metaMaskAssets.length).toBe(0);
    rerender({ allowed: true });
    expect(result.current.awaitedSearchOf('address:' + WALLET)).toMatchObject({ done: 0 });
    await waitFor(() => expect(result.current.metaMaskAssets.length).toBe(1), { timeout: 5000 });
    expect(result.current.awaitedSearchOf('address:' + WALLET)).toBeNull();
  }, 15_000);

  it('a wallet locked while a batch of its search is on its way keeps what it had, and goes on from there', async () => {
    const storage = new InMemoryStorage();
    const key = newCacheKey();
    const user = new UserData('u1');
    user.settings.metaMask.accounts = { [WALLET]: {}, [OTHER]: {} };
    const view = renderHook(({ open }) => {
      const cache = useWalletCache(storage, open ? key : null, open ? 'u1' : 'unauthorized');
      const loader = useMetaMaskLoader(false, open && cache.ready, binance, coinList, leftOut, cache.storage, open ? user : new UserData('unauthorized'), useRefreshTracker());
      return { ready: cache.ready, loader };
    }, { initialProps: { open: true } });
    await waitFor(() => expect(view.result.current.loader.metaMaskAssets).toHaveLength(2), { timeout: 12_000 });
    let answer: () => void = () => undefined;
    const answered = new Promise<void>((r) => { answer = r; });
    let asked = false;
    chain.getPublicClient.mockImplementation(onEthereum({ getBalance: async () => { asked = true; await answered; return 9n * 10n ** 17n; } }));
    act(() => view.result.current.loader.searchAllMetaMaskTokens());
    await waitFor(() => expect(asked).toBe(true), { timeout: 8_000 });
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    const saved = () => [storage.getItem('metamaskUserData'), storage.getItem('metamaskScan')];
    const before = saved();
    expect(before).not.toContain(null);

    view.rerender({ open: false });
    await act(async () => { answer(); await new Promise((r) => setTimeout(r, 50)); });
    expect(saved()).toEqual(before);
    view.rerender({ open: true });
    await waitFor(() => expect(view.result.current.ready).toBe(true));
    expect(view.result.current.loader.metaMaskAssets.map((a) => a.amount)).toEqual(['1.5', '1.5']);
    expect(sourceOf(view.result.current.loader, WALLET)?.searched).toBe(true);
  }, 30_000);

  it('an address taken off while a search of it is on its way: what it finds doesn\'t come back', async () => {
    let answer: () => void = () => undefined;
    const answered = new Promise<void>((r) => { answer = r; });
    chain.getPublicClient.mockImplementation(onEthereum({ getBalance: async () => { await answered; return 10n ** 18n; } }));
    const { result, scans } = opened([OTHER]);
    await waitFor(() => expect(chain.getPublicClient).toHaveBeenCalled(), { timeout: 5_000 });
    act(() => result.current.forgetMetaMaskAddress(OTHER));
    await act(async () => { answer(); await new Promise((r) => setTimeout(r, 50)); });
    expect(result.current.metaMaskAssets).toEqual([]);
    expect(scans()).toEqual({});
  });

  it('a wallet replaced while a search of its address is on its way: what it finds doesn\'t land in the new one', async () => {
    let answer: () => void = () => undefined;
    const answered = new Promise<void>((r) => { answer = r; });
    chain.getPublicClient.mockImplementation(onEthereum({ getBalance: async ({ address }: { address: string }) => {
      if (address === OTHER) await answered;
      return 10n ** 18n;
    } }));
    const storage = new InMemoryStorage();
    const [repo, nullable] = StorageRepositoryFactory(storage);
    const walletOf = (id: string, address: string) => {
      const u = new UserData(id);
      u.settings.metaMask.enabled = true;
      u.settings.metaMask.accounts = { [address]: {} };
      return u;
    };
    const { result, rerender } = renderHook(({ user }) => useMetaMaskLoader(false, true, binance, coinList, leftOut,
      { createStorage: repo, createStorageNullable: nullable }, user, useRefreshTracker()), { initialProps: { user: walletOf('w1', OTHER) } });
    await waitFor(() => expect(chain.getPublicClient).toHaveBeenCalled(), { timeout: 5_000 });
    // another wallet takes its place (see dropIntegrationBalances)
    act(() => result.current.clearMetaMaskData());
    rerender({ user: walletOf('w2', WALLET) });
    await act(async () => { answer(); await new Promise((r) => setTimeout(r, 50)); });
    expect(result.current.metaMaskAssets.map((a) => a.id)).not.toContain(`metamask ETH Ethereum ${OTHER}`);
    expect(Object.keys(JSON.parse(storage.getItem('metamaskScan') || '{}'))).not.toContain(OTHER);
  });

  it('an address kept in mixed case is searched in lower case (a wrong checksum would be refused)', async () => {
    const mixed = '0x000000000000000000000000000000000000CAFE';
    const { scans } = opened([mixed]);
    await waitFor(() => expect(scans()[OTHER]?.completedAt).toBeGreaterThan(0), { timeout: 10_000 });
    expect([...new Set(balanceOf)]).toEqual([OTHER]);
  }, 15_000);

  it('MetaMask\'s changes are followed: other accounts, and none; an answer late for what it gave before stays out', async () => {
    const handlers: { [event: string]: (value: unknown) => void } = {};
    let answer = (_: string[]): void => undefined;
    const asked: string[] = [];
    (window as unknown as { ethereum: unknown }).ethereum = {
      isMetaMask: true,
      request: ({ method }: { method: string }) => { asked.push(method); return new Promise((r) => { answer = r; }); },
      on: (event: string, handler: (value: unknown) => void) => { handlers[event] = handler; },
      removeListener: () => undefined,
    };
    const { result } = opened([]);
    await settledOpening(result);
    act(() => handlers.accountsChanged([OTHER]));
    expect(result.current.walletAccounts.metamask).toEqual([OTHER]);
    expect(result.current.walletGiven('metamask')).toEqual([OTHER]);
    await act(async () => answer([WALLET]));
    expect(result.current.walletAccounts.metamask).toEqual([OTHER]);
    act(() => handlers.accountsChanged([]));
    expect(result.current.walletAccounts.metamask).toEqual([]);
    expect(result.current.walletGiven('metamask')).toEqual([]);
    // (nothing else is asked of it: not its balance, nor the network it is on)
    expect(asked).toEqual(['eth_accounts']);
  });

  it('another wallet\'s accounts are kept for the next visit too, and count until it answers; closed, it is followed no more', async () => {
    const removeListener = vi.fn();
    let answer = (_: string[]): void => undefined;
    const provider = { request: () => new Promise((r) => { answer = r; }), on: () => undefined, removeListener };
    const tell = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: { info: { rdns: 'io.rabby', name: 'Rabby' }, provider } }));
    window.addEventListener('eip6963:requestProvider', tell);
    try {
      const storage = new InMemoryStorage();
      storage.setItem('walletsGiven', JSON.stringify({ 'wallet:io.rabby': [WALLET], 'wallet:app.phantom': [OTHER] }));
      const [repo, nullable] = StorageRepositoryFactory(storage);
      const user = new UserData('u1');
      user.settings.browserWallets = { 'wallet:io.rabby': { name: 'Rabby', since: 1 } };
      user.settings.addresses = [WALLET, OTHER].map((address) => ({ network: 'evm', address, addedAt: 0 }));
      const { result, unmount } = renderHook(() => useMetaMaskLoader(false, true, binance, coinList, leftOut,
        { createStorage: repo, createStorageNullable: nullable }, user, useRefreshTracker()));
      expect(result.current.scopesOf('wallet:io.rabby')).toEqual([`address:${WALLET}`]);
      await act(async () => { await Promise.resolve(); });
      await act(async () => answer([OTHER]));
      expect(result.current.scopesOf('wallet:io.rabby')).toEqual([`address:${OTHER}`]);
      expect(JSON.parse(storage.getItem('walletsGiven') || '{}')).toEqual({ 'wallet:io.rabby': [OTHER], 'wallet:app.phantom': [OTHER] });
      unmount();
      expect(removeListener).toHaveBeenCalledWith('accountsChanged', expect.any(Function));
    } finally {
      window.removeEventListener('eip6963:requestProvider', tell);
    }
  });

  it('without MetaMask on the device, it says there is none', async () => {
    const { result } = opened([]);
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(result.current.walletsHere).toEqual([]);
    expect(result.current.walletAccounts).toEqual({});
  });

  it('an address taken off the wallet takes its balances and its search with it', async () => {
    const storage = new InMemoryStorage();
    const eth = { ETH: { 1: { address: OTHER, chainId: 1, symbol: 'ETH', decimals: 18, value: '1', formatted: '1' } } };
    storage.setItem('metamaskUserData', JSON.stringify({ [WALLET]: eth, [OTHER.toUpperCase().replace('0X', '0x')]: eth }));
    storage.setItem('metamaskScan', JSON.stringify({ [WALLET]: { index: 0, completedAt: 1, updatedAt: 1 }, [OTHER]: { index: 5, completedAt: 0, updatedAt: 1 } }));
    const [repo, nullable] = StorageRepositoryFactory(storage);
    const user = new UserData('u1');
    user.settings.metaMask.enabled = true;
    const { result } = renderHook(() => useMetaMaskLoader(false, false, binance, coinList, leftOut,
      { createStorage: repo, createStorageNullable: nullable }, user, useRefreshTracker()));
    act(() => result.current.forgetMetaMaskAddress(OTHER));
    expect(Object.keys(JSON.parse(storage.getItem('metamaskUserData') || '{}'))).toEqual([WALLET]);
    expect(Object.keys(JSON.parse(storage.getItem('metamaskScan') || '{}'))).toEqual([WALLET]);
  });
});
