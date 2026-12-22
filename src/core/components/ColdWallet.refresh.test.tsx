// The refresh buttons of the open wallet, through the whole app: "Refresh all" asks every source and the prices
// again, a source's button only that source, a holding's only the part of the exchange it was read from.
import React, { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ColdWallet from './ColdWallet';
import inMemoryStorageFactory from '../../web/storage/InMemoryStorageFactory';
import { sealUserDataHolder } from '../services/UserDataService';
import { newPinKey } from '../services/PinVault';
import UserData, { UserSettings } from '../domain/UserData';
import type UserDataHolder from '../domain/UserDataHolder';
import type UserDataStorageFactory from '../domain/UserDataStorageFactory';
import AssetDTO, { AssetType } from '../domain/AssetDTO';
import ApiResponse from '../domain/ApiResponse';
import binanceApiClient, { AccountInfo, type BinanceSection, type SpotAccount } from '../integrations/binance/binanceApiClient';
import okxApiClient from '../integrations/okx/okxApiClient';
import monobankApiClient from '../integrations/monobank/monobankApiClient';
import coinGeckoApi from '../integrations/coingecko/apiClient';

vi.unmock('./ColdWallet');
const { ccxtLoad } = vi.hoisted(() => ({ ccxtLoad: vi.fn() }));
vi.mock('../integrations/ccxt/ccxtConnector', () => ({
  default: { loadUserData: ccxtLoad, getExchanges: () => [], getRequiredCredentials: async () => ['apiKey', 'secret'], getExchangesAsync: vi.fn(async () => [] as string[]) },
}));

const sol = new AssetDTO('kraken_SOL SPOT', 'SOL', '3', 'SOL SPOT', 8, AssetType.crypto, false, false, false, true, 'kraken');
const binanceBtc = new AssetDTO('binance_spot_BTC', 'BTC', '0.25', 'BTC', 8, AssetType.crypto, true);

/** the sections Binance was asked for, one entry per request */
let binanceAsked: BinanceSection[][] = [];

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() { /* nothing to measure */ } unobserve() { /* nothing */ } disconnect() { /* nothing */ } });
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'Date', 'performance'] });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const many = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`C${i}`, { symbol: `C${i}`, precision: 8 }]));
  // (the prices come once and then fail: prices polled every 15 s are mostly fresh, and a refresh of fresh ones asks
  // nobody)
  vi.spyOn(binanceApiClient, 'fetchBinancePrices').mockResolvedValue(ApiResponse.fail(0, 'offline') as never)
    .mockResolvedValueOnce(ApiResponse.success(200, { BTCUSDT: '60000', SOLUSDT: '150' }));
  vi.spyOn(binanceApiClient, 'fetchBinanceCurrencies').mockResolvedValue(ApiResponse.success(200, many));
  binanceAsked = [];
  // (as the client does: each section answered goes into the account as it was last read)
  vi.spyOn(binanceApiClient, 'getUserInfoAsync').mockImplementation(async (_key, _secret, _currencies, latest, sections, onSection) => {
    const asked = [...(sections ?? [])];
    binanceAsked.push(asked);
    let info: AccountInfo = latest ?? new AccountInfo();
    for (const section of asked) {
      info = Object.assign(new AccountInfo(), info, section === 'spot'
        ? { account: { accountType: 'SPOT', balances: [binanceBtc] } as unknown as SpotAccount }
        : { [section]: [] });
      onSection?.(section, info, null);
    }
    return info;
  });
  vi.spyOn(okxApiClient, 'fetchPrices').mockResolvedValue(ApiResponse.fail(0, 'offline') as never)
    .mockResolvedValueOnce(ApiResponse.success(200, { 'BTC-USDT': '60000' }));
  vi.spyOn(okxApiClient, 'fetchCurrencies').mockResolvedValue(ApiResponse.success(200, many));
  vi.spyOn(coinGeckoApi, 'fetchCurrencies').mockResolvedValue(ApiResponse.fail(0, 'offline') as never);
  vi.spyOn(coinGeckoApi, 'fetchFiatRates').mockResolvedValue(ApiResponse.fail(0, 'offline') as never);
  // (rates that came are fresh for minutes; these never come, see "Refresh all")
  vi.spyOn(monobankApiClient, 'fetchMonobankRatesAndCurrencies').mockResolvedValue(ApiResponse.fail(0, 'offline') as never);
  ccxtLoad.mockReset();
  ccxtLoad.mockResolvedValue(ApiResponse.success(200, [sol]));
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
/** as the app runs for `seconds` */
const run = async (seconds: number) => { for (let i = 0; i < seconds; i++) await pass(1_000); };

/** A wallet with Binance and Kraken switched on, unlocked, with what they hold on screen; then `seconds` go by,
 *  so that nothing of it is fresh any more (a refresh of what was just loaded asks nobody). */
async function openWallet(seconds = 75) {
  const settings = new UserSettings();
  settings.binanceIntegrationEnabled = true;
  settings.binanceIntegrationApiKey = 'test-key';
  settings.binanceIntegrationApiSecret = 'test-secret';
  settings.integrations = { kraken: { enabled: true, apiKey: 'test-key', apiSecret: 'test-secret', password: null, additionalSetting: null } };
  let stored: UserDataHolder = await sealUserDataHolder(new UserData('u1', settings, []), await newPinKey('2580'));
  const factory = {
    createStorage: () => {
      const [value, set] = useState(stored); // eslint-disable-line react-hooks/rules-of-hooks
      stored = value;
      return [value, set];
    },
  } as unknown as UserDataStorageFactory;
  render(<ColdWallet properties={{
    storageFactory: inMemoryStorageFactory, userDataStorageFactory: factory,
    integrationUserDataStorageFactory: inMemoryStorageFactory,
  }} />);
  await screen.findByText('Enter PIN');
  for (const d of '2580') fireEvent.click(screen.getByRole('button', { name: d }));
  fireEvent.click(screen.getByTitle('Confirm'));
  await screen.findByTitle('Settings');
  await waitFor(() => expect(ccxtLoad).toHaveBeenCalled());
  await waitFor(() => expect(binanceAsked.flat()).toContain('spot'));
  await screen.findByRole('button', { name: 'Refresh BTC' });
  await run(seconds);
}

/** what is asked within a moment after `click` (polls are a minute apart: none falls in it) */
async function askedAfter(click: () => void) {
  const binancePrices = vi.mocked(binanceApiClient.fetchBinancePrices).mock.calls.length;
  const okxPrices = vi.mocked(okxApiClient.fetchPrices).mock.calls.length;
  const monobankRates = vi.mocked(monobankApiClient.fetchMonobankRatesAndCurrencies).mock.calls.length;
  binanceAsked = [];
  ccxtLoad.mockClear();
  click();
  await pass(500);
  return {
    binancePrices: vi.mocked(binanceApiClient.fetchBinancePrices).mock.calls.length - binancePrices,
    okxPrices: vi.mocked(okxApiClient.fetchPrices).mock.calls.length - okxPrices,
    monobankRates: vi.mocked(monobankApiClient.fetchMonobankRatesAndCurrencies).mock.calls.length - monobankRates,
    binance: binanceAsked.flat().sort(),
    exchanges: ccxtLoad.mock.calls.map((call) => call[0]),
  };
}

it('"Refresh all" asks every source and every price again', async () => {
  // (Monobank's rates, which failed at the start, were asked again a minute later and a minute after that; the
  // next try is 5 minutes away, and a refresh within a minute of the last one waits. CoinGecko's requests wait
  // for a gate of their own, see coingecko/gate: not counted here.)
  await openWallet(195);
  const asked = await askedAfter(() => fireEvent.click(screen.getByRole('button', { name: 'Refresh all' })));
  expect(asked.binancePrices).toBeGreaterThan(0);
  expect(asked.okxPrices).toBeGreaterThan(0);
  expect(asked.monobankRates).toBeGreaterThan(0);
  expect(asked.binance).toContain('spot');
  expect(asked.exchanges).toEqual(['kraken']);
});

it('a source\'s button asks only that source, and no prices', async () => {
  await openWallet();
  const kraken = await askedAfter(() => fireEvent.click(screen.getByRole('button', { name: 'Refresh Kraken' })));
  expect(kraken).toMatchObject({ binancePrices: 0, okxPrices: 0, monobankRates: 0, binance: [], exchanges: ['kraken'] });
  const binance = await askedAfter(() => fireEvent.click(screen.getByRole('button', { name: 'Refresh Binance' })));
  expect(binance).toMatchObject({ binancePrices: 0, exchanges: [] });
  expect(binance.binance).toContain('spot');
});

it('a holding\'s button asks only the part of the exchange it was read from', async () => {
  await openWallet();
  const asked = await askedAfter(() => fireEvent.click(screen.getByRole('button', { name: 'Refresh BTC' })));
  expect(asked).toMatchObject({ binancePrices: 0, binance: ['spot'], exchanges: [] });
});
