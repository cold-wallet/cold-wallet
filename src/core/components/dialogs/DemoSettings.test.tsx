// In the demo, integrations are samples: they switch on and off, take no keys, and anything real
// (another exchange, one's own keys, MetaMask) leads to creating a wallet of one's own.
import React from 'react';
import { render, fireEvent, screen } from '@testing-library/react';
import type Props from '../Props';
import SettingsDialog from './SettingsDialog';
import PinSetup from '../pin/PinSetup';
import { page } from '../../utils/page';
import { idleStore } from '../../refresh/refreshTestKit';
import { metaMaskView } from './walletsTestKit';

/** what closes the Settings window last opened */
let onClose = vi.fn();

/** Settings in the demo, at the list of integrations (no `name`), or at the one named: its row tapped. */
function demoSettings(name: string | null, over: Record<string, unknown> = {}) {
  const base: Record<string, unknown> = {
    demoPage: true,
    isDemoMode: true,
    userDataHolder: { pinCodeEncrypted: false, encryptedData: 'x', demo: true },
    userData: { id: 'd', assets: [], settings: {
      binanceIntegrationEnabled: true, binanceIntegrationApiKey: null, binanceIntegrationApiSecret: null,
      monobankIntegrationEnabled: false, metaMask: { enabled: true, accounts: { '0xdemo0123456789': {} } },
    } },
    browserWallets: [metaMaskView({ on: true, given: ['0xdemo0123456789'] })], walletsSearched: true,
    integrationSwitches: { connecting: () => false, refused: () => null, turn: vi.fn(), forgetRefusal: vi.fn() },
    refresh: { store: idleStore },
    changeUserData: vi.fn(),
    ...over,
  };
  const props = new Proxy(base, {
    get: (t, k: string) => (k in t ? t[k] : /^(set|load|toggle|revert|handle)/.test(k) ? vi.fn() : undefined),
    set: (t, k: string, v) => { t[k] = v; return true; },
  }) as unknown as Props;
  onClose = vi.fn();
  render(<SettingsDialog props={props} onClose={onClose} />);
  if (name) fireEvent.click(document.querySelector(`.intg__name[data-view="${name}"]`) as HTMLElement);
  return props;
}

describe('Settings in the demo', () => {
  it('takes no keys: the fields are empty and closed, with the way to connect one\'s own', () => {
    demoSettings('binance');
    const key = screen.getAllByPlaceholderText('Not needed in the demo')[0] as HTMLInputElement;
    expect(key.disabled).toBe(true);
    expect(key.value).toBe('');
    expect(screen.queryByRole('button', { name: /Show binance/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Connect your own' }));
    expect(screen.getByRole('dialog', { name: 'Not in the demo' }).textContent).toMatch(/your Binance account/);
  });

  it('has nothing to save: its switch turns the sample on and off', () => {
    const props = demoSettings('binance');
    expect(screen.queryByRole('button', { name: /Save|Remove/ })).toBeNull();
    fireEvent.click(screen.getByTitle('Disconnect'));
    expect(props.integrationSwitches.turn).toHaveBeenCalledWith('binance', false);
  });

  it('adding another wallet leads to creating one of one\'s own', () => {
    demoSettings(null);
    fireEvent.click(screen.getByRole('button', { name: /Add another wallet/ }));
    expect(screen.getByRole('dialog', { name: 'Not in the demo' }).textContent).toMatch(/an address of your own/);
    expect(screen.queryByLabelText('Address')).toBeNull();
  });

  it('switches a sample integration from the list without connecting anything', () => {
    const props = demoSettings(null);
    const switchOf = (name: string) => screen.getAllByRole('button').find((b) => b.classList.contains('switch') && b.closest('.intg')?.textContent?.includes(name)) as HTMLElement;
    fireEvent.click(switchOf('Monobank')); // off
    expect(props.integrationSwitches.turn).toHaveBeenCalledWith('monobank', true);
    fireEvent.click(switchOf('MetaMask')); // on
    expect(props.browserWallets[0].switch.turn).toHaveBeenCalledWith(false); // (asks nothing, see useWalletSwitches)
  });

  it('adding another exchange leads to creating a wallet', () => {
    demoSettings(null);
    fireEvent.click(screen.getByRole('button', { name: /Add exchange integration/ }));
    expect(screen.getByRole('dialog', { name: 'Not in the demo' })).toBeTruthy();
    expect(screen.queryByPlaceholderText('Search exchanges…')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Stay in demo' }));
    expect(screen.queryByRole('dialog', { name: 'Not in the demo' })).toBeNull();
  });

  it('MetaMask shows its sample wallet, never asks to install the extension', () => {
    demoSettings('metamask');
    expect(screen.getByRole('button', { name: 'Copy address 0xdemo0123456789' })).toBeTruthy();
    expect(screen.queryByText(/Get MetaMask|Found in this browser/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Connect your own' }));
    expect(screen.getByRole('dialog', { name: 'Not in the demo' }).textContent).toMatch(/your MetaMask/);
  });

  it('keeps "Connect your own" usable while the sample is switched off', () => {
    demoSettings('monobank'); // off in the demo
    const link = screen.getByRole('button', { name: 'Connect your own' });
    expect(link.closest('.cfg-fields')).toBeNull();
    fireEvent.click(link);
    expect(screen.getByRole('dialog', { name: 'Not in the demo' })).toBeTruthy();
  });

  it('"Not in the demo" takes the focus, keeps Escape to itself and gives the focus back', () => {
    demoSettings(null);
    const opener = screen.getByRole('button', { name: /Add exchange integration/ });
    opener.focus();
    fireEvent.click(opener);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Stay in demo' }));
    // the Settings window under it stays: Escape is this one's (what else hears it, hears it taken)
    const taken: boolean[] = [];
    const under = (e: KeyboardEvent) => taken.push(e.defaultPrevented);
    window.addEventListener('keydown', under);
    try {
      fireEvent.keyDown(window, { key: 'Escape' });
    } finally {
      window.removeEventListener('keydown', under);
    }
    expect(taken).toEqual([true]);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Not in the demo' })).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('Tab stays on the dialog\'s two buttons, even after a click on its text moved the focus away', () => {
    demoSettings(null);
    fireEvent.click(screen.getByRole('button', { name: /Add exchange integration/ }));
    const stay = screen.getByRole('button', { name: 'Stay in demo' });
    const leave = screen.getByRole('button', { name: 'Leave the demo' });
    fireEvent.keyDown(window, { key: 'Tab' });
    expect(document.activeElement).toBe(leave);
    fireEvent.keyDown(window, { key: 'Tab' });
    expect(document.activeElement).toBe(stay);
    (document.activeElement as HTMLElement).blur(); // the focus left the buttons
    fireEvent.keyDown(window, { key: 'Tab' });
    expect(document.activeElement).toBe(stay);
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(leave);
  });
});

describe('leaving the demo from "Not in the demo"', () => {
  afterEach(() => vi.restoreAllMocks());

  it('opens the start screen (or the wallet the device has) with a full page load', () => {
    const go = vi.spyOn(page, 'go').mockImplementation(() => undefined);
    demoSettings(null);
    fireEvent.click(screen.getByRole('button', { name: /Add exchange integration/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Leave the demo' }));
    expect(go).toHaveBeenCalledWith('/app');
  });
});

describe('a PIN chosen in the demo', () => {
  it('says a forgotten one only starts a new demo', () => {
    render(<PinSetup title="Set a PIN" onBack={() => undefined} onDone={async () => undefined} demo />);
    expect(screen.getByText(/a new demo starts/)).toBeTruthy();
    expect(screen.queryByText(/lost forever/)).toBeNull();
  });

  it('with a pass-phrase set in the demo, points to the pass-phrase first', () => {
    render(<PinSetup title="Change PIN" onBack={() => undefined} onDone={async () => undefined} demo hasPassPhrase />);
    expect(screen.queryByText(/a new demo starts/)).toBeNull();
    expect(screen.getByText(/pass-phrase/i)).toBeTruthy();
  });
});

describe('the rows of Settings, from the keyboard', () => {
  it('are buttons, and the keyboard goes on from Back, then from the row left', () => {
    const props = new Proxy({
      demoPage: true, isDemoMode: true,
      userDataHolder: {}, userData: { id: 'd', assets: [], settings: { addresses: [{ network: 'evm', address: '0x00000000000000000000000000000000000000a1', addedAt: 0 }] } }, integrationSwitches: { connecting: () => false, refused: () => null, turn: vi.fn(), forgetRefusal: vi.fn() }, refresh: { store: idleStore }, allAssets: [],
      priceService: { usdOf: () => 1 }, browserWallets: [metaMaskView()], walletsSearched: true,
    } as Record<string, unknown>, { get: (t, k: string) => (k in t ? t[k] : /^set/.test(k) ? vi.fn() : undefined) }) as unknown as Props;
    render(<SettingsDialog props={props} onClose={vi.fn()} />);
    const row = screen.getByRole('button', { name: 'Addresses' });
    row.focus();
    fireEvent.click(row);
    // (the click of the button is the row's: Addresses is open)
    expect(document.querySelector('.cfg-title')?.textContent).toBe('Addresses');
    expect(document.activeElement?.textContent).toBe('Back');
    fireEvent.click(document.activeElement as HTMLElement);
    expect(document.querySelector('.cfg-title')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Addresses' }));
    expect(screen.getByRole('button', { name: 'Binance' })).toBeTruthy();
  });
});
