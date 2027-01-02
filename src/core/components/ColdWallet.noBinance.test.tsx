// Where Binance and OKX don't answer the device (an exchange that turns its address away, or neither of Binance's
// hosts reachable; a page sees only that the request failed), coins are priced by CoinGecko: the dashboard isn't
// kept waiting for them, doesn't call CoinGecko's fresh prices outdated, and doesn't mix an old exchange price saved
// here earlier into them.
import React, { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ColdWallet from './ColdWallet';
import { SYNC_GIVE_UP } from './useOnStartupLoader';
import { sealUserDataHolder } from '../services/storedWallet';
import { newPinKey } from '../services/PinVault';
import UserData, { UserSettings } from '../domain/UserData';
import type UserDataHolder from '../domain/UserDataHolder';
import type UserDataStorageFactory from '../domain/UserDataStorageFactory';
import type StorageFactory from '../domain/StorageFactory';
import AssetDTO, { AssetType } from '../domain/AssetDTO';
import ApiResponse from '../domain/ApiResponse';
import StorageRepositoryFactory from '../../web/storage/StorageRepositoryFactory';
import InMemoryStorage from '../../web/storage/InMemoryStorage';
import binanceApiClient from '../integrations/binance/binanceApiClient';
import okxApiClient from '../integrations/okx/okxApiClient';
import monobankApiClient from '../integrations/monobank/monobankApiClient';
import coinGeckoApi from '../integrations/coingecko/apiClient';
import { expectLogs, NO_SOURCES } from '../../testLogs';

expectLogs(NO_SOURCES);

vi.unmock('./ColdWallet');
vi.mock('../integrations/ccxt/ccxtConnector', () => ({
  default: { loadUserData: vi.fn(), getExchanges: () => [], getRequiredCredentials: async () => ['apiKey', 'secret'], getExchangesAsync: vi.fn(async () => [] as string[]) },
}));

// 0.1 BTC: $6 000.00 by CoinGecko's $60 000
const bitcoin = new AssetDTO('btc', 'BTC', '0.1', 'Bitcoin', 8, AssetType.crypto);
// a coin only Binance lists, with its price saved here on an earlier visit ($2)
const onlyBinance = new AssetDTO('obn', 'OBN', '100', 'Only Binance', 8, AssetType.crypto);
// a coin no source prices
const unknown = new AssetDTO('zzz', 'ZZZ', '5', 'Unknown', 8, AssetType.crypto);

const filler = Object.fromEntries(Array.from({ length: 1_000 }, (_, i) => [`F${i}`, { id: `filler-${i}`, symbol: `f${i}`, name: `Filler ${i}` }]));
const directory = {
  BTC: { id: 'bitcoin', symbol: 'btc', name: 'Bitcoin' },
  USDT: { id: 'tether', symbol: 'usdt', name: 'Tether', platforms: { ethereum: '0x' } },
  ...filler,
};

// a market list of believable size (a reply with hardly any coins is taken for a broken one)
const markets = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`C${i}`, { symbol: `C${i}`, precision: 8 }]));
const rates = Object.fromEntries(['USD', 'EUR', 'GBP', 'PLN', 'UAH', 'JPY', 'CHF', 'CAD', 'AUD', 'SEK'].map((code) => [code, code === 'USD' ? 1 : 0.5]));

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() { /* nothing to measure */ } unobserve() { /* nothing */ } disconnect() { /* nothing */ } });
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  // (what a page gets for Binance's 451 without CORS headers: a request that failed, no status)
  vi.spyOn(binanceApiClient, 'fetchBinancePrices').mockResolvedValue(ApiResponse.fail(undefined as never, 'Network Error'));
  vi.spyOn(binanceApiClient, 'fetchBinanceCurrencies').mockResolvedValue(ApiResponse.fail(undefined as never, 'Network Error'));
  vi.spyOn(okxApiClient, 'fetchPrices').mockResolvedValue(ApiResponse.fail(undefined as never, 'Network Error'));
  vi.spyOn(okxApiClient, 'fetchCurrencies').mockResolvedValue(ApiResponse.fail(undefined as never, 'Network Error'));
  vi.spyOn(coinGeckoApi, 'fetchCurrencies').mockResolvedValue(ApiResponse.success(200, { currencies: directory, tokens: {} }) as never);
  vi.spyOn(coinGeckoApi, 'fetchPrices').mockResolvedValue(ApiResponse.success(200, { btc: { usd: 60_000 }, usdt: { usd: 1 } }) as never);
  vi.spyOn(coinGeckoApi, 'fetchFiatRates').mockResolvedValue(ApiResponse.success(200, rates) as never);
  vi.spyOn(monobankApiClient, 'fetchMonobankRatesAndCurrencies').mockResolvedValue(ApiResponse.fail(0, 'offline') as never);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** The wallet holding `assets` opened, on a device with `saved` market data from an earlier visit. */
async function openWallet(assets: AssetDTO[], saved: Record<string, unknown> = {}) {
  const market = new InMemoryStorage();
  Object.entries(saved).forEach(([k, v]) => market.setItem(k, JSON.stringify(v)));
  const [repo, nullable] = StorageRepositoryFactory(market);
  const storageFactory: StorageFactory = { createStorage: repo, createStorageNullable: nullable };
  const integrations = StorageRepositoryFactory(new InMemoryStorage());
  let stored: UserDataHolder = await sealUserDataHolder(new UserData('u1', new UserSettings(), assets), await newPinKey('2580'));
  const wallet = {
    createStorage: () => {
      const [value, set] = useState(stored); // eslint-disable-line react-hooks/rules-of-hooks
      stored = value;
      return [value, set];
    },
  } as unknown as UserDataStorageFactory;
  render(<ColdWallet properties={{
    storageFactory, userDataStorageFactory: wallet,
    integrationUserDataStorageFactory: { createStorage: integrations[0], createStorageNullable: integrations[1] },
  }} />);
  await screen.findByText('Enter PIN');
  for (const d of '2580') fireEvent.click(screen.getByRole('button', { name: d }));
  fireEvent.click(screen.getByTitle('Confirm'));
  await screen.findByTitle('Settings');
}
const total = () => screen.getByTitle('Show amounts in another currency').textContent;
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

describe('coins, where Binance and OKX turn the device away', () => {
  it('are priced by CoinGecko, not called outdated, and a coin no one prices isn\'t waited for a minute', async () => {
    await openWallet([bitcoin, unknown]);
    await waitFor(() => expect(total()).toBe('$6,000.00'));
    // (the exchanges failed twice in a row, their first try and its retry 15 s later: nothing more to wait for)
    await wait(20_000);
    expect(screen.getByText(/not counted: no price/)).not.toBeNull();
    await wait(SYNC_GIVE_UP);
    expect(total()).toBe('$6,000.00');
    expect(screen.queryByText('may be outdated')).toBeNull();
  });

  it('an exchange\'s price saved here earlier has no say in CoinGecko\'s fresh one', async () => {
    await openWallet([bitcoin], { binancePrices: { BTCUSDT: '50000' }, okxPrices: { 'BTC-USDT': '50000' } });
    await waitFor(() => expect(total()).toBe('$6,000.00'));
    await wait(SYNC_GIVE_UP + 1_000);
    expect(total()).toBe('$6,000.00');
    expect(screen.queryByText('may be outdated')).toBeNull();
  });

  it('a coin only that exchange prices keeps its price saved here, and is said to be maybe outdated', async () => {
    await openWallet([bitcoin, onlyBinance], { binancePrices: { BTCUSDT: '50000', OBNUSDT: '2' } });
    // $6 000 + $200
    await waitFor(() => expect(total()).toBe('$6,200.00'));
    expect(screen.queryByText('may be outdated')).toBeNull();
    await wait(SYNC_GIVE_UP + 1_000);
    expect(total()).toBe('$6,200.00');
    expect(screen.getByText('may be outdated')).not.toBeNull();
  });

  it('one request lost on the way isn\'t taken for a refusal: its retry is waited for', async () => {
    vi.mocked(binanceApiClient.fetchBinancePrices).mockReset()
      .mockResolvedValueOnce(ApiResponse.fail(undefined as never, 'Network Error'))
      .mockResolvedValue(ApiResponse.success(200, { BTCUSDT: '60000', OBNUSDT: '2' }));
    await openWallet([bitcoin, onlyBinance]);
    await waitFor(() => expect(total()).toBe('$6,000.00'));
    await wait(5_000);
    expect(screen.getByText(/not counted yet: price loading/)).not.toBeNull();
    // the retry, 15 s after: its price came
    await wait(15_000);
    expect(total()).toBe('$6,200.00');
  });

  it('where the exchanges answer, a coin no one prices isn\'t waited for either', async () => {
    vi.mocked(binanceApiClient.fetchBinancePrices).mockResolvedValue(ApiResponse.success(200, { BTCUSDT: '60000' }));
    vi.mocked(binanceApiClient.fetchBinanceCurrencies).mockResolvedValue(ApiResponse.success(200, markets));
    vi.mocked(okxApiClient.fetchPrices).mockResolvedValue(ApiResponse.success(200, { 'BTC-USDT': '60000' }));
    vi.mocked(okxApiClient.fetchCurrencies).mockResolvedValue(ApiResponse.success(200, markets));
    await openWallet([bitcoin, unknown]);
    await waitFor(() => expect(total()).toBe('$6,000.00'));
    await wait(5_000);
    expect(screen.getByText(/not counted: no price/)).not.toBeNull();
  });

  it('are asked again less and less often, not with every price poll', async () => {
    await openWallet([bitcoin]);
    await waitFor(() => expect(total()).toBe('$6,000.00'));
    const binance = vi.mocked(binanceApiClient.fetchBinancePrices);
    const okx = vi.mocked(okxApiClient.fetchPrices);
    const [binanceBefore, okxBefore] = [binance.mock.calls.length, okx.mock.calls.length];
    await wait(5 * 60_000);
    // (once a minute by now: the retry; a poll every 15 s would be 20)
    expect(binance.mock.calls.length - binanceBefore).toBeLessThanOrEqual(7);
    expect(okx.mock.calls.length - okxBefore).toBeLessThanOrEqual(7);
  }, 30_000);
});
