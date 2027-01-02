// Stocks through the whole app: one looked for, added with the price it has now, counted, and asked for again.
import React, { useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import ColdWallet from './ColdWallet';
import inMemoryStorageFactory from '../../web/storage/InMemoryStorageFactory';
import { sealUserDataHolder } from '../services/storedWallet';
import { newPinKey } from '../services/PinVault';
import UserData, { UserSettings } from '../domain/UserData';
import type UserDataHolder from '../domain/UserDataHolder';
import type UserDataStorageFactory from '../domain/UserDataStorageFactory';
import ApiResponse from '../domain/ApiResponse';
import AssetDTO, { AssetType } from '../domain/AssetDTO';
import coinGecko from '../integrations/coingecko/apiClient';
import binanceStocks from '../integrations/stocks/binanceStocks';
import gateStocks from '../integrations/stocks/gateStocks';
import type { Stock, StockPrices } from '../integrations/stocks/stocks';
import { expectLogs, NO_SOURCES } from '../../testLogs';

expectLogs(NO_SOURCES);

// setupTests replaces ColdWallet with a stub for the other tests; this one needs the real thing.
vi.unmock('./ColdWallet');
vi.mock('../integrations/ccxt/ccxtConnector', () => ({
  default: { loadUserData: vi.fn(), getExchanges: () => [], getRequiredCredentials: async () => ['apiKey', 'secret'], getExchangesAsync: vi.fn(async () => [] as string[]) },
}));

const LIST: Stock[] = [
  { id: 'apple', ticker: 'AAPL', name: 'Apple', type: 'stock' }, { id: 'vanguard-voo', ticker: 'VOO', name: 'Vanguard S&P 500 ETF', type: 'etf' },
  ...Array.from({ length: 600 }, (_, i): Stock => ({ id: 'p' + i, ticker: 'P' + i, name: 'Paper ' + i, type: 'stock' })),
];
const coin = (id: string, code: string) => ({ id, symbol: code.toLowerCase(), name: id });
const COINS = { SOL: coin('solana', 'SOL'), BTC: coin('bitcoin', 'BTC'), ...Object.fromEntries(Array.from({ length: 1100 }, (_, i) => ['C' + i, coin('c' + i, 'C' + i)])) };
let prices: StockPrices;
const ask = () => vi.spyOn(coinGecko, 'fetchStockPrices').mockImplementation(async (ids) =>
  ApiResponse.success(200, Object.fromEntries(ids.filter((id) => prices[id]).map((id) => [id, prices[id]]))));
beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() { /* never resized here */ } unobserve() { /* */ } disconnect() { /* */ } });
});
afterAll(() => { vi.unstubAllGlobals(); });
beforeEach(() => {
  prices = { apple: { usd: 200, busy: true, at: Date.now() }, 'vanguard-voo': { usd: 600, busy: false, at: Date.now() } };
  // (CoinGecko answers whatever else it is asked: after a failure it is left alone for a while, see its gate)
  vi.spyOn(coinGecko, 'fetchPrices').mockResolvedValue(ApiResponse.success(200, {}));
  vi.spyOn(coinGecko, 'fetchFiatRates').mockResolvedValue(ApiResponse.success(200, { USD: 1, EUR: 1.25 }));
  vi.spyOn(coinGecko, 'fetchCurrencies').mockResolvedValue(ApiResponse.success(200, { currencies: COINS, tokens: {}, rest: {} }) as never);
  vi.spyOn(coinGecko, 'fetchMarketCaps').mockResolvedValue(ApiResponse.success(200, {}) as never);
  vi.spyOn(binanceStocks, 'fetchContracts').mockResolvedValue(ApiResponse.fail(451, 'not here'));
  vi.spyOn(gateStocks, 'fetchContracts').mockResolvedValue(ApiResponse.fail(403, 'not here'));
});
afterEach(() => { vi.restoreAllMocks(); });

async function start(assets: AssetDTO[] = []) {
  const sealed = await sealUserDataHolder(new UserData('u1', new UserSettings(), assets), await newPinKey('2580'));
  function useHolder() { return useState<UserDataHolder>(sealed); }
  render(<ColdWallet properties={{
    storageFactory: inMemoryStorageFactory,
    userDataStorageFactory: { createStorage: useHolder } as unknown as UserDataStorageFactory,
    integrationUserDataStorageFactory: inMemoryStorageFactory,
  }} />);
  await screen.findByText('Enter PIN');
  for (const d of '2580') fireEvent.click(screen.getByRole('button', { name: d }));
  fireEvent.click(screen.getByTitle('Confirm'));
  await screen.findByTitle('Settings');
}
const row = (name: string) => [...document.querySelectorAll<HTMLElement>('.list .row')].find((r) => r.querySelector('.row__name')?.textContent === name) as HTMLElement;
const text = (e: Element | null) => (e?.textContent ?? '').replace(/\u00A0/g, ' ').trim();
const worth = (name: string) => text(row(name)?.querySelector('.row__amt'));
const field = (label: string) => screen.getByText(label, { selector: 'label' }).parentElement?.querySelector('input') as HTMLInputElement;
const under = () => text(document.querySelector('.stock-worth'));
const usd = new AssetDTO('cash', 'USD', '1000', 'Cash', 2, AssetType.fiat);
const held = (id: string, ticker: string, amount: string, name: string, type: 'stock' | 'etf' = 'stock') =>
  Object.assign(new AssetDTO('h-' + id, ticker, amount, name, 8, AssetType.stock), { stock: { id, type } });

async function openAdd(query: string) {
  fireEvent.click(document.querySelector('.addbtn') as HTMLElement);
  fireEvent.change(screen.getByPlaceholderText(/Search currencies/), { target: { value: query } });
}

describe('a stock', () => {
  // (first: the list, once here, is kept in this file's storage)
  it('can\'t be looked for while the list isn\'t here, and that is said', async () => {
    vi.spyOn(coinGecko, 'fetchStocks').mockResolvedValue(ApiResponse.fail(429, 'too many'));
    await start([usd]);
    await openAdd('apple inc');
    expect(await screen.findByText(/stocks and funds couldn’t be loaded/, {}, { timeout: 4000 })).toBeTruthy();
  });

  it('is found, shows its price before it is added, and is counted', async () => {
    vi.spyOn(coinGecko, 'fetchStocks').mockResolvedValue(ApiResponse.success(200, LIST));
    const asked = ask();
    await start([usd]);
    await openAdd('apple');
    const found = await screen.findByText('AAPL', { selector: '.asset-li__code' }, { timeout: 4000 });
    expect(text(found.closest('.asset-li'))).toContain('Stock');
    expect(asked).not.toHaveBeenCalled();
    fireEvent.click(found);
    expect(field('Name').value).toBe('Apple');
    await waitFor(() => expect(under()).toBe('$200.00 each'), { timeout: 4000 });
    fireEvent.change(field('How many'), { target: { value: '1.5' } });
    expect(under()).toBe('$300.00 · $200.00 each');
    fireEvent.click(within(screen.getByRole('dialog')).getByText('Add asset'));
    expect(worth('Apple')).toBe('$300.00');
    expect([...document.querySelectorAll('.statcard .kpi__lbl')].map(text)).toEqual(['Fiat', 'Stocks']);
    expect(text(document.querySelector('.kpi--total .kpi__val'))).toBe('$1,300.00');
  });

  it('hardly traded is said to be only about right', async () => {
    ask();
    await start([usd, held('vanguard-voo', 'VOO', '2', 'Vanguard', 'etf')]);
    await waitFor(() => expect(worth('Vanguard')).toBe('≈ $1,200.00'), { timeout: 4000 });
    fireEvent.click(within(row('Vanguard')).getByTitle('Edit'));
    expect(under()).toBe('≈ $1,200.00 · about $600.00 eachApproximate price: on the stock exchange it may be different.');
    expect(text(document.querySelector('.sel-chip__code'))).toBe('VOO · fund');
    // (edited, it is still the same paper: its price goes on coming)
    fireEvent.change(field('How many'), { target: { value: '3' } });
    fireEvent.click(screen.getByText('Save'));
    expect(worth('Vanguard')).toBe('≈ $1,800.00');
  });

  it('nobody has a price of says so, once it was asked for; Refresh asks again', async () => {
    const asked = ask();
    prices = {};
    await start([usd, held('apple', 'AAPL', '10', 'Apple')]);
    expect(row('Apple').querySelector('.pending')).not.toBeNull();
    await waitFor(() => expect(worth('Apple')).toBe('no price'), { timeout: 4000 });
    const before = asked.mock.calls.length;
    prices = { apple: { usd: 210, busy: true, at: Date.now() } };
    // (a minute later: what has just come isn't asked for again)
    const clock = Date.now.bind(Date);
    vi.spyOn(Date, 'now').mockImplementation(() => clock() + 60_000);
    await act(async () => { fireEvent.click(screen.getByTitle(/^Refresh all/)); });
    await waitFor(() => expect(asked.mock.calls.length).toBeGreaterThan(before), { timeout: 4000 });
    await waitFor(() => expect(worth('Apple')).toBe('$2,100.00'), { timeout: 4000 });
  });

  it('isn\'t priced as a coin of its ticker, nor asked for among the coins', async () => {
    prices = {};
    ask();
    const coins = vi.mocked(coinGecko.fetchPrices);
    await start([usd, new AssetDTO('coin', 'BTC', '1', 'Trezor', 8, AssetType.crypto), held('sol-inc', 'SOL', '1', 'Emeren')]);
    await waitFor(() => expect(worth('Emeren')).toBe('no price'), { timeout: 4000 });
    // (the coin held is asked for, so the coins' turn has come)
    await waitFor(() => expect(JSON.stringify(coins.mock.calls)).toContain('bitcoin'), { timeout: 4000 });
    expect(JSON.stringify(coins.mock.calls)).not.toContain('solana');
  });
});
