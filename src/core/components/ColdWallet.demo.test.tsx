import React, { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import ColdWallet from './ColdWallet';
import inMemoryStorageFactory from '../../web/storage/InMemoryStorageFactory';
import StorageRepositoryFactory from '../../web/storage/StorageRepositoryFactory';
import InMemoryStorage from '../../web/storage/InMemoryStorage';
import { DEFAULT_PIN_CODE, initUserDataHolder } from '../services/storedWallet';
import cypherService from '../services/CypherService';
import UserData from '../domain/UserData';
import UserDataHolder from '../domain/UserDataHolder';
import { longBackupToken } from '../services/backupToken';
import { buildDemoUserDataHolder, DEMO_COINS, DEMO_FIAT } from '../utils/DemoAssetsGenerator';
import { page } from '../utils/page';
import type UserDataStorageFactory from '../domain/UserDataStorageFactory';
import type StorageFactory from '../domain/StorageFactory';
import { expectLogs, NO_SOURCES } from '../../testLogs';

expectLogs(NO_SOURCES);

// setupTests replaces ColdWallet with a stub for the other tests; this one needs the real thing.
vi.unmock('./ColdWallet');

// Binance records whether each render asked it for a demo, and prices the demo's coins (without a price
// there is nothing to compare, and no change view); the other loaders run for real.
const { binanceDemo } = vi.hoisted(() => ({ binanceDemo: vi.fn() }));
vi.mock('../integrations/binance/useBinanceLoader', async () => {
  const { DEMO_COINS } = await vi.importActual<typeof import('../utils/DemoAssetsGenerator')>('../utils/DemoAssetsGenerator');
  const binancePrices = Object.fromEntries(DEMO_COINS.filter((c) => c !== 'USDT').map((c) => [c + 'USDT', '2']));
  return { default: (demo: boolean) => {
    binanceDemo(demo);
    return {
      binancePrices, binancePricesLoaded: true,
      binanceCurrencies: null, binanceCurrenciesLoaded: true,
      binanceUserData: null, setBinanceUserData: () => undefined,
      loadBinanceUserData: () => undefined,
    };
  } };
});
vi.mock('../integrations/ccxt/ccxtConnector', () => ({
  default: { loadUserData: vi.fn(), getExchanges: () => [], getRequiredCredentials: async () => ['apiKey', 'secret'], getExchangesAsync: async () => [] },
}));

/** the device's wallet store, starting with nothing saved: the empty default holder (demo-flagged) */
function noWallet(seen?: { holder?: UserDataHolder }): UserDataStorageFactory {
  function useHolder() {
    const [value, setValue] = useState<UserDataHolder>(() => initUserDataHolder(new UserData(), true));
    if (seen) seen.holder = value;
    return [value, setValue] as ReturnType<UserDataStorageFactory['createStorage']>;
  }
  return { createStorage: useHolder } as UserDataStorageFactory;
}
function integrationStore(): { storage: InMemoryStorage, factory: StorageFactory } {
  const storage = new InMemoryStorage();
  const [repo, nullable] = StorageRepositoryFactory(storage);
  return { storage, factory: { createStorage: repo, createStorageNullable: nullable } };
}

beforeEach(() => {
  binanceDemo.mockReset();
  // market data loaders have nothing to reach in tests; the dashboard measures its text
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
  vi.stubGlobal('ResizeObserver', class { observe() { /* nothing to measure */ } unobserve() { /* nothing */ } disconnect() { /* nothing */ } });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined }));
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('the demo flag of a device without a wallet', () => {
  it('generates and stores no sample balances for the start screen', async () => {
    const { storage, factory } = integrationStore();
    render(<ColdWallet properties={{
      storageFactory: inMemoryStorageFactory,
      userDataStorageFactory: noWallet(),
      integrationUserDataStorageFactory: factory,
    }} />);
    await waitFor(() => expect(binanceDemo).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(binanceDemo.mock.calls.every(([demo]) => demo === false)).toBe(true);
    expect(storage.getItem('okxUserData')).toBeNull();
    expect(storage.getItem('monobankUserData')).toBeNull();
  });

  it('an opened demo gets its sample portfolio', async () => {
    const { storage, factory } = integrationStore();
    render(<ColdWallet startInDemoMode properties={{
      storageFactory: inMemoryStorageFactory,
      userDataStorageFactory: noWallet(),
      integrationUserDataStorageFactory: factory,
    }} />);
    await waitFor(() => expect(binanceDemo).toHaveBeenLastCalledWith(true));
    await waitFor(() => expect(storage.getItem('okxUserData')).not.toBeNull());
    expect(storage.getItem('monobankUserData')).not.toBeNull();
  });
});

describe('the start screen', () => {
  /** it was on the page, if only until the demo started just after the first render (the browser may draw that) */
  async function shown(demo: boolean) {
    const container = document.body.appendChild(document.createElement('div'));
    const seen = new MutationObserver(() => undefined);
    seen.observe(container, { childList: true, subtree: true });
    render(<ColdWallet startInDemoMode={demo} properties={{
      storageFactory: inMemoryStorageFactory,
      userDataStorageFactory: noWallet(),
      integrationUserDataStorageFactory: integrationStore().factory,
    }} />, { container });
    // (taken off again by now: among those removed)
    const were = seen.takeRecords().flatMap((r) => [...r.addedNodes, ...r.removedNodes]).filter((n): n is Element => n instanceof Element);
    await waitFor(() => expect(container.querySelector(demo ? '[aria-label="Exit demo"]' : '.welcome')).not.toBeNull());
    return were.some((el) => el.matches('.welcome') || !!el.querySelector('.welcome'));
  }

  it('is never shown on the demo page, not even before the demo starts', async () => {
    expect(await shown(true)).toBe(false);
  });

  it('is there at once in the app', async () => {
    expect(await shown(false)).toBe(true);
  });
});

describe('the demo page keeps to itself', () => {
  it('display preferences go to the demo\'s own store, not the shared one', async () => {
    const market = integrationStore();
    const prefs = integrationStore();
    const { factory } = integrationStore();
    render(<ColdWallet startInDemoMode properties={{
      storageFactory: market.factory,
      userDataStorageFactory: noWallet(),
      integrationUserDataStorageFactory: factory,
      preferencesStorageFactory: prefs.factory,
    }} />);
    await waitFor(() => expect(prefs.storage.getItem('hideAmounts')).toBe('false'));
    expect(market.storage.getItem('hideAmounts')).toBeNull();
  });

  it('the currency of the total is the wallet\'s: its backup takes it along; one that can\'t be shown is USD', async () => {
    const market = integrationStore();
    // prices and rates saved on an earlier visit for all the demo may hold (there is no network here): with
    // a holding left unpriced, the loading screen would hold the dashboard back for 8 s, or not, by how its
    // first renders fell
    const saved = JSON.stringify(Object.fromEntries(DEMO_COINS.map((c) => [c.toLowerCase(), { usd: 2 }])));
    const priced = () => { const s = integrationStore(); s.storage.setItem('coinGeckoPrices', saved); return s.factory; };
    market.storage.setItem('coinGeckoFiatRates', JSON.stringify(Object.fromEntries(DEMO_FIAT.map((c) => [c, c === 'USD' ? 1 : 1.25]))));
    const prefs = integrationStore();
    const wallet: { holder?: UserDataHolder } = {};
    const open = (seen?: { holder?: UserDataHolder }) => render(<ColdWallet startInDemoMode properties={{
      storageFactory: market.factory,
      userDataStorageFactory: noWallet(seen),
      integrationUserDataStorageFactory: priced(),
      preferencesStorageFactory: prefs.factory,
    }} />);
    const total = () => screen.getByTitle('Show amounts in another currency');
    const restore = async (holder: UserDataHolder) => {
      fireEvent.click(await screen.findByTitle('Settings'));
      fireEvent.click(screen.getByRole('button', { name: /^Import/ }));
      fireEvent.change(screen.getByPlaceholderText(/Paste your backup token/), { target: { value: longBackupToken(holder) } });
      fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Restore' })).toBeNull());
    };

    const first = open(wallet);
    await waitFor(() => expect(total().textContent).toMatch(/^\$\d/));
    fireEvent.click(total());
    // (the demo's random holdings may be in GBP too)
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Show amounts in' })).getByText('GBP'));
    expect(total().textContent).toMatch(/^£\d/);
    // into the wallet, not this device's preferences
    await waitFor(() => expect(cypherService.decrypt<UserData>((wallet.holder as UserDataHolder).encryptedData, DEFAULT_PIN_CODE)
      .settings.totalCurrency).toEqual({ code: 'GBP', kind: 'fiat' }));
    expect(prefs.storage.getItem('totalCurrency')).toBeNull();
    const backup = (wallet.holder as UserDataHolder);
    first.unmount();

    // another demo, in dollars, restores the backup: in pounds again
    const second = open();
    await waitFor(() => expect(total().textContent).toMatch(/^\$\d/));
    await restore(backup);
    await waitFor(() => expect(total().textContent).toMatch(/^£\d/));
    second.unmount();

    const data = cypherService.decrypt<UserData>(backup.encryptedData, DEFAULT_PIN_CODE);
    data.settings.totalCurrency = { code: 'DOGE', kind: 'crypto' };
    open();
    await restore(initUserDataHolder(data, true));
    await waitFor(() => expect(total().textContent).toMatch(/^\$\d/));
  });

  it('restoring a demo backup in the demo keeps its sample balances', async () => {
    const { storage, factory } = integrationStore();
    render(<ColdWallet startInDemoMode properties={{
      storageFactory: inMemoryStorageFactory,
      userDataStorageFactory: noWallet(),
      integrationUserDataStorageFactory: factory,
    }} />);
    await waitFor(() => expect(storage.getItem('okxUserData')).not.toBeNull());
    fireEvent.click(await screen.findByTitle('Settings'));
    fireEvent.click(screen.getByRole('button', { name: /^Import/ }));
    fireEvent.change(screen.getByPlaceholderText(/Paste your backup token/), { target: { value: longBackupToken(buildDemoUserDataHolder()) } });
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Restore' })).toBeNull());
    await new Promise((r) => setTimeout(r, 50));
    expect(storage.getItem('okxUserData')).not.toBeNull();
    expect(storage.getItem('monobankUserData')).not.toBeNull();
  });
});

describe('display preferences', () => {
  const open = (prefs: StorageFactory, seen?: { holder?: UserDataHolder }) => render(<ColdWallet startInDemoMode properties={{
    storageFactory: inMemoryStorageFactory,
    userDataStorageFactory: noWallet(seen),
    integrationUserDataStorageFactory: integrationStore().factory,
    preferencesStorageFactory: prefs,
  }} />);
  // (the heatmap: its periods in its button's place)
  const chart = async () => (await screen.findByRole('button', { name: 'Treemap' })) && screen.queryByRole('group', { name: 'Heatmap over' })
    ? ['Heatmap']
    : [screen.getByRole('button', { name: 'Heatmap' }), screen.getByRole('button', { name: 'Treemap' }),
      screen.getByRole('button', { name: 'Donut' })].filter((b) => b.classList.contains('on')).map((b) => b.textContent);
  const settings = (wallet: { holder?: UserDataHolder }) =>
    cypherService.decrypt<UserData>((wallet.holder as UserDataHolder).encryptedData, DEFAULT_PIN_CODE).settings;

  it('the hidden amounts are as they were left when the page opens again', async () => {
    const prefs = integrationStore();
    const first = open(prefs.factory);
    await chart();
    fireEvent.click(screen.getByTitle('Hide amounts'));
    first.unmount();
    open(prefs.factory);
    await chart();
    expect(screen.queryByTitle('Show amounts')).not.toBeNull();
  });

  it('the chart is the wallet\'s, not this device\'s: its backups take it along', async () => {
    const prefs = integrationStore();
    const wallet: { holder?: UserDataHolder } = {};
    open(prefs.factory, wallet);
    expect(await chart()).toEqual(['Donut']);
    fireEvent.click(screen.getByRole('button', { name: 'Treemap' }));
    expect(await chart()).toEqual(['Treemap']);
    await waitFor(() => expect(settings(wallet).chartView).toBe('tree'));
    fireEvent.click(screen.getByRole('button', { name: 'Heatmap' }));
    expect(await chart()).toEqual(['Heatmap']);
    await waitFor(() => expect(settings(wallet).chartView).toBe('change'));
    // (this device's stays what it was: the default)
    expect(prefs.storage.getItem('chartView')).toBe('"pie"');
  });

  it('a wallet without a chart of its own opens the one this device kept before; one this version doesn\'t know, the donut', async () => {
    const prefs = integrationStore();
    prefs.storage.setItem('chartView', '"tree"');
    const first = open(prefs.factory);
    expect(await chart()).toEqual(['Treemap']);
    first.unmount();
    prefs.storage.setItem('chartView', '"bars"');
    open(prefs.factory);
    expect(await chart()).toEqual(['Donut']);
  });
});

describe('a demo whose PIN is forgotten', () => {
  it('starts a new demo, saying nothing is lost', async () => {
    const go = vi.spyOn(page, 'go').mockImplementation(() => undefined);
    const { factory } = integrationStore();
    render(<ColdWallet startInDemoMode properties={{
      storageFactory: inMemoryStorageFactory,
      userDataStorageFactory: noWallet(),
      integrationUserDataStorageFactory: factory,
    }} />);
    // a PIN set in the demo, then the demo locked
    fireEvent.click(await screen.findByTitle('Settings'));
    fireEvent.click(screen.getByRole('button', { name: /Set a PIN/ }));
    for (let round = 0; round < 2; round++) {
      for (const d of '2580') fireEvent.click(await screen.findByRole('button', { name: d }));
      fireEvent.click(screen.getByTitle('Confirm'));
    }
    fireEvent.click(await screen.findByTitle('Lock'));
    fireEvent.click(await screen.findByText('Forgot PIN?'));
    await screen.findByText(/nothing in it is kept/);
    fireEvent.click(screen.getByText('Start a new demo'));
    expect(go).toHaveBeenCalledWith('/demo');
  });
});

describe('the way out of the demo', () => {
  it('is a button that says so in words, and opens the app\'s start', async () => {
    const go = vi.spyOn(page, 'go').mockImplementation(() => undefined);
    const { factory } = integrationStore();
    render(<ColdWallet startInDemoMode properties={{
      storageFactory: inMemoryStorageFactory,
      userDataStorageFactory: noWallet(),
      integrationUserDataStorageFactory: factory,
    }} />);
    const exit = await screen.findByRole('button', { name: 'Exit demo' });
    expect(exit.textContent).toMatch(/^Exit\sdemo$/);
    fireEvent.click(exit);
    expect(go).toHaveBeenCalledWith('/app');
  });
});
