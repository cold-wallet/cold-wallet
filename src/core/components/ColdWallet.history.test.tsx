// The open wallet records its history (see core/history): with the balances and prices on screen, with a
// key of its own, and never in the demo.
import React, { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ColdWallet from './ColdWallet';
import inMemoryStorageFactory from '../../web/storage/InMemoryStorageFactory';
import inMemoryUserDataStorageFactory from '../../web/storage/InMemoryUserDataStorageFactory';
import { memoryHistoryDb } from '../../web/storage/historyDb';
import { createHistoryStore } from '../../web/storage/historyStore';
import { sealUserDataHolder } from '../services/UserDataService';
import { newPinKey, open as openSealed } from '../services/PinVault';
import { isV3, openV3 } from '../services/KeyVault';
import UserData, { UserSettings } from '../domain/UserData';
import type UserDataStorageFactory from '../domain/UserDataStorageFactory';
import AssetDTO, { AssetType } from '../domain/AssetDTO';
import ApiResponse from '../domain/ApiResponse';
import binanceApiClient from '../integrations/binance/binanceApiClient';
import okxApiClient from '../integrations/okx/okxApiClient';
import monobankApiClient from '../integrations/monobank/monobankApiClient';
import coinGeckoApi from '../integrations/coingecko/apiClient';

vi.unmock('./ColdWallet');
const { ccxtLoad } = vi.hoisted(() => ({ ccxtLoad: vi.fn() }));
vi.mock('../integrations/ccxt/ccxtConnector', () => ({
  default: { loadUserData: ccxtLoad, getExchanges: () => [], getExchangesAsync: vi.fn(async () => [] as string[]) },
}));

const btc = new AssetDTO('mine', 'BTC', '0.5', 'Trezor', 8, AssetType.crypto);
const sol = new AssetDTO('kraken_SOL SPOT', 'SOL', '3', 'SOL SPOT', 8, AssetType.crypto, false, false, false, true, 'kraken');

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() { /* nothing to measure */ } unobserve() { /* nothing */ } disconnect() { /* nothing */ } });
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const many = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`C${i}`, { symbol: `C${i}`, precision: 8 }]));
  vi.spyOn(binanceApiClient, 'fetchBinancePrices').mockResolvedValue(ApiResponse.success(200, { BTCUSDT: '60000', SOLUSDT: '150', ETHUSDT: '3000', BTCEUR: '54000' }));
  vi.spyOn(binanceApiClient, 'fetchBinanceCurrencies').mockResolvedValue(ApiResponse.success(200, many));
  vi.spyOn(okxApiClient, 'fetchPrices').mockResolvedValue(ApiResponse.success(200, { 'BTC-USDT': '60000' }));
  vi.spyOn(okxApiClient, 'fetchCurrencies').mockResolvedValue(ApiResponse.success(200, many));
  vi.spyOn(coinGeckoApi, 'fetchCurrencies').mockResolvedValue(ApiResponse.fail(0, 'offline') as never);
  const fiat = (code: string) => ({ code }) as never;
  vi.spyOn(monobankApiClient, 'fetchMonobankRatesAndCurrencies').mockResolvedValue(ApiResponse.success(200, {
    rates: [{ currencyCodeA: 978, currencyCodeB: 980, rateBuy: 50 }, { currencyCodeA: 840, currencyCodeB: 980, rateBuy: 45 }],
    currencies: { EUR: fiat('EUR'), USD: fiat('USD'), UAH: fiat('UAH') },
  }));
  ccxtLoad.mockReset();
  ccxtLoad.mockResolvedValue(ApiResponse.success(200, [sol]));
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

async function openWallet(exchange = 'kraken') {
  const settings = new UserSettings();
  settings.integrations = { [exchange]: { enabled: true, apiKey: 'test-key', apiSecret: 'test-secret', password: null, additionalSetting: null } };
  let stored = await sealUserDataHolder(new UserData('u1', settings, [btc]), await newPinKey('2580'));
  const factory = {
    createStorage: () => {
      const [value, set] = useState(stored); // eslint-disable-line react-hooks/rules-of-hooks
      stored = value;
      return [value, set];
    },
  } as unknown as UserDataStorageFactory;
  const historyStore = createHistoryStore(memoryHistoryDb());
  render(<ColdWallet properties={{
    storageFactory: inMemoryStorageFactory, userDataStorageFactory: factory,
    integrationUserDataStorageFactory: inMemoryStorageFactory, historyStore,
  }} />);
  await screen.findByText('Enter PIN');
  for (const d of '2580') fireEvent.click(screen.getByRole('button', { name: d }));
  fireEvent.click(screen.getByTitle('Confirm'));
  await screen.findByTitle('Settings');
  const key = async () => {
    const sealed = stored.encryptedData;
    const { data } = await (isV3(sealed) ? openV3<UserData>(sealed, 'pin', '2580') : openSealed<UserData>(sealed, '2580'));
    return data.historyKey as string;
  };
  return { historyStore, key };
}

it('records the balances and prices of the open wallet, with a key kept in the wallet', async () => {
  const { historyStore, key } = await openWallet();
  await waitFor(() => expect(ccxtLoad).toHaveBeenCalled());
  // (what is loaded shows once each of these is over)
  for (let i = 0; i < 15; i++) await pass(1_000);
  await waitFor(async () => expect((await historyStore.read(await key())).points).toHaveLength(1));
  const { points: [point], balances } = await historyStore.read(await key());
  expect([...point.amounts]).toEqual([['mine', 0.5], ['kraken_SOL SPOT', 3]]);
  expect(point.prices.get('BTC')).toBe(60_000);
  expect(point.prices.get('SOL')).toBe(150);
  expect(point.prices.get('UAH')).toBeCloseTo(1 / 45, 5);
  expect(point.sources).toEqual(['manual', 'ccxt:kraken']);
  expect(balances.get('kraken_SOL SPOT')).toMatchObject({ source: 'ccxt:kraken', currency: 'SOL' });
});

it('waits for an exchange that does not answer, then records the rest without it', async () => {
  ccxtLoad.mockResolvedValue(ApiResponse.fail(0, 'offline'));
  // (one with no balances kept from the test above)
  const { historyStore, key } = await openWallet('bybit');
  await pass(1_000); // the doors are open
  await pass(30_000);
  expect((await historyStore.read(await key())).points).toEqual([]);
  await pass(45_000);
  await waitFor(async () => expect((await historyStore.read(await key())).points).toHaveLength(1));
  const { points } = await historyStore.read(await key());
  expect([...points[0].amounts.keys()]).toEqual(['mine']);
  expect(points[0].sources).toEqual(['manual']);
});

it('records nothing in a demo', async () => {
  const add = vi.fn(async () => undefined);
  render(<ColdWallet startInDemoMode properties={{
    storageFactory: inMemoryStorageFactory, userDataStorageFactory: inMemoryUserDataStorageFactory,
    integrationUserDataStorageFactory: inMemoryStorageFactory,
    // (App gives a demo none)
    historyStore: { add, read: vi.fn() },
  }} />);
  await screen.findByTitle('Settings');
  await pass(90_000);
  expect(add).not.toHaveBeenCalled();
});
