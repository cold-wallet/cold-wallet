// Exchange keys in Settings, in the whole app: they are saved apart from switching the exchange on, which happens
// only once it answers with them; what is changed in the wallet meanwhile stays.
import React, { useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import ColdWallet from './ColdWallet';
import inMemoryStorageFactory from '../../web/storage/InMemoryStorageFactory';
import { openUserDataHolder, sealUserDataHolder } from '../services/storedWallet';
import { newPinKey } from '../services/PinVault';
import UserData, { UserSettings } from '../domain/UserData';
import UserDataHolder from '../domain/UserDataHolder';
import type UserDataStorageFactory from '../domain/UserDataStorageFactory';
import ApiResponse from '../domain/ApiResponse';
import AssetDTO, { AssetType } from '../domain/AssetDTO';
import { parseBackupToken } from '../services/userDataValidation';
import binanceApiClient, { AccountInfo, type BinanceSection } from '../integrations/binance/binanceApiClient';
import okxApiClient from '../integrations/okx/okxApiClient';
import monobankApiClient from '../integrations/monobank/monobankApiClient';
import { expectLogs, NO_SOURCES } from '../../testLogs';

expectLogs(NO_SOURCES);

/** the Monobank card's row ("UAH card", its row named "card") */
const cardShown = () => screen.queryAllByText('card', { selector: '.row__name' }).length > 0;

vi.unmock('./ColdWallet');

// each request to an exchange waits until the test answers it
const { asked } = vi.hoisted(() => ({ asked: [] as { exchange: string; key: string; answer: (r: unknown) => void }[] }));
vi.mock('../integrations/ccxt/ccxtConnector', () => ({
  default: {
    loadUserData: (exchange: string, key: string) => new Promise((answer) => asked.push({ exchange, key, answer })),
    getExchanges: () => [], getRequiredCredentials: async () => ['apiKey', 'secret'], getExchangesAsync: async () => [] as string[],
  },
}));

const PIN = '2580';
async function openApp(settings: Partial<UserSettings>, strict = false) {
  let holder = await sealUserDataHolder(new UserData('u1', Object.assign(new UserSettings(), settings), []), await newPinKey(PIN));
  function useHolder() {
    const [value, setValue] = useState(holder);
    holder = value;
    return [value, setValue] as ReturnType<UserDataStorageFactory['createStorage']>;
  }
  const app = <ColdWallet properties={{
    storageFactory: inMemoryStorageFactory,
    userDataStorageFactory: { createStorage: useHolder } as UserDataStorageFactory,
    integrationUserDataStorageFactory: inMemoryStorageFactory,
  }} />;
  render(strict ? <React.StrictMode>{app}</React.StrictMode> : app);
  await screen.findByText('Enter PIN');
  for (const d of PIN) fireEvent.click(screen.getByRole('button', { name: d }));
  fireEvent.click(screen.getByTitle('Confirm'));
  await screen.findByTitle('Settings');
  return async () => (await openUserDataHolder(holder as UserDataHolder, PIN)).data.settings;
}
const openSettings = async () => { fireEvent.click(screen.getByTitle('Settings')); await screen.findByText('Exchanges and banks'); };
const row = (name: string) => within(document.querySelector('.intg-grid') as HTMLElement).getByRole('button', { name }).closest('.intg') as HTMLElement;
const switchOf = (name: string) => row(name).querySelector('.switch') as HTMLElement;
const isOn = (el: Element) => el.classList.contains('on');
const answer = (exchange: string, r: unknown) => act(async () => { asked.filter((a) => a.exchange === exchange).forEach((a) => a.answer(r)); });
const off = { enabled: false, apiKey: 'k', apiSecret: 's', password: null, additionalSetting: null };

beforeEach(() => {
  asked.length = 0;
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
  vi.stubGlobal('ResizeObserver', class { observe() { /* */ } unobserve() { /* */ } disconnect() { /* */ } });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener() { /* */ }, removeEventListener() { /* */ }, addListener() { /* */ }, removeListener() { /* */ } }));
  (['error', 'info', 'warn', 'log'] as const).forEach((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
});
afterEach(() => vi.restoreAllMocks());

const coin = (exchange: string, currency: string) =>
  new AssetDTO(`${exchange}_${currency} SPOT`, currency, '1', `${currency} SPOT`, 8, AssetType.crypto, false, false, false, true, exchange);
const formSwitch = () => document.querySelector('.enable-row .switch') as HTMLElement;
const type = async (label: string, value: string) => fireEvent.change(await screen.findByPlaceholderText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const close = () => fireEvent.click(screen.getByTitle('Close'));
/** the dashboard lists what that exchange holds */
const shows = (text: string) => !!screen.queryAllByText(text).length;

it('two exchanges switched on one after another both go on, each as it answers', async () => {
  const saved = await openApp({ integrations: { kraken: off, bybit: off } });
  await openSettings();
  fireEvent.click(switchOf('Kraken'));
  fireEvent.click(switchOf('Bybit'));
  await waitFor(() => expect(asked).toHaveLength(2));
  await answer('kraken', ApiResponse.success(200, []));
  // (one's answer leaves the other as it was: still asked)
  expect([row('Kraken').textContent, row('Bybit').textContent]).toEqual([expect.stringContaining('API key'), expect.stringContaining('Connecting…')]);
  const { integrations } = await saved();
  expect(integrations.bybit.enabled).toBe(false);
  await answer('bybit', ApiResponse.success(200, []));
  await waitFor(async () => {
    const now = (await saved()).integrations;
    expect([now.kraken.enabled, now.bybit.enabled]).toEqual([true, true]);
  });
  expect([isOn(switchOf('Kraken')), isOn(switchOf('Bybit'))]).toEqual([true, true]);
});

it('one whose keys are turned down is off, and leaves the one switched on after it', async () => {
  await openApp({ integrations: { kraken: off, bybit: off } });
  await openSettings();
  fireEvent.click(switchOf('Kraken'));
  fireEvent.click(switchOf('Bybit'));
  await waitFor(() => expect(asked).toHaveLength(2));
  await answer('kraken', ApiResponse.fail(401, 'no'));
  expect([isOn(switchOf('Kraken')), isOn(switchOf('Bybit'))]).toEqual([false, true]);
  expect(row('Kraken').textContent).toContain('didn’t accept the keys');
  // seen, and Settings closed: not said again
  close();
  await openSettings();
  expect(row('Kraken').textContent).toContain('Keys saved · off');
});

it('one switched off while it is asked stays off when it answers', async () => {
  const saved = await openApp({ integrations: { kraken: off } });
  await openSettings();
  fireEvent.click(switchOf('Kraken'));
  await waitFor(() => expect(asked).toHaveLength(1));
  fireEvent.click(switchOf('Kraken'));
  await answer('kraken', ApiResponse.success(200, [coin('kraken', 'ADA')]));
  expect(isOn(switchOf('Kraken'))).toBe(false);
  expect((await saved()).integrations.kraken.enabled).toBe(false);
  close();
  expect(shows('ADA')).toBe(false);
});

it('keys are saved without asking the exchange; it goes on with Settings closed, and its balances show at once', async () => {
  const saved = await openApp({ integrations: { kraken: off }, monobankIntegrationToken: 't' });
  await openSettings();
  fireEvent.click(row('Kraken'));
  await type('Kraken API key', 'k2');
  await type('Kraken API secret', 's2');
  await waitFor(() => expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(false));
  press('Save');
  await waitFor(async () => expect((await saved()).integrations.kraken).toEqual({ ...off, apiKey: 'k2', apiSecret: 's2' }));
  expect(asked).toHaveLength(0);
  fireEvent.click(formSwitch());
  await waitFor(() => expect(asked.map((a) => a.key)).toEqual(['k2']));
  close();
  await answer('kraken', ApiResponse.success(200, [coin('kraken', 'ADA')]));
  await waitFor(() => expect(shows('ADA')).toBe(true));
  expect(asked).toHaveLength(1); // (the answer it went on with is its balances: not asked for twice)
  await waitFor(async () => expect((await saved()).integrations.kraken.enabled).toBe(true));
});

it('turned down after Settings was closed, it says so when Settings is opened', async () => {
  await openApp({ integrations: { kraken: off } });
  await openSettings();
  fireEvent.click(switchOf('Kraken'));
  await waitFor(() => expect(asked).toHaveLength(1));
  close();
  await answer('kraken', ApiResponse.fail(401, 'no'));
  await openSettings();
  expect(row('Kraken').textContent).toContain('didn’t accept the keys');
});

it('the keys of one that is on are changed by switching it off, and its balances go then', async () => {
  const info = (amount: string) => ApiResponse.success(200, {
    data: { accounts: [new AssetDTO('monobank_a', 'UAH', amount, 'UAH card', 2, AssetType.fiat, false, true)], jars: [] }, unread: [],
  }) as never;
  const ask = vi.spyOn(monobankApiClient, 'getUserInfo').mockResolvedValue(info('10'));
  const saved = await openApp({ monobankIntegrationEnabled: true, monobankIntegrationToken: 'old' });
  await waitFor(() => expect(cardShown()).toBe(true));
  await openSettings();
  fireEvent.click(row('Monobank'));
  expect((await screen.findByPlaceholderText('Monobank API token') as HTMLInputElement).readOnly).toBe(true);
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  fireEvent.click(formSwitch());
  await type('Monobank API token', 'new');
  press('Save');
  let answerNew: (r: never) => void = () => undefined;
  ask.mockReturnValueOnce(new Promise((r) => { answerNew = r; }));
  fireEvent.click(formSwitch());
  await waitFor(() => expect(ask).toHaveBeenLastCalledWith('new'));
  close();
  expect(cardShown()).toBe(false); // (nothing of the old token's account meanwhile)
  await act(async () => answerNew(info('20')));
  await waitFor(() => expect(cardShown()).toBe(true));
  await waitFor(async () => {
    const settings = await saved();
    expect([settings.monobankIntegrationEnabled, settings.monobankIntegrationToken]).toEqual([true, 'new']);
  });
});

it('removed keys are gone from the wallet, and a backup made then has none', async () => {
  const saved = await openApp({ integrations: { kraken: off }, binanceIntegrationApiKey: 'k', binanceIntegrationApiSecret: 's' });
  await openSettings();
  fireEvent.click(row('Binance'));
  press('Remove keys');
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Remove the Binance keys?' })).getByRole('button', { name: 'Remove' }));
  expect(row('Binance').textContent).toContain('Not connected');
  await waitFor(async () => {
    const settings = await saved();
    expect([settings.binanceIntegrationApiKey, settings.binanceIntegrationApiSecret]).toEqual([null, null]);
    expect(settings.integrations.kraken.apiKey).toBe('k');
  });
  fireEvent.click(screen.getByRole('button', { name: /^Export/ }));
  const token = await waitFor(() => {
    const made = document.querySelector('.token-box code')?.textContent?.trim();
    expect(made).toBeTruthy();
    return made as string;
  });
  const backup = await parseBackupToken(token, PIN);
  if (!backup.ok) throw new Error(backup.error);
  const { settings } = backup.wallet.data;
  expect([settings.binanceIntegrationApiKey, settings.integrations.kraken.apiKey]).toEqual([null, 'k']);
});

it('with other keys, nothing of the account they were changed from is shown while the rest loads', async () => {
  const of = (part: string, currency: string) => [new AssetDTO(`okx_${part}_${currency}`, currency, '1', `${currency} ${part} OKX`, 8, AssetType.crypto, false, false, true)];
  vi.spyOn(okxApiClient, 'fetchCurrencies').mockResolvedValue(ApiResponse.success(200,
    Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`C${i}`, { symbol: `C${i}`, precision: 8 }]))) as never);
  const spot = vi.spyOn(okxApiClient, 'fetchSpotBalances').mockResolvedValue(of('spot', 'ADA'));
  const sub = vi.spyOn(okxApiClient, 'fetchSubAccountBalances').mockResolvedValue(of('sub', 'XTZ'));
  await openApp({ okxIntegrationEnabled: true, okxIntegrationApiKey: 'k', okxIntegrationApiSecret: 's', okxIntegrationPassPhrase: 'p', okxIntegrationSubAccountName: 'mine' });
  await waitFor(() => expect([shows('ADA'), shows('XTZ')]).toEqual([true, true]));
  await openSettings();
  fireEvent.click(row('OKX'));
  fireEvent.click(formSwitch());
  await type('OKX API key', 'another');
  press('Save');
  spot.mockResolvedValue(of('spot', 'DOT'));
  sub.mockReturnValue(new Promise(() => undefined)); // (still loading)
  fireEvent.click(formSwitch());
  await waitFor(() => expect(sub).toHaveBeenLastCalledWith(expect.objectContaining({ apiKey: 'another' }), 'mine', expect.anything()));
  close();
  expect([shows('DOT'), shows('ADA'), shows('XTZ')]).toEqual([true, false, false]);
});

it('with other keys, none of Binance\'s other accounts read with the old ones is shown, nor the old refusal said', async () => {
  const held = (id: string, currency: string) => new AssetDTO(id, currency, '1', currency, 8, AssetType.crypto, true);
  vi.spyOn(binanceApiClient, 'fetchBinanceCurrencies').mockResolvedValue(ApiResponse.success(200,
    Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`C${i}`, { symbol: `C${i}`, precision: 8 }]))) as never);
  const ask = vi.spyOn(binanceApiClient, 'getUserInfoAsync').mockImplementation(async (key, _s, _c, data, sections, onSection) => {
    const info = { ...(data || new AccountInfo()) } as AccountInfo;
    for (const section of sections as Set<BinanceSection>) {
      if (key === 'bad') { onSection?.(section, info, Object.assign(new Error('no'), { code: -2015 })); continue; }
      if (key === 'another' && section !== 'spot') return info; // (still loading)
      if (section === 'funding') info.funding = [held('binance_funding_ADA', 'ADA')];
      onSection?.(section, { ...info });
    }
    return info;
  });
  await openApp({ binanceIntegrationEnabled: true, binanceIntegrationApiKey: 'k', binanceIntegrationApiSecret: 's' });
  await waitFor(() => expect(shows('ADA')).toBe(true));
  await openSettings();
  fireEvent.click(row('Binance'));
  fireEvent.click(formSwitch());
  await type('Binance API key', 'bad');
  press('Save');
  fireEvent.click(formSwitch());
  await screen.findByText(/didn’t accept the keys/);
  await type('Binance API key', 'another');
  press('Save');
  expect(screen.queryByText(/didn’t accept the keys/)).toBeNull();
  fireEvent.click(formSwitch());
  await waitFor(() => expect(isOn(formSwitch()) && !screen.queryByText('Connecting…')).toBe(true));
  expect(ask.mock.calls.some((c) => c[0] === 'another')).toBe(true);
  close();
  expect(shows('ADA')).toBe(false);
});

// (as in development too, where React takes everything off and puts it back once)
it.each([false, true])('one turned down while another\'s settings are open says so the next time, also after an earlier refusal was seen (StrictMode: %s)', async (strict) => {
  await openApp({ integrations: { kraken: off, bybit: off } }, strict);
  await openSettings();
  fireEvent.click(switchOf('Kraken'));
  await waitFor(() => expect(asked).toHaveLength(1));
  await answer('kraken', ApiResponse.fail(401, 'no'));
  expect(row('Kraken').textContent).toContain('didn’t accept the keys');
  fireEvent.click(switchOf('Kraken'));
  await waitFor(() => expect(asked).toHaveLength(2));
  fireEvent.click(row('Bybit'));
  await screen.findByPlaceholderText('Bybit API key');
  await answer('kraken', ApiResponse.fail(401, 'no'));
  close();
  await openSettings();
  expect(row('Kraken').textContent).toContain('didn’t accept the keys');
  close();
  await openSettings();
  expect(row('Kraken').textContent).toContain('Keys saved · off');
});
