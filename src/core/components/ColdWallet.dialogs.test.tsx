// The dashboard's windows as a user meets them, through the whole app: what opens, what it shows, where Back,
// Cancel and Close lead, and that a lock or a wallet changed elsewhere leaves nothing open or half-typed. They
// go through the screen only, so they hold whichever component keeps what is open.
import React, { useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import ColdWallet from './ColdWallet';
import inMemoryStorageFactory from '../../web/storage/InMemoryStorageFactory';
import { initUserDataHolder, sealUserDataHolder } from '../services/storedWallet';
import { newPinKey } from '../services/PinVault';
import UserData, { UserSettings } from '../domain/UserData';
import UserDataHolder from '../domain/UserDataHolder';
import type UserDataStorageFactory from '../domain/UserDataStorageFactory';
import AssetDTO, { AssetType } from '../domain/AssetDTO';
import { expectLogs, NO_SOURCES } from '../../testLogs';

expectLogs(NO_SOURCES);

// setupTests replaces ColdWallet with a stub for the other tests; this one needs the real thing.
vi.unmock('./ColdWallet');

vi.mock('../integrations/ccxt/ccxtConnector', () => ({
  default: { loadUserData: vi.fn(), getExchanges: () => [], getRequiredCredentials: async () => ['apiKey', 'secret'], getExchangesAsync: vi.fn(async () => [] as string[]) },
}));

// The wallet lives in memory; `saveElsewhere()` replaces it the way another tab would.
function memoryWallet(initial: UserDataHolder) {
  let set: (h: UserDataHolder) => void = () => undefined;
  function useHolder() {
    const [value, setValue] = useState(initial);
    set = setValue;
    return [value, setValue] as ReturnType<UserDataStorageFactory['createStorage']>;
  }
  return { factory: { createStorage: useHolder } as UserDataStorageFactory, saveElsewhere: (h: UserDataHolder) => act(() => set(h)) };
}

const BTC = new AssetDTO('a-btc', 'BTC', '0.5', 'Cold storage', 8, AssetType.crypto);
const EUR = new AssetDTO('a-eur', 'EUR', '120', 'Cash', 2, AssetType.fiat);
const sealed = async (pin: string, assets: AssetDTO[] = []) =>
  sealUserDataHolder(new UserData('u1', new UserSettings(), assets), await newPinKey(pin));

async function enterPin(pin: string) {
  await screen.findByText('Enter PIN');
  for (const d of pin) fireEvent.click(screen.getByRole('button', { name: d }));
  fireEvent.click(screen.getByTitle('Confirm'));
  await screen.findByTitle('Settings');
}
/** a PIN typed on a PIN screen inside the app (the keyboard, as on a computer) */
function typePin(pin: string) {
  pin.split('').forEach((d) => fireEvent.keyDown(window, { key: d }));
  fireEvent.keyDown(window, { key: 'Enter' });
}

async function start(assets: AssetDTO[] = []) {
  const wallet = memoryWallet(await sealed('2580', assets));
  render(<ColdWallet properties={{
    storageFactory: inMemoryStorageFactory,
    userDataStorageFactory: wallet.factory,
    integrationUserDataStorageFactory: inMemoryStorageFactory,
  }} />);
  await enterPin('2580');
  return wallet;
}
async function lockAndUnlock() {
  fireEvent.click(screen.getByTitle('Lock'));
  await enterPin('2580');
}

/** a currency among the popular ones of Add asset */
const pick = (code: string) => fireEvent.click(within(document.querySelector('.asset-grid') as HTMLElement).getByText(code));
const heading = (name: string) => screen.queryByRole('heading', { name });
const dialogs = () => document.querySelectorAll('[role="dialog"], [role="alertdialog"]').length;
/** the input of the field with this label in the open window */
const field = (label: string) => screen.getByText(label, { selector: 'label' }).parentElement?.querySelector('input') as HTMLInputElement;
const amountField = () => field('Amount');
const nameField = () => field('Name');
/** the row of a holding, by the name it shows (its own, without the code its amount says) */
const row = (name: string) => [...document.querySelectorAll<HTMLElement>('.list .row')].find((r) => r.querySelector('.row__name')?.textContent === name);
const edit = (name: string) => fireEvent.click(within(row(name) as HTMLElement).getByTitle('Edit'));
const remove = (name: string) => fireEvent.click(within(row(name) as HTMLElement).getByTitle('Delete'));
/** the first field of the integration open in Settings (its API key or token) */
const keyField = () => document.querySelector('.cfg-fields input') as HTMLInputElement;
const openSettings = async () => { fireEvent.click(screen.getByTitle('Settings')); await screen.findByRole('heading', { name: /Settings/ }); };
const settingsMain = () => screen.queryByText('Exchanges and banks', { selector: '.sect__label' });

/** "Add" over the list, or "Add an asset" of an empty wallet */
async function openAdd() {
  const add = document.querySelector<HTMLElement>('.addbtn');
  fireEvent.click(add ?? screen.getByText('Add an asset'));
  await screen.findByRole('heading', { name: 'Add asset' });
}

beforeEach(() => {
  // market data loaders have nothing to reach in tests
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
  const nothing = () => undefined;
  vi.stubGlobal('ResizeObserver', class { observe = nothing; unobserve = nothing; disconnect = nothing; });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener: nothing, removeEventListener: nothing, addListener: nothing, removeListener: nothing }));
  vi.spyOn(console, 'error').mockImplementation(nothing);
  vi.spyOn(console, 'info').mockImplementation(nothing);
  vi.spyOn(console, 'warn').mockImplementation(nothing);
});
afterEach(() => vi.restoreAllMocks());

describe('Add asset', () => {
  it('adds a holding with the amount and name typed, and opens empty the next time', async () => {
    await start();
    await openAdd();
    pick('BTC');
    await screen.findByRole('heading', { name: 'New asset' });
    fireEvent.change(amountField(), { target: { value: '2' } });
    fireEvent.change(nameField(), { target: { value: 'Ledger' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add asset' }));
    await waitFor(() => expect(heading('New asset')).toBeNull());
    expect(row('Ledger')).toBeTruthy();
    expect(dialogs()).toBe(0);

    await openAdd();
    pick('BTC');
    await screen.findByRole('heading', { name: 'New asset' });
    expect(amountField().value).toBe('');
    expect(nameField().value).not.toBe('Ledger');
  });

  it('Cancel forgets what was typed', async () => {
    await start([BTC]);
    await openAdd();
    pick('EUR');
    await screen.findByRole('heading', { name: 'New asset' });
    fireEvent.change(amountField(), { target: { value: '77' } });
    fireEvent.change(nameField(), { target: { value: 'Typed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(dialogs()).toBe(0));

    await openAdd(); // the currencies first again, not the details left
    pick('EUR');
    await screen.findByRole('heading', { name: 'New asset' });
    expect(amountField().value).toBe('');
    expect(nameField().value).not.toBe('Typed');
  });

  it('Change goes back to the currencies, and the next one starts empty', async () => {
    await start([BTC]);
    await openAdd();
    pick('EUR');
    await screen.findByRole('heading', { name: 'New asset' });
    fireEvent.change(amountField(), { target: { value: '77' } });
    fireEvent.click(screen.getByText('Change'));
    await screen.findByRole('heading', { name: 'Add asset' });
    pick('USD');
    await screen.findByRole('heading', { name: 'New asset' });
    expect(amountField().value).toBe('');
  });

  it('says what is wrong with the amount and keeps the window until it is right', async () => {
    await start([BTC]);
    await openAdd();
    pick('USD');
    await screen.findByRole('heading', { name: 'New asset' });
    fireEvent.click(screen.getByRole('button', { name: 'Add asset' }));
    await screen.findByRole('alert');
    expect(amountField().className).toContain('invalid');
    expect(heading('New asset')).toBeTruthy();
    fireEvent.change(amountField(), { target: { value: '5' } });
    expect(amountField().className).not.toContain('invalid');
    fireEvent.click(screen.getByRole('button', { name: 'Add asset' }));
    await waitFor(() => expect(dialogs()).toBe(0));
  });

  it('Escape leaves the search first, then closes it', async () => {
    await start([BTC]);
    await openAdd();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(heading('Add asset')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(heading('Add asset')).toBeNull());
  });

  it('"Connect a source" opens Settings at its start', async () => {
    await start([BTC]);
    await openAdd();
    fireEvent.click(screen.getByText('Connect a source'));
    await waitFor(() => expect(settingsMain()).toBeTruthy());
    expect(heading('Add asset')).toBeNull();
  });

  it('"Connect a source" of an empty wallet opens Settings at its start', async () => {
    await start();
    fireEvent.click(screen.getByText('Connect a source'));
    await waitFor(() => expect(settingsMain()).toBeTruthy());
  });

  it('"Add a wallet" of an empty wallet goes straight to its address; opened from Add after that, it is Add asset again', async () => {
    await start();
    fireEvent.click(screen.getByText('Add a wallet'));
    expect(await screen.findByLabelText('Address')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(heading('Add a wallet')).toBeNull());
    expect(heading('Add asset')).toBeNull();
    await openAdd();
    expect(screen.queryByLabelText('Address')).toBeNull();
  });

  it('"Import it" of an empty wallet opens the import in Settings', async () => {
    await start();
    await openAdd();
    fireEvent.click(screen.getByText('Import it'));
    await screen.findByPlaceholderText(/Paste your backup token/);
    expect(heading('Add asset')).toBeNull();
  });

  it('a wallet that has holdings is not offered the import there', async () => {
    await start([BTC]);
    await openAdd();
    expect(screen.queryByText('Import it')).toBeNull();
  });
});

describe('Edit holding', () => {
  it('opens with the holding\'s amount and name, and saves the change', async () => {
    await start([BTC, EUR]);
    edit('Cold storage');
    await screen.findByRole('heading', { name: 'Edit holding' });
    expect(amountField().value).toBe('0.5');
    expect(nameField().value).toBe('Cold storage');
    expect(screen.queryByText('Change')).toBeNull(); // the currency stays
    fireEvent.change(nameField(), { target: { value: 'Trezor' } });
    fireEvent.change(amountField(), { target: { value: '0.75' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(dialogs()).toBe(0));

    edit('Trezor');
    await screen.findByRole('heading', { name: 'Edit holding' });
    expect(amountField().value).toBe('0.75');
    expect(nameField().value).toBe('Trezor');
  });

  it('Cancel keeps the holding as it was; the next one opens with its own values', async () => {
    await start([BTC, EUR]);
    edit('Cold storage');
    await screen.findByRole('heading', { name: 'Edit holding' });
    fireEvent.change(amountField(), { target: { value: '9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(dialogs()).toBe(0));

    edit('Cash');
    await screen.findByRole('heading', { name: 'Edit holding' });
    expect(amountField().value).toBe('120');
    expect(nameField().value).toBe('Cash');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    edit('Cold storage');
    await screen.findByRole('heading', { name: 'Edit holding' });
    expect(amountField().value).toBe('0.5');
  });

  it('an amount made empty is refused, and the holding stays', async () => {
    await start([BTC]);
    edit('Cold storage');
    await screen.findByRole('heading', { name: 'Edit holding' });
    fireEvent.change(amountField(), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(dialogs()).toBe(0));
    edit('Cold storage');
    await screen.findByRole('heading', { name: 'Edit holding' });
    expect(amountField().value).toBe('0.5');
  });
});

describe('Delete asset', () => {
  it('asks first: Cancel keeps it, Delete removes it', async () => {
    await start([BTC, EUR]);
    remove('Cash');
    await screen.findByText('Delete asset?');
    expect(screen.getByText('EUR Cash', { selector: 'b' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText('Delete asset?')).toBeNull());
    expect(row('Cash')).toBeTruthy();

    remove('Cash');
    await screen.findByText('Delete asset?');
    fireEvent.click(within(document.querySelector('.dialog.confirm') as HTMLElement).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.queryByText('Delete asset?')).toBeNull());
    expect(row('Cash')).toBeUndefined();
    expect(row('Cold storage')).toBeTruthy();
  });

  it('asks about the holding picked, not one picked before', async () => {
    await start([BTC, EUR]);
    remove('Cash');
    await screen.findByText('Delete asset?');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    remove('Cold storage');
    await screen.findByText('Delete asset?');
    expect(screen.getByText('BTC Cold storage', { selector: 'b' })).toBeTruthy();
  });
});

describe('Settings', () => {
  it('opens at its start; Export and Back lead there and back', async () => {
    await start([BTC]);
    await openSettings();
    expect(settingsMain()).toBeTruthy();
    fireEvent.click(screen.getByText('Export'));
    await screen.findByText('Export backup');
    expect(settingsMain()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Back/ }));
    await waitFor(() => expect(settingsMain()).toBeTruthy());
  });

  it('opens at its start again after it was closed on another view', async () => {
    await start([BTC]);
    await openSettings();
    fireEvent.click(screen.getByText('Import'));
    await screen.findByPlaceholderText(/Paste your backup token/);
    fireEvent.click(screen.getByTitle('Close'));
    await waitFor(() => expect(dialogs()).toBe(0));
    await openSettings();
    expect(settingsMain()).toBeTruthy();
    expect(screen.queryByPlaceholderText(/Paste your backup token/)).toBeNull();
  });

  it('an integration\'s keys typed and left are gone the next time it opens', async () => {
    await start([BTC]);
    await openSettings();
    fireEvent.click(await screen.findByText('Binance', { selector: '.intg__name' }));
    await screen.findByRole('link', { name: /Binance API keys/ });
    fireEvent.change(keyField(), { target: { value: 'typed-key' } });
    expect(keyField().value).toBe('typed-key');
    fireEvent.click(screen.getByTitle('Close'));
    await waitFor(() => expect(dialogs()).toBe(0));
    await openSettings();
    expect(settingsMain()).toBeTruthy();
    fireEvent.click(screen.getByText('Binance', { selector: '.intg__name' }));
    await screen.findByRole('link', { name: /Binance API keys/ });
    expect(keyField().value).toBe('');
  });

  it('Back from an integration leads to the start of Settings', async () => {
    await start([BTC]);
    await openSettings();
    fireEvent.click(await screen.findByText('OKX', { selector: '.intg__name' }));
    await screen.findByRole('link', { name: /OKX API keys/ });
    fireEvent.click(screen.getByRole('button', { name: /Back/ }));
    await waitFor(() => expect(settingsMain()).toBeTruthy());
  });

  it('Change PIN: the new PIN opens the wallet, Settings says it changed, until it is closed', async () => {
    await start([BTC]);
    await openSettings();
    fireEvent.click(screen.getByText('Change PIN'));
    await screen.findByText('Step 1 of 3');
    typePin('2580');
    await screen.findByText('Step 2 of 3');
    typePin('1357');
    await screen.findByText('Step 3 of 3');
    typePin('1357');
    await screen.findByText(/^PIN changed/);
    expect(settingsMain()).toBeTruthy();

    fireEvent.click(screen.getByTitle('Close'));
    await waitFor(() => expect(dialogs()).toBe(0));
    await openSettings();
    expect(screen.queryByText(/^PIN changed/)).toBeNull();
    fireEvent.click(screen.getByTitle('Close'));
    fireEvent.click(screen.getByTitle('Lock'));
    await enterPin('1357');
  });

  it('Change PIN: Close on the first step goes back to Settings', async () => {
    await start([BTC]);
    await openSettings();
    fireEvent.click(screen.getByText('Change PIN'));
    await screen.findByText('Step 1 of 3');
    fireEvent.click(screen.getByRole('button', { name: /Back/ }));
    await waitFor(() => expect(settingsMain()).toBeTruthy());
    expect(screen.queryByText(/^PIN changed/)).toBeNull();
  });

  it('Passkey: opens its own window; Close goes back to Settings', async () => {
    await start([BTC]);
    await openSettings();
    fireEvent.click(screen.getByText('Passkey', { exact: false, selector: '.optbtn span' }));
    await waitFor(() => expect(settingsMain()).toBeNull());
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]);
    await waitFor(() => expect(settingsMain()).toBeTruthy());
  });

  it('Pass-phrase: Close on its first screen goes back to Settings', async () => {
    await start([BTC]);
    await openSettings();
    fireEvent.click(screen.getByText('Pass-phrase', { selector: '.optbtn span' }));
    await screen.findByText(/protects your backups/);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(settingsMain()).toBeTruthy());
  });

  it('a pass-phrase set from Export goes back to the export, which says so; left, it is not said again', async () => {
    await start([BTC]);
    await openSettings();
    fireEvent.click(screen.getByText('Export'));
    await screen.findByText('Export backup');
    fireEvent.click(screen.getByRole('button', { name: 'Set a pass-phrase' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Set a pass-phrase' }));
    typePin('2580');
    await screen.findByText('Write down your pass-phrase');
    const cover = await screen.findByRole('button', { name: /Tap to reveal/ });
    await waitFor(() => expect((cover as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(cover);
    await waitFor(() => expect(screen.getAllByRole('listitem')[0].textContent).toMatch(/^[a-z]+$/));
    const words = screen.getAllByRole('listitem').map((li) => li.textContent ?? '');
    fireEvent.click(screen.getByText('I wrote them down'));
    const positions = screen.getAllByText(/^Word \d$/).map((el) => Number(el.textContent?.slice(5)) - 1);
    screen.getAllByRole('textbox').forEach((f, i) => fireEvent.change(f, { target: { value: words[positions[i]] } }));
    fireEvent.click(screen.getByText('Save pass-phrase'));
    await screen.findByText('Pass-phrase set. This backup opens with it.', {}, { timeout: 10_000 });
    expect(screen.getByText('Export backup')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Back/ }));
    await waitFor(() => expect(settingsMain()).toBeTruthy());
    fireEvent.click(screen.getByText('Export'));
    await screen.findByText('Export backup');
    expect(screen.queryByText('Pass-phrase set. This backup opens with it.')).toBeNull();
  }, 20_000);
});

describe('one window at a time', () => {
  it('Edit opened after Delete was cancelled shows only the editor', async () => {
    await start([BTC, EUR]);
    remove('Cash');
    await screen.findByText('Delete asset?');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    edit('Cash');
    await screen.findByRole('heading', { name: 'Edit holding' });
    expect(screen.queryByText('Delete asset?')).toBeNull();
    expect(dialogs()).toBe(1);
  });
});

describe('a lock closes every window, and nothing typed survives it', () => {
  it('Add asset with an amount typed', async () => {
    await start([BTC]);
    await openAdd();
    pick('EUR');
    await screen.findByRole('heading', { name: 'New asset' });
    fireEvent.change(amountField(), { target: { value: '55' } });
    await lockAndUnlock();
    expect(dialogs()).toBe(0);
    await openAdd();
    pick('EUR');
    await screen.findByRole('heading', { name: 'New asset' });
    expect(amountField().value).toBe('');
  });

  it('Edit holding', async () => {
    await start([BTC]);
    edit('Cold storage');
    await screen.findByRole('heading', { name: 'Edit holding' });
    fireEvent.change(amountField(), { target: { value: '3' } });
    await lockAndUnlock();
    expect(dialogs()).toBe(0);
    edit('Cold storage');
    await screen.findByRole('heading', { name: 'Edit holding' });
    expect(amountField().value).toBe('0.5');
  });

  it('Delete asset?', async () => {
    await start([BTC]);
    remove('Cold storage');
    await screen.findByText('Delete asset?');
    await lockAndUnlock();
    expect(screen.queryByText('Delete asset?')).toBeNull();
    expect(row('Cold storage')).toBeTruthy();
  });

  it('an integration with keys typed', async () => {
    await start([BTC]);
    await openSettings();
    fireEvent.click(await screen.findByText('Binance', { selector: '.intg__name' }));
    await screen.findByRole('link', { name: /Binance API keys/ });
    fireEvent.change(keyField(), { target: { value: 'typed-key' } });
    expect(keyField().value).toBe('typed-key');
    await lockAndUnlock();
    expect(dialogs()).toBe(0);
    await openSettings();
    expect(settingsMain()).toBeTruthy();
    fireEvent.click(screen.getByText('Binance', { selector: '.intg__name' }));
    await screen.findByRole('link', { name: /Binance API keys/ });
    expect(keyField().value).toBe('');
  });

  it('Change PIN halfway', async () => {
    await start([BTC]);
    await openSettings();
    fireEvent.click(screen.getByText('Change PIN'));
    await screen.findByText('Step 1 of 3');
    typePin('2580');
    await screen.findByText('Step 2 of 3');
    // (the Lock button is under the window: the wallet locks by itself, as after a while)
    fireEvent.click(screen.getByTitle('Lock'));
    await enterPin('2580');
    expect(dialogs()).toBe(0);
    await openSettings();
    expect(settingsMain()).toBeTruthy();
  });

  it('the PIN note in Settings', async () => {
    await start([BTC]);
    await openSettings();
    fireEvent.click(screen.getByText('Change PIN'));
    typePin('2580');
    await screen.findByText('Step 2 of 3');
    typePin('1357');
    await screen.findByText('Step 3 of 3');
    typePin('1357');
    await screen.findByText(/^PIN changed/);
    fireEvent.click(screen.getByTitle('Lock'));
    await enterPin('1357');
    expect(dialogs()).toBe(0);
    await openSettings();
    expect(screen.queryByText(/^PIN changed/)).toBeNull();
  });

  it('Export open, when the wallet is changed in another tab', async () => {
    const wallet = await start([BTC]);
    await openSettings();
    fireEvent.click(screen.getByText('Export'));
    await screen.findByText('Export backup');
    wallet.saveElsewhere(await sealed('1111', [BTC]));
    await screen.findByText(/changed in another tab/);
    await enterPin('1111');
    expect(dialogs()).toBe(0);
    await openSettings();
    expect(settingsMain()).toBeTruthy();
  });

  it('Add asset open, when the wallet is changed in another tab', async () => {
    const wallet = await start([BTC]);
    await openAdd();
    wallet.saveElsewhere(await sealed('1111', [BTC]));
    await screen.findByText(/changed in another tab/);
    await enterPin('1111');
    expect(dialogs()).toBe(0);
  });
});

describe('a wallet this browser couldn\'t save', () => {
  it('its note\'s "Export backup" opens Settings at Export, and Back leads to the start of Settings', async () => {
    // the browser says nothing is stored (storage full): the wallet stays open, and says so after its next save
    const wallet = memoryWallet(await sealed('2580', [BTC]));
    const factory = { ...wallet.factory, isStored: () => false } as UserDataStorageFactory;
    render(<ColdWallet properties={{
      storageFactory: inMemoryStorageFactory,
      userDataStorageFactory: factory,
      integrationUserDataStorageFactory: inMemoryStorageFactory,
    }} />);
    await enterPin('2580');
    edit('Cold storage');
    await screen.findByRole('heading', { name: 'Edit holding' });
    fireEvent.change(amountField(), { target: { value: '0.6' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const note = await screen.findByText(/couldn.t save the wallet/);
    fireEvent.click(within(note).getByRole('button', { name: 'Export backup' }));
    await screen.findByText('Export backup', { selector: 'b' });
    fireEvent.click(screen.getByRole('button', { name: /Back/ }));
    await waitFor(() => expect(settingsMain()).toBeTruthy());
  });
});

describe('the start screen', () => {
  async function toStartScreen() {
    const wallet = memoryWallet(await sealed('2580', [BTC]));
    render(<ColdWallet properties={{
      storageFactory: inMemoryStorageFactory,
      userDataStorageFactory: wallet.factory,
      integrationUserDataStorageFactory: inMemoryStorageFactory,
    }} />);
    fireEvent.click(await screen.findByText('Forgot PIN?'));
    fireEvent.click(screen.getByText('Go to start screen'));
    await screen.findByRole('note');
  }

  it('Import opens the backup window once the terms are ticked, and Cancel leaves the start screen as it was', async () => {
    await toStartScreen();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByText(/Import/, { selector: 'button, button *' }));
    await screen.findByPlaceholderText(/Paste your backup token/);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByPlaceholderText(/Paste your backup token/)).toBeNull());
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText('Back to unlock')).toBeTruthy();
  });

  it('Back to unlock leaves nothing open, and the wallet opens as it was', async () => {
    await toStartScreen();
    fireEvent.click(screen.getByText('Back to unlock'));
    await enterPin('2580');
    expect(dialogs()).toBe(0);
    expect(row('Cold storage')).toBeTruthy();
  });
});

describe('the demo', () => {
  function startDemo() {
    function useHolder() {
      const [value, setValue] = useState<UserDataHolder>(() => initUserDataHolder(new UserData(), true));
      return [value, setValue] as ReturnType<UserDataStorageFactory['createStorage']>;
    }
    render(<ColdWallet startInDemoMode properties={{
      storageFactory: inMemoryStorageFactory,
      userDataStorageFactory: { createStorage: useHolder } as UserDataStorageFactory,
      integrationUserDataStorageFactory: inMemoryStorageFactory,
    }} />);
    return screen.findByTitle('Settings');
  }

  it('adds, edits and deletes a holding typed in, as a wallet does', async () => {
    await startDemo();
    await openAdd();
    pick('USD');
    await screen.findByRole('heading', { name: 'New asset' });
    fireEvent.change(amountField(), { target: { value: '40' } });
    fireEvent.change(nameField(), { target: { value: 'Demo cash' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add asset' }));
    await waitFor(() => expect(row('Demo cash')).toBeTruthy());
    edit('Demo cash');
    await screen.findByRole('heading', { name: 'Edit holding' });
    expect(amountField().value).toBe('40');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    remove('Demo cash');
    await screen.findByText('Delete asset?');
    fireEvent.click(within(document.querySelector('.dialog.confirm') as HTMLElement).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(row('Demo cash')).toBeUndefined());
  });

  it('Settings: no passkey in the demo, and its export says what the token is', async () => {
    await startDemo();
    await openSettings();
    const passkey = screen.getByText('Not in the demo').closest('button') as HTMLButtonElement;
    expect(passkey.disabled).toBe(true);
    fireEvent.click(screen.getByText('Export'));
    await screen.findByText(/backup of the demo wallet/);
    fireEvent.click(screen.getByRole('button', { name: /Back/ }));
    await waitFor(() => expect(settingsMain()).toBeTruthy());
  });

  it('tracking an address asks for a wallet of one\'s own; staying leaves Add asset open', async () => {
    await startDemo();
    await openAdd();
    fireEvent.click(screen.getByText('Add a wallet'));
    const stay = await screen.findByRole('button', { name: /Stay/ });
    fireEvent.click(stay);
    await waitFor(() => expect(screen.queryByRole('button', { name: /Stay/ })).toBeNull());
    expect(heading('Add asset')).toBeTruthy();
  });
});
