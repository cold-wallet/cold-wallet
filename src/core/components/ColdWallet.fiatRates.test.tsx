// The open wallet prices fiat by CoinGecko's exchange rates while they are young, by Monobank's once they
// are old (see services/fiatRateSource), and says "may be outdated" only when the rates in use are.
import React, { useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

const HOUR = 60 * 60_000;
// 4 000 EUR: $5 000.00 by CoinGecko's rate ($1.25), $4 444.44 by Monobank's (50 UAH / 45 UAH)
const savings = new AssetDTO('savings', 'EUR', '4000', 'Savings', 2, AssetType.fiat);
const BY_COINGECKO = '$5,000.00';
const BY_MONOBANK = '$4,444.44';
const coinGeckoRates = Object.fromEntries(['USD', 'EUR', 'GBP', 'PLN', 'UAH', 'JPY', 'CHF', 'CAD', 'AUD', 'SEK']
  .map((code) => [code, code === 'EUR' ? 1.25 : 1]));

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() { /* nothing to measure */ } unobserve() { /* nothing */ } disconnect() { /* nothing */ } });
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const many = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`C${i}`, { symbol: `C${i}`, precision: 8 }]));
  vi.spyOn(binanceApiClient, 'fetchBinancePrices').mockResolvedValue(ApiResponse.success(200, { BTCUSDT: '60000' }));
  vi.spyOn(binanceApiClient, 'fetchBinanceCurrencies').mockResolvedValue(ApiResponse.success(200, many));
  vi.spyOn(okxApiClient, 'fetchPrices').mockResolvedValue(ApiResponse.success(200, { 'BTC-USDT': '60000' }));
  vi.spyOn(okxApiClient, 'fetchCurrencies').mockResolvedValue(ApiResponse.success(200, many));
  vi.spyOn(coinGeckoApi, 'fetchCurrencies').mockResolvedValue(ApiResponse.fail(0, 'offline') as never);
  // CoinGecko doesn't answer now (it rate-limits): its rates are those saved on an earlier visit
  vi.spyOn(coinGeckoApi, 'fetchFiatRates').mockResolvedValue(ApiResponse.fail(429, 'Too Many Requests') as never);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function monobank(answers: boolean) {
  const fiat = (code: string) => ({ code }) as never;
  vi.spyOn(monobankApiClient, 'fetchMonobankRatesAndCurrencies').mockResolvedValue(answers
    ? ApiResponse.success(200, {
      rates: [{ currencyCodeA: 978, currencyCodeB: 980, rateBuy: 50 }, { currencyCodeA: 840, currencyCodeB: 980, rateBuy: 45 }],
      currencies: { EUR: fiat('EUR'), USD: fiat('USD'), UAH: fiat('UAH') },
    }) as never
    : ApiResponse.fail(0, 'offline') as never);
}

/** The wallet with EUR savings (or what is `held`) opened, on a device with CoinGecko's rates saved `age` ago. */
async function openWallet(age: number, held: AssetDTO[] = [savings]) {
  const market = new InMemoryStorage();
  market.setItem('coinGeckoFiatRates', JSON.stringify(coinGeckoRates));
  market.setItem('coinGeckoFiatRatesAt', JSON.stringify(Date.now() - age));
  const [repo, nullable] = StorageRepositoryFactory(market);
  const storageFactory: StorageFactory = { createStorage: repo, createStorageNullable: nullable };
  const integrations = StorageRepositoryFactory(new InMemoryStorage());
  let stored: UserDataHolder = await sealUserDataHolder(new UserData('u1', new UserSettings(), held), await newPinKey('2580'));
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
/** past the minute after which a source that hasn't answered makes the sums "may be outdated" */
const sourcesGiveUp = () => act(async () => { await vi.advanceTimersByTimeAsync(SYNC_GIVE_UP + 1_000); });

describe('fiat, while CoinGecko doesn\'t answer', () => {
  it('is priced by its rates saved 20 minutes ago, and isn\'t "outdated"', async () => {
    monobank(true);
    await openWallet(20 * 60_000);
    await waitFor(() => expect(total()).toBe(BY_COINGECKO));
    await sourcesGiveUp();
    expect(total()).toBe(BY_COINGECKO);
    expect(screen.queryByText('may be outdated')).toBeNull();
  });

  it('is priced by Monobank\'s fresh rates once CoinGecko\'s are 7 hours old, and isn\'t "outdated"', async () => {
    monobank(true);
    await openWallet(7 * HOUR);
    await waitFor(() => expect(total()).toBe(BY_MONOBANK));
    await sourcesGiveUp();
    expect(screen.queryByText('may be outdated')).toBeNull();
  });

  it('is priced by CoinGecko\'s old rates while Monobank doesn\'t answer either, and says so', async () => {
    monobank(false);
    await openWallet(7 * HOUR);
    await waitFor(() => expect(total()).toBe(BY_COINGECKO));
    await sourcesGiveUp();
    expect(total()).toBe(BY_COINGECKO);
    expect(screen.getByText('may be outdated')).not.toBeNull();
  });
});

describe('a fiat Monobank has no rate for', () => {
  // 100 CHF: $100.00 by CoinGecko's rate; Monobank (see above) has none
  const francs = new AssetDTO('francs', 'CHF', '100', 'Francs', 2, AssetType.fiat);

  it('keeps CoinGecko\'s old rate once the others are priced by Monobank\'s, and is called outdated', async () => {
    monobank(true);
    await openWallet(7 * HOUR, [savings, francs]);
    // (the euros by Monobank's all the same)
    await waitFor(() => expect(total()).toBe('$4,544.44'));
    expect(screen.queryByText('may be outdated')).toBeNull();
    await sourcesGiveUp();
    expect(total()).toBe('$4,544.44');
    expect(screen.getByText('may be outdated')).not.toBeNull();
  });

  it('isn\'t outdated while CoinGecko\'s rates are young', async () => {
    monobank(true);
    await openWallet(20 * 60_000, [savings, francs]);
    await waitFor(() => expect(total()).toBe('$5,100.00'));
    await sourcesGiveUp();
    expect(screen.queryByText('may be outdated')).toBeNull();
  });
});

describe('Add asset, while Monobank doesn\'t answer', () => {
  it('finds every currency CoinGecko has a rate for, and counts one added', async () => {
    monobank(false);
    await openWallet(20 * 60_000);
    fireEvent.click(document.querySelector('.addbtn') as HTMLElement);
    fireEvent.change(screen.getByPlaceholderText(/Search currencies/), { target: { value: 'franc' } });
    fireEvent.click(await screen.findByText('Swiss franc', { selector: '.asset-li__name' }));
    fireEvent.change(document.querySelector('.dialog input') as HTMLInputElement, { target: { value: '100' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByText('Add asset'));
    await waitFor(() => expect(total()).toBe('$5,100.00'));
  });
});
