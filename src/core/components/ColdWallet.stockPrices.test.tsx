// The first look at a total with stocks in it: their prices come from sources of their own, after the coins'. The market-data
// screen waits for them, so that the total and the order of the groups don't change just after they are shown.
import React, { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ColdWallet from './ColdWallet';
import inMemoryStorageFactory from '../../web/storage/InMemoryStorageFactory';
import StorageRepositoryFactory from '../../web/storage/StorageRepositoryFactory';
import InMemoryStorage from '../../web/storage/InMemoryStorage';
// named as the app's storage factory names it: called while ColdWallet renders (see LocalStorageFactory)
import { default as WalletCacheRepository } from '../../web/storage/walletCache';
import { initUserDataHolder, sealUserDataHolder } from '../services/storedWallet';
import { newPinKey } from '../services/PinVault';
import { newCacheKey } from '../utils/cacheKey';
import AssetDTO, { AssetType } from '../domain/AssetDTO';
import UserData, { UserSettings } from '../domain/UserData';
import UserDataHolder from '../domain/UserDataHolder';
import ApiResponse from '../domain/ApiResponse';
import binanceStocks from '../integrations/stocks/binanceStocks';
import coinGecko from '../integrations/coingecko/apiClient';
import type { StockPrices } from '../integrations/stocks/stocks';
import type UserDataStorageFactory from '../domain/UserDataStorageFactory';
import type StorageFactory from '../domain/StorageFactory';
import { SYNC_SCREEN_MAX } from './useOnStartupLoader';

vi.unmock('./ColdWallet');

// Everything but the stocks has answered: the exchanges with no prices, the rates of every currency a demo holds.
vi.mock('../integrations/binance/useBinanceLoader', () => ({ default: () => ({
  binancePrices: { BTCUSDT: '50000' }, binancePricesLoaded: true, binancePricesAnswered: true,
  binanceCurrencies: {}, binanceCurrenciesLoaded: true, binanceCurrenciesAnswered: true,
  binanceUserData: null, setBinanceUserData: () => undefined, loadBinanceUserData: () => undefined,
}) }));
vi.mock('../integrations/okx/useOkxLoader', () => ({ default: () => ({
  okxPrices: {}, okxPricesLoaded: true, okxPricesAnswered: true,
  okxCurrencies: {}, okxCurrenciesLoaded: true, okxCurrenciesAnswered: true,
  okxUserData: null, setOkxUserData: () => undefined, loadOkxUserData: () => undefined,
}) }));
vi.mock('../integrations/coingecko/useCoinGeckoRatesLoader', () => {
  const rates = { UAH: 0.024, USD: 1, EUR: 1.1, GBP: 1.3, TRY: 0.03, PLN: 0.27 }, at = Date.now();
  return { default: () => ({ coinGeckoRates: rates, coinGeckoRatesAt: at, coinGeckoRatesFresh: true, refreshCoinGeckoRates: () => undefined }) };
});
vi.mock('../integrations/ccxt/ccxtConnector', () => ({
  default: { loadUserData: vi.fn(), getExchanges: () => [], getRequiredCredentials: async () => ['apiKey', 'secret'], getExchangesAsync: async () => [] },
}));

const noWallet = { createStorage: () => {
  const [value, setValue] = useState<UserDataHolder>(() => initUserDataHolder(new UserData(), true)); // eslint-disable-line react-hooks/rules-of-hooks
  return [value, setValue];
} } as unknown as UserDataStorageFactory;

let answer: (r: ApiResponse<StockPrices>) => void;
let asked: string[];
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
  vi.stubGlobal('ResizeObserver', class { observe() { /* nothing to measure */ } unobserve() { /* nothing */ } disconnect() { /* nothing */ } });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined }));
  for (const say of ['error', 'info', 'warn'] as const) vi.spyOn(console, say).mockImplementation(() => undefined);
  asked = [];
  vi.spyOn(binanceStocks, 'fetchContracts').mockResolvedValue(ApiResponse.success(200,
    // (and others: a list of a few is taken for a broken answer)
    ['AAPL', 'NVDA', 'TSLA', 'MSFT', 'AMZN', 'SPY', 'QQQ', ...Array.from({ length: 60 }, (_, i) => 'X' + i)].map((t) => 'stock:' + t)));
  vi.spyOn(binanceStocks, 'fetchPrices').mockImplementation((of) => { asked = of; return new Promise((r) => { answer = r; }); });
  // (CoinGecko is slower than the test)
  vi.spyOn(coinGecko, 'fetchStockPrices').mockImplementation(() => new Promise(() => undefined));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
async function openDemo() {
  const [repo, nullable] = StorageRepositoryFactory(new InMemoryStorage());
  const store = { createStorage: repo, createStorageNullable: nullable } as StorageFactory;
  render(<ColdWallet startInDemoMode properties={{ storageFactory: inMemoryStorageFactory, userDataStorageFactory: noWallet, integrationUserDataStorageFactory: store }} />);
  await pass(50);
}
const screenShown = () => screen.queryByText('Syncing market data') !== null;
const note = () => document.querySelector('.total__note')?.textContent ?? '';

it('what stocks the demo holds is known from the start: they are asked about at once, and the screen shows their step', async () => {
  await openDemo();
  expect(screenShown()).toBe(true);
  expect(screen.getByText('Stock prices…')).toBeTruthy();
  expect(asked.length).toBeGreaterThanOrEqual(2);
});

it('the total is first shown with the stocks in it', async () => {
  await openDemo();
  await pass(2_000);
  expect(screenShown()).toBe(true);
  await act(async () => { answer(ApiResponse.success(200, Object.fromEntries(asked.map((c) => [c, { usd: 100, busy: true, at: Date.now() }])))); });
  expect(screenShown()).toBe(false);
  expect(document.querySelector('.kpi--total')).toBeTruthy();
  expect(note()).not.toMatch(/loading/);
  expect([...document.querySelectorAll('.row')].some((r) => /Apple|Nvidia|Tesla|Microsoft|Amazon|SPDR|Invesco/.test(r.textContent ?? '') && /\$\d/.test(r.textContent ?? ''))).toBe(true);
});

it('a source that doesn\'t answer holds the demo up no longer than the screen\'s limit', async () => {
  await openDemo();
  await pass(SYNC_SCREEN_MAX - 200);
  expect(screenShown()).toBe(true);
  await pass(400);
  expect(screenShown()).toBe(false);
});

it('a wallet whose stock has a price saved opens with it: the screen isn\'t shown while that is read', async () => {
  vi.useRealTimers();
  const apple = Object.assign(new AssetDTO('mine', 'AAPL', '3', 'Apple', 8, AssetType.stock), { stock: { id: 'apple', type: 'stock' as const } });
  let stored = await sealUserDataHolder(Object.assign(new UserData('u1', new UserSettings(), [apple]), { cacheKey: newCacheKey() }), await newPinKey('2580'));
  const wallet = { createStorage: () => {
    const [value, set] = useState(stored); // eslint-disable-line react-hooks/rules-of-hooks
    stored = value;
    return [value, set];
  } } as unknown as UserDataStorageFactory;
  const disk = new InMemoryStorage();
  const values = { ...inMemoryStorageFactory, createWalletCache: (key: string | null) => WalletCacheRepository(disk, key) } as unknown as StorageFactory;
  const open = async () => {
    render(<ColdWallet properties={{ storageFactory: inMemoryStorageFactory, userDataStorageFactory: wallet, integrationUserDataStorageFactory: values }} />);
    await screen.findByText('Enter PIN');
    for (const d of '2580') fireEvent.click(screen.getByRole('button', { name: d }));
    fireEvent.click(screen.getByTitle('Confirm'));
    await screen.findByTitle('Settings', undefined, { timeout: 5_000 });
  };
  const total = () => document.querySelector('.kpi--total')?.textContent ?? '';

  // the first visit: its price comes, and is saved
  await open();
  await waitFor(() => expect(asked).toEqual(['stock:AAPL']), { timeout: 5_000 });
  expect(screenShown()).toBe(true);
  await act(async () => { answer(ApiResponse.success(200, { 'stock:AAPL': { usd: 100, busy: true, at: Date.now() } })); });
  await waitFor(() => expect(total()).toContain('$300'), { timeout: 5_000 });
  await waitFor(() => expect(Array.from({ length: disk.length }, (_, i) => disk.key(i))).toContainEqual(expect.stringContaining('binanceStockPrices')));
  cleanup();

  // the next one: nobody answers about stocks
  asked = [];
  let seen = false;
  const watch = new MutationObserver(() => { seen ||= screenShown(); });
  watch.observe(document.body, { childList: true, subtree: true });
  await open();
  await waitFor(() => expect(total()).toContain('$300'), { timeout: 5_000 });
  await waitFor(() => expect(asked).toEqual(['stock:AAPL']), { timeout: 5_000 });
  watch.disconnect();
  expect(seen).toBe(false);
}, 20_000);
