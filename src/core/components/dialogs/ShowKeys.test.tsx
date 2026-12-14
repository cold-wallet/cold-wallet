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

function settingsFor(name: string, over: Record<string, unknown> = {}) {
  const base: Record<string, unknown> = {
    integrationWindowNameSelected: name,
    importOrExportSettingRequested: null,
    pinCodeSettingsRequested: false,
    passPhraseSettingsRequested: false,
    userDataHolder: { pinCodeEncrypted: true, encryptedData: 'cw2.x', demo: false },
    refresh: { store: idleStore },
    userData: { id: 'u', assets: [], settings: {
      binanceIntegrationEnabled: true, binanceIntegrationApiKey: 'BINANCE-KEY', binanceIntegrationApiSecret: 'BINANCE-SECRET',
      okxIntegrationEnabled: true, okxIntegrationApiKey: 'OKX-KEY', okxIntegrationApiSecret: 'OKX-SECRET', okxIntegrationPassPhrase: 'OKX-PASS',
    } },
    integrationSwitches: { connecting: () => false, refused: () => null, turn: vi.fn(), forgetRefusal: vi.fn() },
    metaMaskSwitch: { asking: false, refused: false, turn: vi.fn(), forgetRefusal: vi.fn() },
    verifyPin: vi.fn(async (pin: string) => (pin === '2580' ? { pinKey: null, proof: null } : null)),
    ...over,
  };
  // anything else Settings reads: setters and loaders do nothing, flags are off
  const props = new Proxy(base, {
    get: (t, k: string) => (k in t ? t[k] : /^(set|load|stateReset|toggle|revert|handle)/.test(k) ? vi.fn() : undefined),
    set: (t, k: string, v) => { t[k] = v; return true; },
  }) as unknown as Props;
  const view = render(<SettingsDialog props={props} />);
  return { props, view };
}
const field = (label: string) => screen.getByPlaceholderText(label) as HTMLInputElement;
const show = (label: string) => fireEvent.click(screen.getByRole('button', { name: `Show ${label}` }));

// (a browser offers to save what is typed into a password field)
it('are hidden without being a password field, and can not be copied until shown', async () => {
  vi.stubGlobal('CSS', { supports: (name: string) => name === '-webkit-text-security' });
  settingsFor('binance');
  const key = field('binance API key');
  expect([key.type, key.className, key.autocomplete]).toEqual(['text', 'is-masked', 'off']);
  expect(document.querySelector('input[type=password]')).toBeNull();
  // (false: the browser is told not to)
  expect([fireEvent.copy(key), fireEvent.cut(key), fireEvent.dragStart(key), fireEvent.paste(key)]).toEqual([false, false, false, true]);
  show('binance API key');
  typePin('2580');
  await waitFor(() => expect(key.className).toBe(''));
  expect(key.type).toBe('text');
  expect(fireEvent.copy(key)).toBe(true);
  expect(field('binance API secret').className).toBe('is-masked');
  vi.unstubAllGlobals();
});

it('a double-click picks the whole key, not the part up to the next - or /', () => {
  settingsFor('binance', { userDataHolder: { pinCodeEncrypted: false, encryptedData: 'x', demo: true } });
  const key = field('binance API key');
  for (const shown of [false, true]) {
    if (shown) show('binance API key');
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
  const [key, secret] = [field('binance API key'), field('binance API secret')];
  expect([key.value, secret.value]).toEqual(['•'.repeat(11), '•'.repeat(14)]);
  const save = () => screen.getByRole('button', { name: /^Saved?$/ }) as HTMLButtonElement;
  expect(save().disabled).toBe(true);
  show('binance API key');
  expect(key.value).toBe('BINANCE-KEY');
  fireEvent.click(screen.getByRole('button', { name: 'Hide binance API key' }));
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

describe('showing saved keys', () => {
  it('keeps API keys and secrets hidden by default', () => {
    settingsFor('binance');
    expect(field('binance API key').type).toBe('password');
    expect(field('binance API secret').type).toBe('password');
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
    const { props, view } = settingsFor('okx');
    show('OKX API key');
    typePin('2580');
    await waitFor(() => expect(field('OKX API key').type).toBe('text'));
    // the same Settings dialog, now on Binance
    (props as unknown as Record<string, unknown>).integrationWindowNameSelected = 'binance';
    view.rerender(<SettingsDialog props={props} />);
    show('binance API key');
    await screen.findByRole('dialog', { name: 'Show saved keys' });
    expect(field('binance API key').type).toBe('password');
  });

  it('cancelling leaves the keys hidden', async () => {
    settingsFor('binance');
    show('binance API secret');
    const dialog = await screen.findByRole('dialog', { name: 'Show saved keys' });
    fireEvent.click(within(dialog).getByText('Back'));
    expect(screen.queryByRole('dialog', { name: 'Show saved keys' })).toBeNull();
    expect(field('binance API secret').type).toBe('password');
  });

  it('never calls a browser failure a wrong PIN', async () => {
    settingsFor('binance', { verifyPin: vi.fn(async () => { throw new Error('out of memory'); }) });
    show('binance API secret');
    typePin('2580');
    await waitFor(() => expect(screen.getAllByRole('status').map((s) => s.textContent).join(' ')).toMatch(/couldn't check the PIN/));
    expect(field('binance API secret').type).toBe('password');
  });

  it('a wallet without a PIN (the demo) shows them without asking', () => {
    settingsFor('binance', { userDataHolder: { pinCodeEncrypted: false, encryptedData: 'x', demo: true } });
    show('binance API secret');
    expect(field('binance API secret').type).toBe('text');
  });
});
