// The first look at a total with stocks in it: their prices come from sources of their own, after the coins'. The market-data
// screen waits for them, so that the total and the order of the groups don't change just after they are shown.
import React, { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ColdWallet from './ColdWallet';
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
import gateStocks from '../integrations/stocks/gateStocks';
import coinGecko from '../integrations/coingecko/apiClient';
import { coinGeckoFailed } from '../integrations/coingecko/gate';
import type { StockPrices } from '../integrations/stocks/stocks';
import type UserDataStorageFactory from '../domain/UserDataStorageFactory';
import type StorageFactory from '../domain/StorageFactory';
import { SYNC_SCREEN_MAX } from './useOnStartupLoader';
import { expectLogs, NO_SOURCES } from '../../testLogs';

expectLogs(NO_SOURCES);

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
  vi.spyOn(gateStocks, 'fetchContracts').mockResolvedValue(ApiResponse.fail(0, 'not here'));
  // (CoinGecko is slower than the test)
  vi.spyOn(coinGecko, 'fetchStockPrices').mockImplementation(() => new Promise(() => undefined));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
async function openDemo() {
  const [repo, nullable] = StorageRepositoryFactory(new InMemoryStorage());
  const store = { createStorage: repo, createStorageNullable: nullable } as StorageFactory;
  render(<ColdWallet startInDemoMode properties={{ storageFactory: store, userDataStorageFactory: noWallet, integrationUserDataStorageFactory: store }} />);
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

it('the total is the whole one at once, not rolled to from what was counted under the screen', async () => {
  // (the demo's sources each add their part after its first render, the stocks' prices come last)
  const proto = HTMLElement.prototype as unknown as { animate?: unknown };
  proto.animate = vi.fn(() => ({ finished: new Promise<void>(() => undefined), cancel: () => undefined }));
  try {
    await openDemo();
    expect(document.querySelector('.kpi--total')).toBeTruthy();
    expect(document.querySelectorAll('.roll__strip')).toHaveLength(0);
    await pass(2_000);
    const before = document.querySelector('.kpi--total .kpi__val')?.textContent;
    await act(async () => { answer(ApiResponse.success(200, Object.fromEntries(asked.map((c) => [c, { usd: 100, busy: true, at: Date.now() }])))); });
    expect(screenShown()).toBe(false);
    expect(document.querySelector('.kpi--total .kpi__val')?.textContent).not.toBe(before);
    expect(document.querySelectorAll('.roll__strip')).toHaveLength(0);
    expect(proto.animate).not.toHaveBeenCalled();
  } finally {
    delete proto.animate;
  }
});

it('a source that doesn\'t answer holds the demo up no longer than the screen\'s limit', async () => {
  await openDemo();
  await pass(SYNC_SCREEN_MAX - 200);
  expect(screenShown()).toBe(true);
  await pass(400);
  expect(screenShown()).toBe(false);
});

it('no price can come: Binance turns the device away and CoinGecko is left alone after a failure. The demo opens at once', async () => {
  vi.spyOn(binanceStocks, 'fetchContracts').mockResolvedValue(ApiResponse.fail(451, 'not here'));
  coinGeckoFailed();
  await openDemo();
  await pass(1_000);
  expect(screenShown()).toBe(false);
  expect(note()).toMatch(/price loading/);
});

it('CoinGecko is left alone, but Binance is still to answer: that is waited for', async () => {
  coinGeckoFailed();
  await openDemo();
  await pass(2_000);
  expect(screenShown()).toBe(true);
  await act(async () => { answer(ApiResponse.success(200, Object.fromEntries(asked.map((c) => [c, { usd: 100, busy: true, at: Date.now() }])))); });
  expect(screenShown()).toBe(false);
});

describe('a wallet of one stock', () => {
  /** opens it, again and again on the same device; `id` is its stock's: 'quiet' is one Binance has no contract on */
  async function walletOf(id: string, ticker: string) {
    vi.useRealTimers();
    // (the coins' part of CoinGecko answers, so that it isn't left alone)
    vi.spyOn(coinGecko, 'fetchCurrencies').mockResolvedValue(ApiResponse.success(200, Object.fromEntries(
      Array.from({ length: 3_000 }, (_, n) => ['C' + n, { id: 'c' + n, symbol: 'C' + n, name: 'C' + n }]))) as never);
    vi.spyOn(coinGecko, 'fetchMarketCaps').mockResolvedValue(ApiResponse.success(200, {}) as never);
    const held = Object.assign(new AssetDTO('mine', ticker, '3', ticker, 8, AssetType.stock), { stock: { id, type: 'stock' as const } });
    let stored = await sealUserDataHolder(Object.assign(new UserData('u1', new UserSettings(), [held]), { cacheKey: newCacheKey() }), await newPinKey('2580'));
    const wallet = { createStorage: () => {
      const [value, set] = useState(stored); // eslint-disable-line react-hooks/rules-of-hooks
      stored = value;
      return [value, set];
    } } as unknown as UserDataStorageFactory;
    const disk = new InMemoryStorage();
    const [repo, nullable] = StorageRepositoryFactory(new InMemoryStorage());
    const device = { createStorage: repo, createStorageNullable: nullable } as StorageFactory;
    const values = { ...device, createWalletCache: (key: string | null) => WalletCacheRepository(disk, key) } as unknown as StorageFactory;
    const open = async () => {
      render(<ColdWallet properties={{ storageFactory: device, userDataStorageFactory: wallet, integrationUserDataStorageFactory: values }} />);
      await screen.findByText('Enter PIN');
      for (const d of '2580') fireEvent.click(screen.getByRole('button', { name: d }));
      fireEvent.click(screen.getByTitle('Confirm'));
      await screen.findByTitle('Settings', undefined, { timeout: 5_000 });
    };
    const saved = (name: string) => waitFor(() =>
      expect(Array.from({ length: disk.length }, (_, i) => disk.key(i))).toContainEqual(expect.stringContaining(name)), { timeout: 5_000 });
    return { open, saved };
  }
  const total = () => document.querySelector('.kpi--total')?.textContent ?? '';
  /** whether the screen shows at any moment of `during` */
  async function seenIn(during: () => Promise<void>): Promise<boolean> {
    let seen = false;
    const watch = new MutationObserver(() => { seen ||= screenShown(); });
    watch.observe(document.body, { childList: true, subtree: true });
    await during();
    watch.disconnect();
    return seen;
  }

  it('whose price is saved opens with it: the screen isn\'t shown while that is read', async () => {
    const { open, saved } = await walletOf('apple', 'AAPL');
    // the first visit: its price comes, and is saved
    await open();
    await waitFor(() => expect(asked).toEqual(['stock:AAPL']), { timeout: 5_000 });
    expect(screenShown()).toBe(true);
    await act(async () => { answer(ApiResponse.success(200, { 'stock:AAPL': { usd: 100, busy: true, at: Date.now() } })); });
    await waitFor(() => expect(total()).toContain('$300'), { timeout: 5_000 });
    await saved('binanceStockPrices');
    cleanup();

    // the next one: nobody answers about stocks
    asked = [];
    expect(await seenIn(async () => {
      await open();
      await waitFor(() => expect(total()).toContain('$300'), { timeout: 5_000 });
      await waitFor(() => expect(asked).toEqual(['stock:AAPL']), { timeout: 5_000 });
    })).toBe(false);
  }, 20_000);

  it('only CoinGecko has a price of is first shown with that price', async () => {
    const gecko = vi.spyOn(coinGecko, 'fetchStockPrices').mockResolvedValue(
      ApiResponse.success(200, { quiet: { usd: 50, busy: true, at: Date.now() } }));
    const { open } = await walletOf('quiet', 'QUIET');
    await open();
    expect(screenShown()).toBe(true);
    await waitFor(() => expect(screenShown()).toBe(false), { timeout: 5_000, interval: 10 });
    expect(gecko).toHaveBeenCalled();
    expect(total()).toContain('$150');
  }, 20_000);

  it('nobody has a price of is waited for once, not at every opening', async () => {
    const gecko = vi.spyOn(coinGecko, 'fetchStockPrices').mockResolvedValue(ApiResponse.success(200, {}));
    const { open, saved } = await walletOf('quiet', 'QUIET');
    await open();
    expect(screenShown()).toBe(true);
    await waitFor(() => expect(screenShown()).toBe(false), { timeout: 7_000 });
    await saved('coinGeckoStockPrices');
    cleanup();

    gecko.mockClear();
    expect(await seenIn(async () => {
      await open();
      await waitFor(() => expect(gecko).toHaveBeenCalled(), { timeout: 5_000 });
    })).toBe(false);
  }, 20_000);
});
