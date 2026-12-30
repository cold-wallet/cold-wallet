// Saved keys and tokens of an integration are hidden; showing them asks for the PIN once while that
// integration is open, and again for another integration.
import React from 'react';
import { render, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type Props from '../Props';
import SettingsDialog from './SettingsDialog';
import { idleStore } from '../../refresh/refreshTestKit';

function typePin(pin: string) {
  pin.split('').forEach((d) => fireEvent.keyDown(window, { key: d }));
  fireEvent.keyDown(window, { key: 'Enter' });
}

const NAMES: Record<string, string> = { binance: 'Binance', okx: 'OKX', monobank: 'Monobank' };

function settingsFor(name: string, over: Record<string, unknown> = {}) {
  const base: Record<string, unknown> = {
    userDataHolder: { pinCodeEncrypted: true, encryptedData: 'cw2.x', demo: false },
    refresh: { store: idleStore },
    userData: { id: 'u', assets: [], settings: {
      binanceIntegrationEnabled: true, binanceIntegrationApiKey: 'BINANCE-KEY', binanceIntegrationApiSecret: 'BINANCE-SECRET',
      okxIntegrationEnabled: true, okxIntegrationApiKey: 'OKX-KEY', okxIntegrationApiSecret: 'OKX-SECRET', okxIntegrationPassPhrase: 'OKX-PASS',
    } },
    integrationSwitches: { connecting: () => false, refused: () => null, turn: vi.fn(), forgetRefusal: vi.fn() },
    browserWallets: [], walletsSearched: true,
    verifyPin: vi.fn(async (pin: string) => (pin === '2580' ? { pinKey: null, proof: null } : null)),
    ...over,
  };
  // anything else Settings reads: setters and loaders do nothing, flags are off
  const props = new Proxy(base, {
    get: (t, k: string) => (k in t ? t[k] : /^(set|load|toggle|revert|handle)/.test(k) ? vi.fn() : undefined),
    set: (t, k: string, v) => { t[k] = v; return true; },
  }) as unknown as Props;
  const view = render(<SettingsDialog props={props} onClose={vi.fn()} />);
  // (its row in the list of integrations opens it, as a tap does)
  fireEvent.click(screen.getByRole('button', { name: NAMES[name] }));
  return { props, view };
}
const field = (label: string) => screen.getByPlaceholderText(label) as HTMLInputElement;
const show = (label: string) => fireEvent.click(screen.getByRole('button', { name: `Show ${label}` }));

// (a browser offers to save what is typed into a password field)
it('are hidden without being a password field, and can not be copied until shown', async () => {
  vi.stubGlobal('CSS', { supports: (name: string) => name === '-webkit-text-security' });
  settingsFor('binance');
  const key = field('Binance API key');
  expect([key.type, key.className, key.autocomplete]).toEqual(['text', 'is-masked', 'off']);
  expect(document.querySelector('input[type=password]')).toBeNull();
  // (false: the browser is told not to)
  expect([fireEvent.copy(key), fireEvent.cut(key), fireEvent.dragStart(key), fireEvent.paste(key)]).toEqual([false, false, false, true]);
  show('Binance API key');
  typePin('2580');
  await waitFor(() => expect(key.className).toBe(''));
  expect(key.type).toBe('text');
  expect(fireEvent.copy(key)).toBe(true);
  expect(field('Binance API secret').className).toBe('is-masked');
  vi.unstubAllGlobals();
});

it('a double-click picks the whole key, not the part up to the next - or /', () => {
  settingsFor('binance', { userDataHolder: { pinCodeEncrypted: false, encryptedData: 'x', demo: true } });
  const key = field('Binance API key');
  for (const shown of [false, true]) {
    if (shown) show('Binance API key');
    key.setSelectionRange(0, 7);
    fireEvent.doubleClick(key);
    expect([key.selectionStart, key.selectionEnd]).toEqual([0, 11]);
  }
});

// (a screen reader says what is in the field)
it('a hidden saved key is not in its field; what is typed there is a new one', () => {
  const saveIntegrationKeys = vi.fn();
  const { userData } = settingsFor('binance', { saveIntegrationKeys, userDataHolder: { pinCodeEncrypted: false, encryptedData: 'x', demo: true },
    userData: { id: 'u', assets: [], settings: { binanceIntegrationApiKey: 'BINANCE-KEY', binanceIntegrationApiSecret: 'BINANCE-SECRET' } } }).props;
  expect(userData.settings.binanceIntegrationEnabled).toBeFalsy();
  const [key, secret] = [field('Binance API key'), field('Binance API secret')];
  expect([key.value, secret.value]).toEqual(['•'.repeat(11), '•'.repeat(14)]);
  const save = () => screen.getByRole('button', { name: /^Saved?$/ }) as HTMLButtonElement;
  expect(save().disabled).toBe(true);
  show('Binance API key');
  expect(key.value).toBe('BINANCE-KEY');
  fireEvent.click(screen.getByRole('button', { name: 'Hide Binance API key' }));
  expect(key.value).toBe('•'.repeat(11));
  // typed at the end of the dots, then on
  fireEvent.change(key, { target: { value: '•'.repeat(11) + 'N' } });
  expect(key.value).toBe('N');
  fireEvent.change(key, { target: { value: 'NEW' } });
  fireEvent.click(save());
  expect(saveIntegrationKeys).toHaveBeenCalledWith('binance', expect.objectContaining({ key: 'NEW', secret: 'BINANCE-SECRET' }));
  expect(key.value).toBe('•••');
  // one taken away: none is left of the old
  fireEvent.change(secret, { target: { value: '•'.repeat(13) } });
  expect(secret.value).toBe('');
  expect(save().disabled).toBe(true);
});

describe('a key that is not saved', () => {
  const NONE = { userData: { id: 'u', assets: [], settings: {} } };
  const SAVED = { userData: { id: 'u', assets: [], settings: { binanceIntegrationApiKey: 'BINANCE-KEY', binanceIntegrationApiSecret: 'BINANCE-SECRET' } } };
  const eye = (label: string) => screen.queryByRole('button', { name: new RegExp(`^(Show|Hide) ${label}$`) });
  const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
  const asked = () => screen.queryByRole('dialog', { name: /^Show saved/ });

  it('has no button to show it while its field is empty', () => {
    settingsFor('binance', NONE);
    expect([eye('Binance API key'), eye('Binance API secret')]).toEqual([null, null]);
    type('Binance API key', 'NEW');
    expect([!!eye('Binance API key'), eye('Binance API secret')]).toEqual([true, null]);
    type('Binance API key', '');
    expect(eye('Binance API key')).toBeNull();
  });

  it('is shown without the PIN', () => {
    settingsFor('binance', NONE);
    type('Binance API key', 'NEW');
    expect(field('Binance API key').type).toBe('password');
    show('Binance API key');
    expect(asked()).toBeNull();
    expect([field('Binance API key').type, field('Binance API key').value]).toEqual(['text', 'NEW']);
  });

  it('typed over a saved one, shows nothing of that one, nor the others that are saved', async () => {
    settingsFor('binance', SAVED);
    type('Binance API key', '•'.repeat(11) + 'N');
    show('Binance API key');
    expect(asked()).toBeNull();
    expect(field('Binance API key').value).toBe('N');
    show('Binance API secret');
    expect(asked()).toBeTruthy();
    expect(field('Binance API secret').value).toBe('•'.repeat(14));
  });

  it('is hidden as it is saved, and from then on asks for the PIN; another one shown doesn\'t show it', async () => {
    settingsFor('binance', { ...SAVED, saveIntegrationKeys: vi.fn() });
    type('Binance API key', 'NEW');
    show('Binance API key');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect([field('Binance API key').type, field('Binance API key').value]).toEqual(['password', '•••']);
    show('Binance API secret');
    expect(asked()).toBeTruthy();
    typePin('2580');
    await waitFor(() => expect(field('Binance API secret').type).toBe('text'));
    expect(field('Binance API key').value).toBe('•••');
  });
});

it('the PIN is asked for "the token" where that is what is saved', async () => {
  settingsFor('monobank', { userData: { id: 'u', assets: [], settings: { monobankIntegrationToken: 'tok' } } });
  show('Monobank API token');
  await screen.findByRole('dialog', { name: 'Show saved token' });
  expect(screen.getByText(/to show the Monobank token/)).toBeTruthy();
});

describe('showing saved keys', () => {
  it('keeps API keys and secrets hidden by default', () => {
    settingsFor('binance');
    expect(field('Binance API key').type).toBe('password');
    expect(field('Binance API secret').type).toBe('password');
  });

  it('asks for the PIN once, then shows the other keys of the same integration without asking', async () => {
    const { props } = settingsFor('okx');
    show('OKX API secret');
    await screen.findByRole('dialog', { name: 'Show saved keys' });
    expect(field('OKX API secret').type).toBe('password');
    typePin('1111');
    await waitFor(() => expect(screen.getAllByRole('status').map((s) => s.textContent).join(' ')).toMatch(/Wrong PIN/));
    expect(field('OKX API secret').type).toBe('password');
    typePin('2580');
    await waitFor(() => expect(field('OKX API secret').type).toBe('text'));
    expect(screen.queryByRole('dialog', { name: 'Show saved keys' })).toBeNull();
    show('OKX API key');
    show('OKX API pass-phrase');
    expect(field('OKX API key').type).toBe('text');
    expect(field('OKX API pass-phrase').type).toBe('text');
    expect(props.verifyPin).toHaveBeenCalledTimes(2);
    // hiding again needs nothing
    fireEvent.click(screen.getByRole('button', { name: 'Hide OKX API key' }));
    expect(field('OKX API key').type).toBe('password');
  });

  it('asks again when the same dialog switches to another integration', async () => {
    settingsFor('okx');
    show('OKX API key');
    typePin('2580');
    await waitFor(() => expect(field('OKX API key').type).toBe('text'));
    // the same Settings dialog, now on Binance
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.click(screen.getByRole('button', { name: 'Binance' }));
    show('Binance API key');
    await screen.findByRole('dialog', { name: 'Show saved keys' });
    expect(field('Binance API key').type).toBe('password');
  });

  it('cancelling leaves the keys hidden', async () => {
    settingsFor('binance');
    show('Binance API secret');
    const dialog = await screen.findByRole('dialog', { name: 'Show saved keys' });
    fireEvent.click(within(dialog).getByText('Back'));
    expect(screen.queryByRole('dialog', { name: 'Show saved keys' })).toBeNull();
    expect(field('Binance API secret').type).toBe('password');
  });

  it('never calls a browser failure a wrong PIN', async () => {
    settingsFor('binance', { verifyPin: vi.fn(async () => { throw new Error('out of memory'); }) });
    show('Binance API secret');
    typePin('2580');
    await waitFor(() => expect(screen.getAllByRole('status').map((s) => s.textContent).join(' ')).toMatch(/couldn't check the PIN/));
    expect(field('Binance API secret').type).toBe('password');
  });

  it('a wallet without a PIN (the demo) shows them without asking', () => {
    settingsFor('binance', { userDataHolder: { pinCodeEncrypted: false, encryptedData: 'x', demo: true } });
    show('Binance API secret');
    expect(field('Binance API secret').type).toBe('text');
  });
});
