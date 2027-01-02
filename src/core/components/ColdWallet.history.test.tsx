// The open wallet records its history (see core/history): with the balances and prices on screen, with a
// key of its own, and never in the demo.
import React, { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import ColdWallet from './ColdWallet';
import { POINT_EVERY } from '../history/balanceHistory';
import inMemoryStorageFactory from '../../web/storage/InMemoryStorageFactory';
import inMemoryUserDataStorageFactory from '../../web/storage/InMemoryUserDataStorageFactory';
import { HistoryDb, memoryHistoryDb } from '../../web/storage/historyDb';
import { createHistoryStore } from '../../web/storage/historyStore';
import { initUserDataHolder, sealUserDataHolder } from '../services/storedWallet';
import { longBackupToken } from '../services/backupToken';
import { newCacheKey } from '../utils/cacheKey';
import type UserDataHolder from '../domain/UserDataHolder';
import type { HistoryStore } from '../domain/HistoryStore';
import type { ServerTime } from '../history/historyClock';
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
import { expectLogs, NO_SOURCES } from '../../testLogs';

expectLogs(NO_SOURCES);

vi.unmock('./ColdWallet');
const { ccxtLoad } = vi.hoisted(() => ({ ccxtLoad: vi.fn() }));
vi.mock('../integrations/ccxt/ccxtConnector', () => ({
  default: { loadUserData: ccxtLoad, getExchanges: () => [], getRequiredCredentials: async () => ['apiKey', 'secret'], getExchangesAsync: vi.fn(async () => [] as string[]) },
}));

const btc = new AssetDTO('mine', 'BTC', '0.5', 'Trezor', 8, AssetType.crypto);
const sol = new AssetDTO('kraken_SOL SPOT', 'SOL', '3', 'SOL SPOT', 8, AssetType.crypto, false, false, false, true, 'kraken');

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() { /* nothing to measure */ } unobserve() { /* nothing */ } disconnect() { /* nothing */ } });
  // (performance.now too: the history's waits go by it)
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'Date', 'performance'] });
  // at the start of a quarter hour: a test that crossed into the next one would rightly find a point more
  vi.setSystemTime(Math.floor(Date.now() / POINT_EVERY) * POINT_EVERY + 1_000);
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
  }) as never);
  ccxtLoad.mockReset();
  ccxtLoad.mockResolvedValue(ApiResponse.success(200, [sol]));
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

const pin = () => {
  for (const d of '2580') fireEvent.click(screen.getByRole('button', { name: d }));
  fireEvent.click(screen.getByTitle('Confirm'));
};
const unlock = async () => {
  await screen.findByText('Enter PIN');
  pin();
  await screen.findByTitle('Settings');
};

/** The app on a device with `stored` (default: nothing yet). `key`: the history key in the stored wallet. */
function showApp(stored: UserDataHolder, db: HistoryDb = memoryHistoryDb(), serverTime?: () => Promise<ServerTime | null>) {
  const factory = {
    createStorage: () => {
      const [value, set] = useState(stored); // eslint-disable-line react-hooks/rules-of-hooks
      stored = value;
      return [value, set];
    },
  } as unknown as UserDataStorageFactory;
  const historyStore = createHistoryStore(db);
  render(<ColdWallet properties={{
    storageFactory: inMemoryStorageFactory, userDataStorageFactory: factory,
    integrationUserDataStorageFactory: inMemoryStorageFactory, historyStore, serverTime,
  }} />);
  const key = async () => {
    const sealed = stored.encryptedData;
    const { data } = await (isV3(sealed) ? openV3<UserData>(sealed, 'pin', '2580') : openSealed<UserData>(sealed, '2580'));
    return data.historyKey as string;
  };
  return { historyStore, key };
}

async function openWallet(exchange = 'kraken', serverTime?: () => Promise<ServerTime | null>) {
  const settings = new UserSettings();
  settings.integrations = { [exchange]: { enabled: true, apiKey: 'test-key', apiSecret: 'test-secret', password: null, additionalSetting: null } };
  const app = showApp(await sealUserDataHolder(new UserData('u1', settings, [btc]), await newPinKey('2580')), undefined, serverTime);
  await unlock();
  return app;
}

/** On a device without a wallet: restores a backup of a wallet with `historyKey` from the start screen. */
async function restoreWallet(historyKey?: string, db?: HistoryDb) {
  const data = Object.assign(new UserData('u1', new UserSettings(), [btc]), historyKey ? { historyKey } : {});
  const backup = longBackupToken(await sealUserDataHolder(data, await newPinKey('2580')));
  const app = showApp(initUserDataHolder(new UserData(), true), db);
  fireEvent.click(await screen.findByRole('checkbox'));
  fireEvent.click(screen.getByText('Import wallet'));
  fireEvent.change(await screen.findByPlaceholderText(/Paste your backup token/), { target: { value: backup } });
  fireEvent.click(screen.getByRole('button', { name: 'Import' }));
  await screen.findByText('Enter backup PIN');
  pin();
  await screen.findByTitle('Settings');
  await moment();
  return app;
}
/** as the app runs for `seconds` (what is loaded shows once each of these is over) */
const run = async (seconds: number) => { for (let i = 0; i < seconds; i++) await pass(1_000); };
/** the page's own setTimeout, kept before the tests fake it: a real wait, for work the fake clock doesn't run
 *  (the browser's crypto) */
const realSetTimeout = globalThis.setTimeout;
/** a moment of real time in the app, for what the browser's crypto does (the wallet saved once it is imported) */
const moment = () => act(() => new Promise<void>((resolve) => { realSetTimeout(resolve, 20); }));
/** Moves the clock on, in steps of a quarter of a second, each with a moment of real time for work done
 *  outside it, until `done` or `ms` have gone by on the clock (a real moment moves it as much). */
const runUntil = async (done: () => boolean, ms: number) => {
  const end = Date.now() + ms;
  while (!done() && Date.now() + 250 <= end) {
    await pass(250);
    await moment();
  }
};
const pointsOf = async (store: HistoryStore, key: string) => (await store.read(key)).points;

it('records the balances and prices of the open wallet, with a key kept in the wallet', async () => {
  const { historyStore, key } = await openWallet();
  await waitFor(() => expect(ccxtLoad).toHaveBeenCalled());
  await run(15);
  await waitFor(async () => expect((await historyStore.read(await key())).points).toHaveLength(1));
  const { points: [point], balances } = await historyStore.read(await key());
  expect([...point.amounts]).toEqual([['mine', 0.5], ['kraken_SOL SPOT', 3]]);
  expect(point.prices.get('crypto:BTC')).toBe(60_000);
  expect(point.prices.get('crypto:SOL')).toBe(150);
  expect(point.prices.get('fiat:UAH')).toBeCloseTo(1 / 45, 5);
  expect(point.sources).toEqual(['manual', 'ccxt:kraken']);
  expect(balances.get('kraken_SOL SPOT')).toMatchObject({ source: 'ccxt:kraken', currency: 'SOL' });
});

it('records a price that has stopped coming as the point before had it, marked as such', async () => {
  const { historyStore, key } = await openWallet();
  await run(15);
  await waitFor(async () => expect(await pointsOf(historyStore, await key())).toHaveLength(1));
  // Binance stops answering: its prices aren't of now after 15 minutes; in the next quarter hour
  vi.mocked(binanceApiClient.fetchBinancePrices).mockResolvedValue(ApiResponse.fail(0, 'offline') as never);
  await pass(POINT_EVERY);
  await run(40);
  await waitFor(async () => expect(await pointsOf(historyStore, await key())).toHaveLength(2));
  const [, later] = await pointsOf(historyStore, await key());
  expect(later.prices.get('crypto:SOL')).toBe(150);
  expect(later.borrowed).toContain('crypto:SOL');
  expect(later.complete).toBe(false);
});

describe("a point's time", () => {
  it("is the site's, not the device's clock", async () => {
    const AHEAD = 3 * 3_600_000; // the device's clock is three hours behind
    const { historyStore, key } = await openWallet('kraken', async () => ({ server: Date.now() + AHEAD, local: Date.now() }));
    await run(15);
    await waitFor(async () => expect(await pointsOf(historyStore, await key())).toHaveLength(1));
    const [point] = await pointsOf(historyStore, await key());
    expect(Math.abs(point.at - (Date.now() + AHEAD))).toBeLessThan(20_000);
    expect(point.unsure).toBeUndefined();
  });

  it("is the device's clock where the site doesn't answer, and such a point thins nothing", async () => {
    const { historyStore, key } = await openWallet('kraken', async () => null);
    await run(15);
    await waitFor(async () => expect(await pointsOf(historyStore, await key())).toHaveLength(1));
    const [point] = await pointsOf(historyStore, await key());
    expect(Math.abs(point.at - Date.now())).toBeLessThan(20_000);
    expect(point.unsure).toBe(true); // kept as such
  });
});

it("records the rest within seconds, without an exchange that does not answer, and doesn't wait for it", async () => {
  ccxtLoad.mockResolvedValue(ApiResponse.fail(0, 'offline'));
  // (one with no balances kept from the test above)
  const { historyStore, key } = await openWallet('bybit');
  await pass(1_000); // the doors are open
  await pass(15_000);
  await waitFor(async () => expect((await historyStore.read(await key())).points).toHaveLength(1));
  const first = (await historyStore.read(await key())).points[0];
  expect([[...first.amounts.keys()], first.sources, first.complete]).toEqual([['mine'], ['manual'], false]);
  // still nothing of it a minute later: the same point
  await pass(60_000);
  const { points } = await historyStore.read(await key());
  expect(points).toHaveLength(1);
  expect(points[0].sources).toEqual(['manual']);
});

it('records a coin nobody has given a price for yet without one, in a point that is not complete', async () => {
  const odd = new AssetDTO('odd', 'ODD', '7', 'Ledger', 8, AssetType.crypto);
  const { historyStore, key } = showApp(await sealUserDataHolder(new UserData('u1', new UserSettings(), [btc, odd]), await newPinKey('2580')));
  await unlock();
  await run(75); // CoinGecko doesn't answer
  await waitFor(async () => expect(await pointsOf(historyStore, await key())).toHaveLength(1));
  const [point] = await pointsOf(historyStore, await key());
  expect([point.amounts.get('odd'), point.prices.has('crypto:ODD'), point.prices.get('crypto:BTC'), point.complete]).toEqual([7, false, 60_000, false]);
});

it("asks CoinGecko for the coins held, not for a fiat holding's code (some coin has that ticker), but for a fiat-typed code that isn't a fiat", async () => {
  const filler = Object.fromEntries(Array.from({ length: 1_000 }, (_, i) => [`F${i}`, { id: `filler-${i}`, symbol: `f${i}`, name: `F ${i}` }]));
  vi.spyOn(coinGeckoApi, 'fetchCurrencies').mockResolvedValue(ApiResponse.success(200, { tokens: {}, currencies: {
    ...filler,
    BTC: { id: 'bitcoin', symbol: 'btc', name: 'Bitcoin' },
    USDT: { id: 'tether', symbol: 'usdt', name: 'Tether', platforms: { ethereum: '0x' } },
    UAH: { id: 'some-uah-token', symbol: 'uah', name: 'UAH token' },
    BIDR: { id: 'binanceidr', symbol: 'bidr', name: 'BIDR' },
  } }) as never);
  const prices = vi.spyOn(coinGeckoApi, 'fetchPrices').mockResolvedValue(ApiResponse.success(200, {}) as never);
  // (rates that fail would pause every request to CoinGecko for a minute)
  vi.spyOn(coinGeckoApi, 'fetchFiatRates').mockReturnValue(new Promise(() => undefined) as never);
  const uah = new AssetDTO('fop', 'UAH', '1000', 'UAH fop', 2, AssetType.fiat);
  // (an exchange said it's money; it's priced as a coin)
  const bidr = new AssetDTO('bidr', 'BIDR', '5', 'BIDR', 2, AssetType.fiat);
  showApp(await sealUserDataHolder(new UserData('u1', new UserSettings(), [btc, uah, bidr]), await newPinKey('2580')));
  await unlock();
  await run(5);
  await waitFor(() => expect(prices).toHaveBeenCalled());
  prices.mock.calls.forEach(([coins]) => expect(Object.keys(coins).sort()).toEqual(['BIDR', 'BTC', 'USDT']));
});

it('keeps an exchange whose keys stopped working as it was last read, as the dashboard shows it, in a point that is not complete', async () => {
  const { historyStore, key } = await openWallet();
  await run(15);
  await waitFor(async () => expect(await pointsOf(historyStore, await key())).toHaveLength(1));
  fireEvent.click(screen.getByTitle('Lock'));
  await screen.findByText('Enter PIN');
  ccxtLoad.mockResolvedValue(ApiResponse.fail(401, 'Invalid API key'));
  vi.setSystemTime(Date.now() + 20 * 60_000);
  await unlock();
  await run(70);
  expect(screen.getAllByText(/SOL/).length).toBeGreaterThan(0); // still on screen
  await waitFor(async () => expect(await pointsOf(historyStore, await key())).toHaveLength(2));
  const [before, after] = await pointsOf(historyStore, await key());
  expect([before.sources, before.complete]).toEqual([['manual', 'ccxt:kraken'], true]);
  expect([after.sources, after.kept, after.complete, [...after.amounts.keys()]])
    .toEqual([['manual', 'ccxt:kraken'], ['ccxt:kraken'], false, [...before.amounts.keys()]]);
});

it('keeps a complete point when the wallet opens again in those minutes without the exchange', async () => {
  vi.setSystemTime(Math.ceil(Date.now() / 900_000) * 900_000 + 30_000); // a quarter of an hour begins
  const { historyStore, key } = await openWallet();
  await run(15);
  await waitFor(async () => expect(await pointsOf(historyStore, await key())).toHaveLength(1));
  const [first] = await pointsOf(historyStore, await key());
  fireEvent.click(screen.getByTitle('Lock'));
  await screen.findByText('Enter PIN');
  ccxtLoad.mockResolvedValue(ApiResponse.fail(0, 'offline'));
  await unlock();
  await run(80);
  expect(await pointsOf(historyStore, await key())).toEqual([first]);
  expect(first.sources).toEqual(['manual', 'ccxt:kraken']);
});

it('draws a point on the History view as it is recorded, while it is looked at', async () => {
  const db = memoryHistoryDb();
  const key = newCacheKey();
  const DAY = 86_400_000;
  const balance = { currency: 'BTC', name: 'Trezor', kind: 'crypto' as const, source: 'manual' };
  for (const d of [2, 1]) {
    await createHistoryStore(db).add(key, { at: Date.now() - d * DAY, amounts: new Map([['mine', 0.5]]), prices: new Map([['crypto:BTC', 50_000]]),
      sources: ['manual'], complete: true }, new Map([['mine', balance]]));
  }
  const { historyStore } = await restoreWallet(key, db);
  fireEvent.click(await screen.findByRole('button', { name: 'History' }));
  const vertices = () => (document.querySelector('.allocation .hc-line')?.getAttribute('d')?.match(/[ML]/g) ?? []).length;
  // the two points and now
  await waitFor(() => expect(vertices()).toBe(3));
  await run(15);
  await waitFor(async () => expect(await pointsOf(historyStore, key)).toHaveLength(3));
  // the one just recorded is these 15 minutes' and gives way to now (it is recorded again in place of it):
  // no step a moment before now
  await run(5);
  expect(vertices()).toBe(3);
  // the next 15 minutes: it is a point of the history, drawn beside now without anything being done
  vi.setSystemTime(Math.ceil(Date.now() / POINT_EVERY) * POINT_EVERY + 1_000);
  await runUntil(() => vertices() === 4, 30_000);
  expect(vertices()).toBe(4);
});

it('deletes a point of its history from the History view, and draws the history without it', async () => {
  const db = memoryHistoryDb();
  const key = newCacheKey();
  const DAY = 86_400_000;
  const balance = { currency: 'BTC', name: 'Trezor', kind: 'crypto' as const, source: 'manual' };
  const at = [3, 2, 1].map((d) => Date.now() - d * DAY);
  for (const [k, t] of at.entries()) {
    await createHistoryStore(db).add(key, { at: t, amounts: new Map([['mine', 0.5]]), prices: new Map([['crypto:BTC', [50_000, 20_000, 55_000][k]]]),
      sources: ['manual'], complete: true }, new Map([['mine', balance]]));
  }
  const { historyStore } = await restoreWallet(key, db);
  fireEvent.click(await screen.findByRole('button', { name: 'History' }));
  const svg = await waitFor(() => document.querySelector('.allocation .histchart svg') as SVGSVGElement & HTMLElement);
  svg.getBoundingClientRect = () => new DOMRect(0, 0, 600, 300);
  // the dip two days ago ($10 000): a third of the way from the first point to now
  const x = 600 * (at[1] - at[0]) / (Date.now() - at[0]);
  fireEvent.pointerDown(svg, { clientX: x, clientY: 150, pointerType: 'mouse', buttons: 1 });
  fireEvent.pointerUp(svg, { pointerType: 'mouse' });
  expect(document.querySelector('.hc-tip')?.textContent).toContain('$10,000.00');
  fireEvent.click(screen.getByRole('button', { name: 'Delete this point' }));
  const confirm = screen.getByRole('dialog', { name: 'Delete this point?' });
  await act(async () => { fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' })); });
  await waitFor(async () => expect((await pointsOf(historyStore, key)).map((p) => p.at)).toEqual([at[0], at[2]]));
  // read again: the dip is gone from the chart
  await waitFor(() => {
    fireEvent.pointerMove(svg, { clientX: x, clientY: 150, pointerType: 'mouse' });
    expect(document.querySelector('.hc-tip')?.textContent).not.toContain('$10,000.00');
  });
});

it("offers to delete a point where three are kept, one of them these 15 minutes' (drawn as now)", async () => {
  const db = memoryHistoryDb();
  const key = newCacheKey();
  const DAY = 86_400_000;
  const balance = { currency: 'BTC', name: 'Trezor', kind: 'crypto' as const, source: 'manual' };
  const at = [2, 1].map((d) => Date.now() - d * DAY);
  for (const [k, t] of at.entries()) {
    await createHistoryStore(db).add(key, { at: t, amounts: new Map([['mine', 0.5]]), prices: new Map([['crypto:BTC', [20_000, 55_000][k]]]),
      sources: ['manual'], complete: true }, new Map([['mine', balance]]));
  }
  const { historyStore } = await restoreWallet(key, db);
  fireEvent.click(await screen.findByRole('button', { name: 'History' }));
  await run(15);
  await waitFor(async () => expect(await pointsOf(historyStore, key)).toHaveLength(3));
  const svg = await waitFor(() => document.querySelector('.allocation .histchart svg') as SVGSVGElement & HTMLElement);
  svg.getBoundingClientRect = () => new DOMRect(0, 0, 600, 300);
  // the first ($10 000), at the left edge
  fireEvent.pointerDown(svg, { clientX: 0, clientY: 150, pointerType: 'mouse', buttons: 1 });
  fireEvent.pointerUp(svg, { pointerType: 'mouse' });
  expect(document.querySelector('.hc-tip')?.textContent).toContain('$10,000.00');
  // (the chart has the third point once the history is read again after it was saved: a moment later than the
  // store has it, more on a busy machine; the point chosen stays chosen meanwhile)
  expect(await screen.findByRole('button', { name: 'Delete this point' }, { timeout: 5_000 })).toBeTruthy();
});

describe('a wallet restored on a device without its history', () => {
  it('opens as usual, keeps its key, and records from then on', async () => {
    const fromBackup = newCacheKey();
    const { historyStore, key } = await restoreWallet(fromBackup);
    expect(await pointsOf(historyStore, fromBackup)).toEqual([]);
    await run(15);
    await waitFor(async () => expect(await pointsOf(historyStore, fromBackup)).toHaveLength(1));
    expect(await key()).toBe(fromBackup);

    // another visit: the history grows
    fireEvent.click(screen.getByTitle('Lock'));
    await screen.findByText('Enter PIN');
    vi.setSystemTime(Date.now() + 20 * 60_000);
    await unlock();
    await run(70); // (the prices may be asked for again only in a minute)
    await waitFor(async () => expect(await pointsOf(historyStore, fromBackup)).toHaveLength(2));
    expect((await pointsOf(historyStore, fromBackup)).map((p) => [...p.amounts])).toEqual([[['mine', 0.5]], [['mine', 0.5]]]);
    expect(await key()).toBe(fromBackup);
  });

  it("doesn't touch the history of the wallet that was here before", async () => {
    const db = memoryHistoryDb();
    const [before, fromBackup] = [newCacheKey(), newCacheKey()];
    const point = { at: Date.now(), amounts: new Map([['x', 7]]), prices: new Map([['BTC', 1]]), sources: ['manual'], complete: true };
    const balance = { currency: 'BTC', name: 'x', kind: 'crypto' as const, source: 'manual' };
    await createHistoryStore(db).add(before, point, new Map([['x', balance]]));
    const { historyStore } = await restoreWallet(fromBackup, db);
    await run(15);
    await waitFor(async () => expect(await pointsOf(historyStore, fromBackup)).toHaveLength(1));
    expect((await pointsOf(historyStore, before)).map((p) => [...p.amounts])).toEqual([[['x', 7]]]);
  });

  it('gets a key when its backup has none (made before there was a history) or a damaged one', async () => {
    for (const inBackup of [undefined, 'not-a-key']) {
      const { historyStore, key } = await restoreWallet(inBackup);
      await run(15);
      await waitFor(async () => expect(await key()).toMatch(/^[A-Za-z0-9+/]{43}=$/));
      const made = await key();
      await waitFor(async () => expect(await pointsOf(historyStore, made)).toHaveLength(1));
      cleanup();
    }
  });

  it('opens and works where no history can be kept, and records once it can', async () => {
    const db = memoryHistoryDb();
    let broken = true;
    const flaky = Object.fromEntries(Object.entries(db).map(([name, f]) => [name, (...args: unknown[]) =>
      broken ? Promise.reject(new Error('no IndexedDB here')) : (f as (...a: unknown[]) => unknown)(...args)])) as unknown as HistoryDb;
    const fromBackup = newCacheKey();
    const { historyStore, key } = await restoreWallet(fromBackup, flaky);
    await run(40);
    expect(screen.getAllByText(/Trezor/).length).toBeGreaterThan(0);
    // nothing was kept while it couldn't be (read past the broken store: once it works, a write that
    // was waiting may land at any moment)
    expect(await pointsOf(createHistoryStore(db), fromBackup)).toEqual([]);
    broken = false;
    await run(40);
    await waitFor(async () => expect(await pointsOf(historyStore, fromBackup)).toHaveLength(1));
    expect(await key()).toBe(fromBackup);
  });
});

it('records nothing in a demo', async () => {
  const add = vi.fn(async () => undefined);
  render(<ColdWallet startInDemoMode properties={{
    storageFactory: inMemoryStorageFactory, userDataStorageFactory: inMemoryUserDataStorageFactory,
    integrationUserDataStorageFactory: inMemoryStorageFactory,
    // (App gives a demo none)
    historyStore: { add, read: vi.fn(), remove: vi.fn() },
  }} />);
  await screen.findByTitle('Settings');
  await pass(90_000);
  expect(add).not.toHaveBeenCalled();
});

it('doesn\'t wait for a history that can\'t be read (no storage here): a saved change view is the treemap at once', async () => {
  const none = () => Promise.reject(new Error('no storage'));
  const db = { ...memoryHistoryDb(), read: none, readAll: none, replace: none } as HistoryDb;
  const settings = Object.assign(new UserSettings(), { chartView: 'change' });
  showApp(await sealUserDataHolder(new UserData('u1', settings, [btc]), await newPinKey('2580')), db);
  await unlock();
  await run(2);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Treemap' }).className).toBe('on'));
  expect(screen.queryByRole('status', { name: 'History loading' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Heatmap' })).toBeNull();
  // (nor History: nothing said to come would)
  expect(screen.queryByRole('button', { name: 'History' })).toBeNull();
});

it('offers a new wallet\'s History and Heatmap from the start, each saying when it will have something', async () => {
  await openWallet();
  await run(2);
  fireEvent.click(await screen.findByRole('button', { name: 'History' }));
  expect((await screen.findByRole('status', { name: 'History: too few points yet' })).textContent).toContain('A point is saved every 15 minutes');
  fireEvent.click(screen.getByRole('button', { name: 'Heatmap' }));
  expect(screen.getByRole('status', { name: 'Heatmap: the history is too young' }).textContent).toContain('18 hours old');
});

it('doesn\'t wait for the history of a key it has just made (a backup without one), but does once that has one', async () => {
  const settings = Object.assign(new UserSettings(), { chartView: 'change' });
  const backup = longBackupToken(await sealUserDataHolder(new UserData('u1', settings, [btc]), await newPinKey('2580')));
  // what Allocation shows, each time it changes: the view on, and the dots while the history is read
  const seen: string[] = [];
  const note = () => {
    const on = [...document.querySelectorAll('.allocation .seg--views button.on')].map((b) => b.textContent).join();
    const s = (on || '-') + (document.querySelector('[aria-label="History loading"]') ? '+dots' : '');
    if (seen[seen.length - 1] !== s) seen.push(s);
  };
  const watch = new MutationObserver((records) => {
    // (dots that came and went before this is called count too)
    if (records.some((r) => [...r.addedNodes].some((n) => n instanceof Element
      && (n.matches('[aria-label="History loading"]') || !!n.querySelector('[aria-label="History loading"]'))))) seen.push('dots');
    note();
  });
  watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  const { key, historyStore } = showApp(initUserDataHolder(new UserData(), true));
  fireEvent.click(await screen.findByRole('checkbox'));
  fireEvent.click(screen.getByText('Import wallet'));
  fireEvent.change(await screen.findByPlaceholderText(/Paste your backup token/), { target: { value: backup } });
  fireEvent.click(screen.getByRole('button', { name: 'Import' }));
  await screen.findByText('Enter backup PIN');
  pin();
  await screen.findByTitle('Settings');
  await waitFor(async () => expect(await key()).toBeTruthy());
  await run(2);
  // (the heatmap kept, saying when there will be a change to show: the history grows here)
  expect(screen.getByRole('button', { name: 'Heatmap' }).className).toBe('on');
  expect(screen.getByRole('status', { name: 'Heatmap: the history is too young' })).toBeInTheDocument();
  expect(seen.some((s) => s.includes('dots'))).toBe(false);

  // days later (the page left open), its history goes back two days: after an unlock, the dots while it is
  // read, not the treemap
  const k = await key();
  const balances = new Map([['mine', { currency: 'BTC', name: 'Trezor', kind: 'crypto' as const, source: 'manual' }]]);
  for (const ago of [2 * 86_400_000, 26 * 3_600_000]) {
    await historyStore.add(k, { at: Date.now() - ago, amounts: new Map([['mine', 0.5]]), prices: new Map([['crypto:BTC', 50_000]]), sources: ['manual'], complete: true }, balances);
  }
  fireEvent.click(screen.getByTitle('Lock'));
  await screen.findByText('Enter PIN');
  seen.length = 0;
  await unlock();
  // (as long as reading it and the prices take, on a slow machine too, short of the 15 seconds after which the
  // treemap would come; the reading and the decrypting given real time as well, which a loaded machine needs)
  await runUntil(() => seen.at(-1) === 'Heatmap', 14_000);
  watch.disconnect();
  expect(seen).not.toContain('Treemap');
  expect(seen.at(-1)).toBe('Heatmap');
});
