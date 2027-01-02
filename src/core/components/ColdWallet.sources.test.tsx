// Every source of balances of the open wallet, through the whole app (Binance, OKX, Monobank and a ccxt exchange):
// each is read once the wallet opens, a backup imported in its place takes all of theirs away, and the refresh
// buttons: "Refresh all" asks every source and the prices again, a source's button only that source, a holding's
// only the part of the exchange it was read from.
import React, { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ColdWallet from './ColdWallet';
import inMemoryStorageFactory from '../../web/storage/InMemoryStorageFactory';
import { sealUserDataHolder } from '../services/storedWallet';
import { longBackupToken } from '../services/backupToken';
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
import { expectLogs, NO_SOURCES } from '../../testLogs';

expectLogs(NO_SOURCES);

/** the Monobank card's row ("UAH card", its row named "card") */
const cardShown = () => screen.queryAllByText('card', { selector: '.row__name' }).length > 0;

vi.unmock('./ColdWallet');
const { ccxtLoad } = vi.hoisted(() => ({ ccxtLoad: vi.fn() }));
vi.mock('../integrations/ccxt/ccxtConnector', () => ({
  default: { loadUserData: ccxtLoad, getExchanges: () => [], getRequiredCredentials: async () => ['apiKey', 'secret'], getExchangesAsync: vi.fn(async () => [] as string[]) },
}));

const sol = new AssetDTO('kraken_SOL SPOT', 'SOL', '3', 'SOL SPOT', 8, AssetType.crypto, false, false, false, true, 'kraken');
const binanceBtc = new AssetDTO('binance_spot_BTC', 'BTC', '0.25', 'BTC', 8, AssetType.crypto, true);
const okxAda = new AssetDTO('okx_spot_ADA', 'ADA', '2', 'ADA spot OKX', 8, AssetType.crypto, false, false, true);
const monobankCard = new AssetDTO('monobank_a', 'UAH', '1000', 'UAH card', 2, AssetType.fiat, false, true);
/** keys that are asked and never answer (a source still loading) */
const SLOW = 'slow-key';
const never = () => new Promise<never>(() => undefined);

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
  vi.spyOn(binanceApiClient, 'getUserInfoAsync').mockImplementation(async (key, _secret, _currencies, latest, sections, onSection) => {
    const asked = [...(sections ?? [])];
    binanceAsked.push(asked);
    if (key === SLOW) return never();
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
  vi.spyOn(okxApiClient, 'fetchSpotBalances').mockImplementation(async (credentials) =>
    (credentials.apiKey === SLOW ? never() : [okxAda]));
  for (const part of ['fetchSubAccountBalances', 'fetchFundingBalances', 'fetchEarnBalances', 'fetchOnchainBalances'] as const) {
    vi.spyOn(okxApiClient, part).mockResolvedValue([]);
  }
  vi.spyOn(monobankApiClient, 'getUserInfo').mockImplementation(async (token) => (token === SLOW ? never()
    : ApiResponse.success(200, { data: { accounts: [monobankCard], jars: [] }, unread: [] }) as never));
  vi.spyOn(coinGeckoApi, 'fetchCurrencies').mockResolvedValue(ApiResponse.fail(0, 'offline') as never);
  vi.spyOn(coinGeckoApi, 'fetchFiatRates').mockResolvedValue(ApiResponse.fail(0, 'offline') as never);
  // (rates that came are fresh for minutes; these never come, see "Refresh all")
  vi.spyOn(monobankApiClient, 'fetchMonobankRatesAndCurrencies').mockResolvedValue(ApiResponse.fail(0, 'offline') as never);
  ccxtLoad.mockReset();
  ccxtLoad.mockImplementation(async (_exchange: string, key: string) => (key === SLOW ? never() : ApiResponse.success(200, [sol])));
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
/** as the app runs for `seconds` */
const run = async (seconds: number) => { for (let i = 0; i < seconds; i++) await pass(1_000); };

/** Binance, OKX, Monobank and Kraken switched on, each with `key` */
function allOn(key: string) {
  const settings = new UserSettings();
  settings.binanceIntegrationEnabled = true;
  settings.binanceIntegrationApiKey = key;
  settings.binanceIntegrationApiSecret = 'test-secret';
  settings.okxIntegrationEnabled = true;
  settings.okxIntegrationApiKey = key;
  settings.okxIntegrationApiSecret = 'test-secret';
  settings.okxIntegrationPassPhrase = 'test-pass';
  settings.monobankIntegrationEnabled = true;
  settings.monobankIntegrationToken = key;
  settings.integrations = { kraken: { enabled: true, apiKey: key, apiSecret: 'test-secret', password: null, additionalSetting: null } };
  return settings;
}

/** what each source holds, as the dashboard shows it */
const shown = () => ({
  binance: !!screen.queryByRole('button', { name: 'Refresh BTC' }),
  okx: screen.queryAllByText('ADA').length > 0,
  monobank: cardShown(),
  kraken: screen.queryAllByText('SOL').length > 0,
});

/** A wallet with Binance, OKX, Monobank and Kraken switched on, unlocked, with what they hold on screen; then
 *  `seconds` go by, so that nothing of it is fresh any more (a refresh of what was just loaded asks nobody). */
async function openWallet(seconds = 75) {
  let stored: UserDataHolder = await sealUserDataHolder(new UserData('u1', allOn('test-key'), []), await newPinKey('2580'));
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
  await waitFor(() => expect(shown()).toEqual({ binance: true, okx: true, monobank: true, kraken: true }));
  await run(seconds);
}

/** what is asked within a moment after `click` (polls are a minute apart: none falls in it) */
async function askedAfter(click: () => void) {
  const binancePrices = vi.mocked(binanceApiClient.fetchBinancePrices).mock.calls.length;
  const okxPrices = vi.mocked(okxApiClient.fetchPrices).mock.calls.length;
  const monobankRates = vi.mocked(monobankApiClient.fetchMonobankRatesAndCurrencies).mock.calls.length;
  const okxSpot = vi.mocked(okxApiClient.fetchSpotBalances).mock.calls.length;
  const monobank = vi.mocked(monobankApiClient.getUserInfo).mock.calls.length;
  binanceAsked = [];
  ccxtLoad.mockClear();
  click();
  await pass(500);
  return {
    binancePrices: vi.mocked(binanceApiClient.fetchBinancePrices).mock.calls.length - binancePrices,
    okxPrices: vi.mocked(okxApiClient.fetchPrices).mock.calls.length - okxPrices,
    monobankRates: vi.mocked(monobankApiClient.fetchMonobankRatesAndCurrencies).mock.calls.length - monobankRates,
    binance: binanceAsked.flat().sort(),
    // (a coin asked for alone, by its code; the whole trading account: 'spot')
    okx: vi.mocked(okxApiClient.fetchSpotBalances).mock.calls.slice(okxSpot).map((call) => call[2] ?? 'spot'),
    monobank: vi.mocked(monobankApiClient.getUserInfo).mock.calls.length - monobank,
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
  expect(asked.okx).toContain('spot');
  expect(asked.monobank).toBe(1);
  expect(asked.exchanges).toEqual(['kraken']);
});

it('a source\'s button asks only that source, and no prices', async () => {
  await openWallet();
  const none = { binancePrices: 0, okxPrices: 0, monobankRates: 0, binance: [], okx: [], monobank: 0, exchanges: [] };
  const click = (name: string) => askedAfter(() => fireEvent.click(screen.getByRole('button', { name })));
  expect(await click('Refresh Kraken')).toEqual({ ...none, exchanges: ['kraken'] });
  const binance = await click('Refresh Binance');
  expect({ ...binance, binance: [] }).toEqual(none);
  expect(binance.binance).toContain('spot');
  expect(await click('Refresh OKX')).toEqual({ ...none, okx: ['spot'] });
  expect(await click('Refresh Monobank')).toEqual({ ...none, monobank: 1 });
});

it('a holding\'s button asks only the part of the exchange it was read from', async () => {
  await openWallet();
  const none = { binancePrices: 0, okxPrices: 0, monobankRates: 0, binance: [], okx: [], monobank: 0, exchanges: [] };
  const click = (name: string) => askedAfter(() => fireEvent.click(screen.getByRole('button', { name })));
  expect(await click('Refresh BTC')).toEqual({ ...none, binance: ['spot'] });
  expect(await click('Refresh ADA')).toEqual({ ...none, okx: ['ADA'] });
});

it('a backup imported in Settings takes the balances of every source away, and its own are read with its keys', async () => {
  await openWallet(0);
  // (the backup's sources are all still loading)
  const backup = longBackupToken(await sealUserDataHolder(new UserData('u2', allOn(SLOW), []), await newPinKey('2580')));
  fireEvent.click(screen.getByTitle('Settings'));
  fireEvent.click(await screen.findByText('Import'));
  fireEvent.change(await screen.findByPlaceholderText(/Paste your backup token/), { target: { value: backup } });
  fireEvent.click(screen.getByText('Restore'));
  await screen.findByText('Enter backup PIN');
  for (const d of '2580') fireEvent.click(screen.getByRole('button', { name: d }));
  fireEvent.click(screen.getByTitle('Confirm'));
  await waitFor(() => {
    expect(vi.mocked(binanceApiClient.getUserInfoAsync).mock.calls.at(-1)?.[0]).toBe(SLOW);
    expect(vi.mocked(okxApiClient.fetchSpotBalances).mock.calls.at(-1)?.[0].apiKey).toBe(SLOW);
    expect(vi.mocked(monobankApiClient.getUserInfo)).toHaveBeenLastCalledWith(SLOW);
    expect(ccxtLoad.mock.calls.at(-1)?.slice(0, 2)).toEqual(['kraken', SLOW]);
  });
  expect(shown()).toEqual({ binance: false, okx: false, monobank: false, kraken: false });
});
