import { act, renderHook, waitFor } from '@testing-library/react';
import MetaMaskLoader, { balanceRequestFor, BalanceRequest, keptOutsideSearch, withoutUncheckable } from './MetaMaskLoader';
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

vi.mock('../../../wagmiConfig', () => ({ wagmiConfig: {} }));
vi.mock('@metamask/detect-provider', () => ({ default: async () => null }));
const { chain, prices } = vi.hoisted(() => ({ chain: { readContracts: vi.fn() }, prices: { fetchUsdPricesById: vi.fn() } }));
vi.mock('@wagmi/core', () => ({ readContracts: chain.readContracts, getPublicClient: () => null }));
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
const leftOut: CoinGeckoTokenIndex = { 137: { WETH: [POLYGON_WETH, 'polygon-pos-bridged-weth-polygon-pos'] } };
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

describe('re-checking what the search no longer covers', () => {
  it('asks again for balances kept by their saved contract, not for ones it covers or can only look up', () => {
    const data = account(balance('ETH', 1, '1.5'), balance('POL', 137, '95.78', POL_CONTRACT), balance('WETH', 137, '0.01', OLD_WETH), balance('MATIC', 137, '95.8'));
    expect(keptOutsideSearch(data, searched)).toEqual([{ address: WALLET, chainId: 137, symbol: 'WETH', token: OLD_WETH }]);
  });
});

describe('MetaMask in the demo', () => {
  it('one sample set of tokens per demo session: the market lists arriving keep it', async () => {
    const user = new UserData('demo');
    const { result, rerender } = renderHook(({ binance, coins }) => {
      const tracker = useRefreshTracker();
      return MetaMaskLoader(true, false, binance, coins, null, inMemoryStorageFactory, user, tracker);
    }, { initialProps: { binance: null as { [s: string]: BinanceCurrencyResponse } | null, coins: null as typeof coinList | null } });
    await act(async () => { await Promise.resolve(); });
    const first = result.current.metaMaskAssets.map((a) => a.id);
    expect(first.length).toBeGreaterThan(0);

    rerender({ binance: { BTC: { symbol: 'BTC', precision: 8 } as unknown as BinanceCurrencyResponse }, coins: null });
    rerender({ binance: { BTC: { symbol: 'BTC', precision: 8 } as unknown as BinanceCurrencyResponse }, coins: coinList });
    expect(result.current.metaMaskAssets.map((a) => a.id)).toEqual(first);
  });
});


describe('a stored balance of a coin the list leaves out', () => {
  const binance = { WETH: { symbol: 'WETH', precision: 8 } as unknown as BinanceCurrencyResponse };
  // WETH on Polygon, saved by a version that kept no contract
  function open() {
    const storage = new InMemoryStorage();
    storage.setItem('metamaskUserData', JSON.stringify(account(balance('WETH', 137, '0.005'))));
    const [repo, nullable] = StorageRepositoryFactory(storage);
    const user = new UserData('u1');
    user.settings.metaMask.enabled = true;
    return renderHook(() => MetaMaskLoader(false, true, binance, coinList, leftOut,
      { createStorage: repo, createStorageNullable: nullable }, user, useRefreshTracker()));
  }
  beforeEach(() => {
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

  it('is not counted as WETH when its price says it is another coin', async () => {
    prices.fetchUsdPricesById.mockResolvedValue(ApiResponse.success(200, { weth: 3000, 'polygon-pos-bridged-weth-polygon-pos': 0.4 }));
    const { result } = open();
    await act(async () => { await result.current.refreshMetaMaskAsset(result.current.metaMaskAssets[0].id); });
    await waitFor(() => expect(result.current.metaMaskAssets).toEqual([]));
  });

  it('keeps its last amount while its price could not be checked', async () => {
    prices.fetchUsdPricesById.mockResolvedValue(ApiResponse.fail(429, 'Too many requests'));
    const { result } = open();
    await act(async () => { await result.current.refreshMetaMaskAsset(result.current.metaMaskAssets[0].id); });
    expect(result.current.metaMaskAssets.map((a) => a.amount)).toEqual(['0.005']);
  });
});
