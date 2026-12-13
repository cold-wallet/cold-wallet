// Saving and checking exchange keys in Settings, in the whole app: what is changed in the wallet while a check is
// on its way stays, and the switches and fields show what was saved.
import React, { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ColdWallet from './ColdWallet';
import inMemoryStorageFactory from '../../web/storage/InMemoryStorageFactory';
import { openUserDataHolder, sealUserDataHolder } from '../services/UserDataService';
import { newPinKey } from '../services/PinVault';
import UserData, { UserSettings } from '../domain/UserData';
import UserDataHolder from '../domain/UserDataHolder';
import type UserDataStorageFactory from '../domain/UserDataStorageFactory';
import ApiResponse from '../domain/ApiResponse';
import monobankApiClient from '../integrations/monobank/monobankApiClient';

vi.unmock('./ColdWallet');

// each check of an exchange waits until the test answers it
const { asked } = vi.hoisted(() => ({ asked: [] as { exchange: string; key: string; answer: (r: unknown) => void }[] }));
vi.mock('../integrations/ccxt/ccxtConnector', () => ({
  default: {
    loadUserData: (exchange: string, key: string) => new Promise((answer) => asked.push({ exchange, key, answer })),
    getExchanges: () => [], getExchangesAsync: async () => [] as string[],
  },
}));

const PIN = '2580';
async function openApp(settings: Partial<UserSettings>) {
  let holder = await sealUserDataHolder(new UserData('u1', Object.assign(new UserSettings(), settings), []), await newPinKey(PIN));
  function useHolder() {
    const [value, setValue] = useState(holder);
    holder = value;
    return [value, setValue] as ReturnType<UserDataStorageFactory['createStorage']>;
  }
  render(<ColdWallet properties={{
    storageFactory: inMemoryStorageFactory,
    userDataStorageFactory: { createStorage: useHolder } as UserDataStorageFactory,
    integrationUserDataStorageFactory: inMemoryStorageFactory,
  }} />);
  await screen.findByText('Enter PIN');
  for (const d of PIN) fireEvent.click(screen.getByRole('button', { name: d }));
  fireEvent.click(screen.getByTitle('Confirm'));
  await screen.findByTitle('Settings');
  return async () => (await openUserDataHolder(holder as UserDataHolder, PIN)).data.settings;
}
const openSettings = async () => { fireEvent.click(screen.getByTitle('Settings')); await screen.findByText('Monobank'); };
const row = (name: string) => screen.getByText(name).closest('.intg') as HTMLElement;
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

it('two exchanges switched on one after another both stay on', async () => {
  const saved = await openApp({ integrations: { kraken: off, bybit: off } });
  await openSettings();
  fireEvent.click(switchOf('Kraken'));
  fireEvent.click(switchOf('Bybit'));
  await waitFor(() => expect(asked).toHaveLength(2));
  await answer('kraken', ApiResponse.success(200, []));
  await answer('bybit', ApiResponse.success(200, []));
  await waitFor(async () => {
    const { integrations } = await saved();
    expect([integrations.kraken.enabled, integrations.bybit.enabled]).toEqual([true, true]);
  });
  expect([isOn(switchOf('Kraken')), isOn(switchOf('Bybit'))]).toEqual([true, true]);
});

it('one whose keys are turned down leaves the switch turned after it on', async () => {
  await openApp({ integrations: { kraken: off, bybit: off } });
  await openSettings();
  fireEvent.click(switchOf('Kraken'));
  fireEvent.click(switchOf('Bybit'));
  await waitFor(() => expect(asked).toHaveLength(2));
  await answer('kraken', ApiResponse.fail(401, 'no'));
  expect([isOn(switchOf('Kraken')), isOn(switchOf('Bybit'))]).toEqual([false, true]);
});

it('what is changed while the keys typed in are checked stays', async () => {
  const saved = await openApp({ integrations: { kraken: { ...off, enabled: true } }, monobankIntegrationEnabled: true, monobankIntegrationToken: 't' });
  await openSettings();
  fireEvent.click(row('Kraken'));
  fireEvent.change(await screen.findByPlaceholderText('kraken API key'), { target: { value: 'k2' } });
  fireEvent.change(screen.getByPlaceholderText('kraken API secret'), { target: { value: 's2' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(asked.some((a) => a.key === 'k2')).toBe(true));
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  fireEvent.click(await waitFor(() => switchOf('Monobank'))); // off meanwhile
  await answer('kraken', ApiResponse.success(200, []));
  await waitFor(async () => {
    const settings = await saved();
    expect([settings.integrations.kraken.apiKey, settings.monobankIntegrationEnabled]).toEqual(['k2', false]);
  });
});

it('after a save the form shows what was saved', async () => {
  vi.spyOn(monobankApiClient, 'getUserInfo').mockResolvedValue(ApiResponse.success(200, { data: { accounts: [], jars: [] }, unread: [] }) as never);
  const saved = await openApp({});
  expect(document.querySelector('.iconbtn.refresh')).toBeNull();
  await openSettings();
  fireEvent.click(row('Monobank'));
  const formSwitch = async () => (await screen.findByText('Enable Monobank integration')).closest('.enable-row')?.querySelector('.switch') as HTMLElement;
  const formClosed = () => waitFor(() => expect(screen.queryByPlaceholderText('monobank API token')).toBeNull());
  fireEvent.click(await formSwitch());
  fireEvent.change(screen.getByPlaceholderText('monobank API token'), { target: { value: 'new token' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await formClosed();
  expect(document.querySelector('.iconbtn.refresh')).not.toBeNull(); // (the dashboard knows a source is on, though it holds nothing)
  await openSettings();
  expect(isOn(switchOf('Monobank'))).toBe(true);
  // and one more save, of the switch alone, keeps the token
  fireEvent.click(row('Monobank'));
  fireEvent.click(await formSwitch());
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await formClosed();
  await openSettings();
  expect(isOn(switchOf('Monobank'))).toBe(false);
  await waitFor(async () => {
    const settings = await saved();
    expect([settings.monobankIntegrationEnabled, settings.monobankIntegrationToken]).toEqual([false, 'new token']);
  });
});
