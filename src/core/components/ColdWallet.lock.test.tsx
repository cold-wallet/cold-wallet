import React, { useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import ColdWallet from './ColdWallet';
import inMemoryStorageFactory from '../../web/storage/InMemoryStorageFactory';
import { initUserDataHolder, sealUserDataHolder } from '../services/storedWallet';
import { newPinKey } from '../services/PinVault';
import UserData, { UserSettings } from '../domain/UserData';
import UserDataHolder from '../domain/UserDataHolder';
import type UserDataStorageFactory from '../domain/UserDataStorageFactory';
import { longBackupToken } from '../services/backupToken';
import ccxtConnector from '../integrations/ccxt/ccxtConnector';
import ApiResponse from '../domain/ApiResponse';
import { setVaultTimingsForTests, VAULT_TIMINGS } from './vault/useVault';
import AssetDTO, { AssetType } from '../domain/AssetDTO';
import { depth, settled, startOver } from '../utils/backTestKit';
import InMemoryStorage from '../../web/storage/InMemoryStorage';
// named as the app's storage factory names it: called while ColdWallet renders (see LocalStorageFactory)
import { default as WalletCacheRepository } from '../../web/storage/walletCache';

// setupTests replaces ColdWallet with a stub for the other tests; this one needs the real thing.
vi.unmock('./ColdWallet');

// Binance stands in for the exchanges: each fetch records whether that render allowed loading.
const { loadBinance } = vi.hoisted(() => ({ loadBinance: vi.fn() }));
vi.mock('../integrations/binance/useBinanceLoader', () => ({
  default: (_demo: boolean, loadingAllowed: boolean) => ({
    binancePrices: null, binancePricesLoaded: true,
    binanceCurrencies: null, binanceCurrenciesLoaded: true,
    binanceUserData: null, setBinanceUserData: () => {},
    loadBinanceUserData: () => loadBinance(loadingAllowed),
  }),
}));

// ccxt exchanges: records which exchange each sync asks for (no network)
const { ccxtLoad } = vi.hoisted(() => ({ ccxtLoad: vi.fn() }));
vi.mock('../integrations/ccxt/ccxtConnector', () => ({
  default: { loadUserData: ccxtLoad, getExchanges: () => [], getRequiredCredentials: async () => ['apiKey', 'secret'], getExchangesAsync: vi.fn(async () => [] as string[]) },
}));

// The wallet lives in memory; `saveElsewhere()` replaces it the way another tab would.
function memoryWallet(initial: UserDataHolder) {
  let set: (h: UserDataHolder) => void = () => {};
  function useHolder() {
    const [value, setValue] = useState(initial);
    set = setValue;
    return [value, setValue] as ReturnType<UserDataStorageFactory['createStorage']>;
  }
  return { factory: { createStorage: useHolder } as UserDataStorageFactory, saveElsewhere: (h: UserDataHolder) => act(() => set(h)) };
}

const sealed = async (pin: string) => sealUserDataHolder(new UserData('u1', new UserSettings(), []), await newPinKey(pin));
/** a wallet with a ccxt exchange (Kraken) switched on, with test keys */
const sealedWithKraken = async (pin: string) => {
  const settings = new UserSettings();
  settings.integrations = { kraken: { enabled: true, apiKey: 'test-key', apiSecret: 'test-secret', password: null, additionalSetting: null } };
  return sealUserDataHolder(new UserData('u1', settings, []), await newPinKey(pin));
};

async function enterPin(pin: string) {
  await screen.findByText('Enter PIN');
  for (const d of pin) fireEvent.click(screen.getByRole('button', { name: d }));
  fireEvent.click(screen.getByTitle('Confirm'));
  await screen.findByTitle('Settings');
}

async function openExport() {
  fireEvent.click(screen.getByTitle('Settings'));
  fireEvent.click(await screen.findByText('Export'));
  await screen.findByText('Export backup');
}

async function showLocked(holder?: UserDataHolder) {
  const wallet = memoryWallet(holder ?? await sealed('2580'));
  render(<ColdWallet properties={{
    storageFactory: inMemoryStorageFactory,
    userDataStorageFactory: wallet.factory,
    integrationUserDataStorageFactory: inMemoryStorageFactory,
  }} />);
  return wallet;
}

async function start() {
  const wallet = await showLocked();
  await enterPin('2580');
  return wallet;
}

beforeEach(() => {
  // market data loaders have nothing to reach in tests
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('locking the open wallet', () => {
  it('closes what was open when the Lock button is used', async () => {
    await start();
    await openExport();
    fireEvent.click(screen.getByTitle('Lock'));
    await enterPin('2580');
    expect(screen.queryByText('Export backup')).toBeNull();
  });

  it('closes the doors before locking when the Lock button is used', async () => {
    await start();
    setVaultTimingsForTests(VAULT_TIMINGS);
    try {
      fireEvent.click(screen.getByTitle('Lock'));
      expect(document.querySelector('.vault')?.getAttribute('data-phase')).toBe('closing');
      expect(screen.queryByText('Enter PIN')).toBeNull(); // still open under the closing doors
      await screen.findByText('Enter PIN');
    } finally {
      setVaultTimingsForTests({ checkMin: 0, open: 0, close: 0, latch: 0 });
    }
  });

  it('closes what was open when the PIN is changed in another tab', async () => {
    const wallet = await start();
    await openExport();
    wallet.saveElsewhere(await sealed('1111'));
    await screen.findByText(/changed in another tab/);
    await enterPin('1111');
    expect(screen.queryByText('Export backup')).toBeNull();
  });
});

// (entries kept from before the browser closed the tab: Chrome's Forward into one loads the page anew, which locks the
// wallet. The browser counts no tap here, as where a passkey asked for by itself opens it)
describe('history entries ahead kept from before the browser closed the tab', () => {
  beforeEach(async () => {
    await startOver(); // (what the tests before opened)
    const url = location.href, all = [0, 1].map((index) => ({ url, sameDocument: true, index }));
    Object.defineProperty(window, 'navigation', { value: { currentEntry: all[0], entries: () => all }, configurable: true });
    Object.defineProperty(navigator, 'userActivation', { value: { isActive: false }, configurable: true });
  });
  afterEach(async () => {
    await startOver();
    delete (window as unknown as { navigation?: unknown }).navigation;
    delete (navigator as unknown as { userActivation?: unknown }).userActivation;
  });

  it('are taken away as the wallet opens, not on the lock screen, and once', async () => {
    const push = vi.spyOn(window.history, 'pushState');
    await showLocked();
    await screen.findByText('Enter PIN');
    await settled();
    expect(push).not.toHaveBeenCalled();
    await enterPin('2580');
    await settled();
    expect(push).toHaveBeenCalledTimes(1);
    expect(depth()).toBe(0);
    fireEvent.click(screen.getByTitle('Lock'));
    await enterPin('2580');
    await settled();
    expect(push).toHaveBeenCalledTimes(1);
  });

  it('are left in the demo, which has nothing to lock', async () => {
    const push = vi.spyOn(window.history, 'pushState');
    render(<ColdWallet startInDemoMode properties={{
      storageFactory: inMemoryStorageFactory,
      userDataStorageFactory: memoryWallet(initUserDataHolder(new UserData(), true)).factory,
      integrationUserDataStorageFactory: inMemoryStorageFactory,
    }} />);
    await screen.findByLabelText('Exit demo');
    await settled();
    expect(push).not.toHaveBeenCalled();
  });
});

describe('forgot PIN: the start screen over the locked wallet', () => {
  async function toStartScreen() {
    const wallet = await showLocked();
    fireEvent.click(await screen.findByText('Forgot PIN?'));
    fireEvent.click(screen.getByText('Go to start screen'));
    await screen.findByRole('note');
    return wallet;
  }

  it('goes back to the PIN and keeps the wallet', async () => {
    await toStartScreen();
    fireEvent.click(screen.getByText('Back to unlock'));
    await enterPin('2580');
  });

  it('replaces the locked wallet with a new one after its PIN is confirmed', async () => {
    await toStartScreen();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByText('Create new wallet'));
    for (let i = 0; i < 2; i++) {
      for (const d of '9999') fireEvent.click(screen.getByRole('button', { name: d }));
      fireEvent.click(screen.getByTitle('Confirm'));
    }
    await screen.findByTitle('Settings');
    fireEvent.click(screen.getByTitle('Lock'));
    await enterPin('9999');
  });
});

describe('the "Add asset" window of an empty portfolio', () => {
  it('opens once after a new wallet is created, and Cancel closes it', async () => {
    await showLocked();
    fireEvent.click(await screen.findByText('Forgot PIN?'));
    fireEvent.click(screen.getByText('Go to start screen'));
    fireEvent.click(await screen.findByRole('checkbox'));
    fireEvent.click(screen.getByText('Create new wallet'));
    for (let i = 0; i < 2; i++) {
      for (const d of '9999') fireEvent.click(screen.getByRole('button', { name: d }));
      fireEvent.click(screen.getByTitle('Confirm'));
    }
    await screen.findByRole('heading', { name: 'Add asset' });
    fireEvent.click(screen.getByText('Cancel'));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Add asset' })).toBeNull());
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('heading', { name: 'Add asset' })).toBeNull(); // and stays closed
    expect(screen.getByText('No holdings yet')).toBeTruthy();
  });

  it('does not open by itself when an empty wallet is unlocked', async () => {
    await start();
    expect(screen.queryByRole('heading', { name: 'Add asset' })).toBeNull();
  });

  it('shows ways to start instead of empty charts', async () => {
    await start();
    expect(screen.getByText('Start your portfolio')).toBeTruthy();
    expect(screen.queryByText('Allocation')).toBeNull();
    expect(screen.queryByText('By source')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Refresh all' })).toBeNull(); // nothing to refresh
    expect(screen.queryByPlaceholderText('Search assets or sources')).toBeNull();
    fireEvent.click(screen.getByText('Import a backup'));
    await screen.findByPlaceholderText(/Paste your backup token/);
  });
});

describe('Settings: adding an exchange', () => {
  it('searches the exchanges and opens the one picked', async () => {
    vi.mocked(ccxtConnector.getExchangesAsync).mockResolvedValueOnce(['kraken', 'bybit', 'bitget']);
    await start();
    fireEvent.click(screen.getByTitle('Settings'));
    fireEvent.click(await screen.findByText('Add exchange integration'));
    const search = await screen.findByRole('combobox', { name: 'Search exchanges' });
    await screen.findByRole('option', { name: 'Kraken' });
    fireEvent.change(search, { target: { value: 'b' } });
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Bybit', 'Bitget']);
    // the option under the pointer is the one Enter picks, wherever the pointer came from (a mouseover "from"
    // a node React hasn't seen it leave: no mouseenter comes); the keys go on from it
    const [bybit] = screen.getAllByRole('option');
    act(() => { screen.getAllByRole('option')[1].dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: screen.getByRole('listbox') })); });
    expect(screen.getAllByRole('option')[1].getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(search, { key: 'ArrowUp' });
    expect(bybit.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(screen.queryByRole('listbox')).toBeNull();
    // the settings of the exchange picked (the second match) are open
    await waitFor(() => expect(document.querySelector('.cfg-title')?.textContent).toContain('Bitget'));
  });

  it('shows the list once it loads after a failed try', async () => {
    vi.mocked(ccxtConnector.getExchangesAsync)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(['kraken']);
    await start();
    fireEvent.click(screen.getByTitle('Settings'));
    fireEvent.click(await screen.findByText('Add exchange integration'));
    await screen.findByText(/Couldn.t load the list of exchanges/);
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search exchanges' }), { key: 'Escape' });
    fireEvent.click(await screen.findByText('Add exchange integration'));
    await screen.findByRole('option', { name: 'Kraken' });
  });
});

describe('Settings: an integration', () => {
  it.each([
    ['Monobank', 'Get a token', 'https://api.monobank.ua/'],
    ['Binance', 'How to create Binance API keys', 'https://www.binance.com/en/support/faq/how-to-create-api-keys-on-binance-360002502072'],
    ['OKX', 'How to create OKX API keys', 'https://www.okx.com/help/api-faq'],
  ])('%s says where to get its key', async (name, text, href) => {
    await start();
    fireEvent.click(screen.getByTitle('Settings'));
    fireEvent.click(await screen.findByText(name, { selector: '.intg__name' }));
    const link = await screen.findByRole('link', { name: text });
    expect(link.getAttribute('href')).toBe(href);
    expect(link.getAttribute('target')).toBe('_blank');
  });
});

describe('deleting the last holding', () => {
  it('leaves the empty dashboard without opening "Add asset"', async () => {
    await start();
    fireEvent.click(screen.getByText('Add an asset'));
    fireEvent.click(await screen.findByText('BTC'));
    fireEvent.change(await screen.findByPlaceholderText('0.00 BTC'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add asset' }));
    fireEvent.click(await screen.findByTitle('Delete'));
    await screen.findByText('Delete asset?');
    fireEvent.click(within(document.querySelector('.dialog.confirm') as HTMLElement).getByRole('button', { name: 'Delete' }));
    await screen.findByText('Start your portfolio');
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('heading', { name: 'Add asset' })).toBeNull();
  });
});

describe('the Fiat / Crypto cards', () => {
  const add = async (code: string, amount: string) => {
    fireEvent.click(screen.queryByText('Add an asset') || screen.getByRole('button', { name: 'Add' }));
    fireEvent.click(await screen.findByText(code));
    fireEvent.change(await screen.findByPlaceholderText(`0.00 ${code}`), { target: { value: amount } });
    fireEvent.click(screen.getByRole('button', { name: 'Add asset' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Add asset' })).toBeNull());
  };

  it('give way while only one class is held, and come back with the other', async () => {
    await start();
    await add('BTC', '1');
    expect(document.querySelector('.kpi--total')).not.toBeNull();
    expect(document.querySelector('.cards')).toBeNull();
    await add('USD', '100');
    await waitFor(() => expect(document.querySelectorAll('.cards .kpi')).toHaveLength(2));
  });
});

describe('exchange balances', () => {
  it('are fetched for the opened wallet right after unlocking', async () => {
    loadBinance.mockClear();
    await start();
    await waitFor(() => expect(loadBinance).toHaveBeenCalledWith(true));
  });

  it('are fetched again after a backup is imported in Settings', async () => {
    await start();
    loadBinance.mockClear();
    fireEvent.click(screen.getByTitle('Settings'));
    fireEvent.click(await screen.findByText('Import'));
    fireEvent.change(await screen.findByPlaceholderText(/Paste your backup token/), {
      target: { value: longBackupToken(await sealed('2580')) },
    });
    fireEvent.click(screen.getByText('Restore'));
    await screen.findByText('Enter backup PIN');
    for (const d of '2580') fireEvent.click(screen.getByRole('button', { name: d }));
    fireEvent.click(screen.getByTitle('Confirm'));
    await waitFor(() => expect(loadBinance).toHaveBeenCalledWith(true));
  });

  it('include the ccxt exchanges switched on in the opened wallet, right after unlocking', async () => {
    ccxtLoad.mockReset();
    ccxtLoad.mockResolvedValue(ApiResponse.success(200, []));
    await showLocked(await sealedWithKraken('2580'));
    expect(ccxtLoad).not.toHaveBeenCalled(); // locked: its settings aren't readable
    await enterPin('2580');
    await waitFor(() => expect(ccxtLoad).toHaveBeenCalledWith('kraken', 'test-key', 'test-secret', null, null, true, [], false));
  });

  it('include the ccxt exchanges of a backup imported in Settings', async () => {
    ccxtLoad.mockReset();
    ccxtLoad.mockResolvedValue(ApiResponse.success(200, []));
    await start();
    expect(ccxtLoad).not.toHaveBeenCalled(); // the opened wallet has none
    fireEvent.click(screen.getByTitle('Settings'));
    fireEvent.click(await screen.findByText('Import'));
    fireEvent.change(await screen.findByPlaceholderText(/Paste your backup token/), {
      target: { value: longBackupToken(await sealedWithKraken('2580')) },
    });
    fireEvent.click(screen.getByText('Restore'));
    await screen.findByText('Enter backup PIN');
    for (const d of '2580') fireEvent.click(screen.getByRole('button', { name: d }));
    fireEvent.click(screen.getByTitle('Confirm'));
    await waitFor(() => expect(ccxtLoad).toHaveBeenCalledWith('kraken', 'test-key', 'test-secret', null, null, true, [], false));
  });
});

describe('copying the backup token', () => {
  function clipboard(writeText: () => Promise<void>) {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  }
  function execCommand(result: boolean) {
    Object.defineProperty(document, 'execCommand', { value: vi.fn(() => result), configurable: true });
  }
  afterEach(() => {
    delete (navigator as { clipboard?: unknown }).clipboard;
    delete (document as { execCommand?: unknown }).execCommand;
  });

  async function copyToken() {
    // the token is made a moment after the screen opens
    await waitFor(() => expect(document.querySelector('.token-box code')!.textContent).toMatch(/^cwb1_/));
    fireEvent.click(screen.getByText('Copy token'));
  }

  it('says Copied once the browser has copied it', async () => {
    clipboard(() => Promise.resolve());
    await start();
    await openExport();
    await copyToken();
    await screen.findByText('Copied');
  });

  it('copies it the old way where the clipboard API is missing, as in some in-app browsers', async () => {
    execCommand(true);
    await start();
    await openExport();
    await copyToken();
    await screen.findByText('Copied');
    expect(document.execCommand).toHaveBeenCalledWith('copy');
  });

  it('does not claim a copy when the token could not be selected', async () => {
    execCommand(true);
    const select = vi.spyOn(Selection.prototype, 'selectAllChildren').mockImplementation(() => {});
    await start();
    await openExport();
    await copyToken();
    expect((await screen.findByRole('alert')).textContent).toMatch(/Select the token above/);
    expect(document.execCommand).not.toHaveBeenCalled();
    select.mockRestore();
  });

  it('says so and selects the token when the browser refuses both ways', async () => {
    clipboard(() => Promise.reject(new Error('denied')));
    execCommand(false);
    await start();
    await openExport();
    await copyToken();
    expect((await screen.findByRole('alert')).textContent).toMatch(/didn't allow copying/);
    expect(screen.queryByText('Copied')).toBeNull();
    expect(window.getSelection()?.toString()).toBe(document.querySelector('.token-box code')!.textContent);
  });
});

describe("the wallet's balances on this device", () => {
  const sol = new AssetDTO('kraken_SOL SPOT', 'SOL', '3', 'SOL SPOT', 8, AssetType.crypto, false, false, false, true, 'kraken');

  /** a locked wallet with Kraken switched on, whose balances are kept in `storage` like on the web */
  async function showLockedWithCache(storage: Storage, cacheKey?: string) {
    const settings = new UserSettings();
    settings.integrations = { kraken: { enabled: true, apiKey: 'test-key', apiSecret: 'test-secret', password: null, additionalSetting: null } };
    const data = Object.assign(new UserData('u1', settings, []), cacheKey ? { cacheKey } : {});
    const wallet = memoryWallet(await sealUserDataHolder(data, await newPinKey('2580')));
    const balances = { ...inMemoryStorageFactory, createWalletCache: (key: string | null) => WalletCacheRepository(storage, key) };
    render(<ColdWallet properties={{
      storageFactory: inMemoryStorageFactory,
      userDataStorageFactory: wallet.factory,
      integrationUserDataStorageFactory: balances as unknown as typeof inMemoryStorageFactory,
    }} />);
    return wallet;
  }

  it('are saved encrypted, and read again after locking and unlocking', async () => {
    ccxtLoad.mockReset();
    ccxtLoad.mockResolvedValue(ApiResponse.success(200, [sol]));
    const storage = new InMemoryStorage();
    await showLockedWithCache(storage);
    await enterPin('2580');
    await waitFor(() => expect(storage.getItem('ccxtUserData')).toMatch(/^cwc1\./));
    // as JSON would have them: base64 has no quotes, so random ciphertext never matches by chance
    expect(storage.getItem('ccxtUserData')).not.toMatch(/"SOL"|"kraken"/);

    // unreachable now: what shows after unlocking comes from the saved copy
    ccxtLoad.mockResolvedValue(ApiResponse.fail(0, 'offline'));
    fireEvent.click(screen.getByTitle('Lock'));
    await screen.findByText('Enter PIN');
    await enterPin('2580');
    expect((await screen.findAllByText(/SOL/)).length).toBeGreaterThan(0);
  });

  it('stay as they are while it is locked, and are removed once a new wallet takes its place', async () => {
    ccxtLoad.mockReset();
    ccxtLoad.mockResolvedValue(ApiResponse.success(200, [sol]));
    const storage = new InMemoryStorage();
    await showLockedWithCache(storage);
    await enterPin('2580');
    await waitFor(() => expect(storage.getItem('ccxtUserData')).toMatch(/^cwc1\./));
    const saved = storage.getItem('ccxtUserData');
    fireEvent.click(screen.getByTitle('Lock'));
    fireEvent.click(await screen.findByText('Forgot PIN?'));
    fireEvent.click(screen.getByText('Go to start screen'));
    fireEvent.click(await screen.findByRole('checkbox'));
    fireEvent.click(screen.getByText('Create new wallet'));
    expect(storage.getItem('ccxtUserData')).toBe(saved); // (not before there is one)
    for (let i = 0; i < 2; i++) {
      for (const d of '9999') fireEvent.click(screen.getByRole('button', { name: d }));
      fireEvent.click(screen.getByTitle('Confirm'));
    }
    await screen.findByRole('heading', { name: 'Add asset' });
    await waitFor(() => expect(storage.getItem('ccxtUserData')).toBeNull());
  });

  it('saved in plain text by an earlier version are taken over and saved encrypted', async () => {
    ccxtLoad.mockReset();
    ccxtLoad.mockResolvedValue(ApiResponse.fail(0, 'offline'));
    const storage = new InMemoryStorage();
    storage.setItem('ccxtUserData', JSON.stringify({ kraken: [sol] }));
    await showLockedWithCache(storage);
    await enterPin('2580');
    expect((await screen.findAllByText(/SOL/)).length).toBeGreaterThan(0);
    await waitFor(() => expect(storage.getItem('ccxtUserData')).toMatch(/^cwc1\./));
  });

  it('a damaged cache key (an edited backup) is replaced, and balances still load and are saved', async () => {
    ccxtLoad.mockReset();
    ccxtLoad.mockResolvedValue(ApiResponse.success(200, [sol]));
    const storage = new InMemoryStorage();
    await showLockedWithCache(storage, 'not-a-key');
    await enterPin('2580');
    await waitFor(() => expect(ccxtLoad).toHaveBeenCalled());
    await waitFor(() => expect(storage.getItem('ccxtUserData')).toMatch(/^cwc1\./));
    expect((await screen.findAllByText(/SOL/)).length).toBeGreaterThan(0);
  });
});
