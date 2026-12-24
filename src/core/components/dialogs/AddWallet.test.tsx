// A wallet added by its address, from each place that offers it: Settings, Add asset. (The form itself:
// AddressForm.test.tsx; the list of addresses: AddressesSettings.test.tsx.)
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type Props from '../Props';
import SettingsDialog from './SettingsDialog';
import EditDialog from './EditDialog';
import UserData, { UserSettings } from '../../domain/UserData';
import { back, settled, startOver } from '../../utils/backTestKit';
import { idleStore } from '../../refresh/refreshTestKit';
import { putCamera } from '../../utils/cameraTestKit';
import { metaMaskView } from './walletsTestKit';

const EVM = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
const A = '0x00000000000000000000000000000000000000a1';

function propsFor(addresses: string[] = [], over: Record<string, unknown> = {}) {
  const settings = Object.assign(new UserSettings(), { addresses: addresses.map((address) => ({ network: 'evm', address, addedAt: 0 })) });
  const base: Record<string, unknown> = {
    demoPage: false, isDemoMode: false, allAssets: [],
    userDataHolder: { pinCodeEncrypted: true, encryptedData: 'x' },
    userData: new UserData('w', settings, []),
    browserWallets: [], walletsSearched: true,
    integrationSwitches: { connecting: () => false, refused: () => null, turn: vi.fn(), forgetRefusal: vi.fn() },
    refresh: { store: idleStore },
    saveAddress: vi.fn(), changeUserData: vi.fn(), currencyOptions: () => [],
    ...over,
  };
  return new Proxy(base, {
    get: (t, k: string) => (k in t ? t[k] : /^(set|load|toggle|revert|handle)/.test(k) ? vi.fn() : undefined),
  }) as unknown as Props;
}
const settings = (addresses: string[] = [], over: Record<string, unknown> = {}) => {
  const props = propsFor(addresses, over), onClose = vi.fn();
  return { props, onClose, ...render(<SettingsDialog props={props} onClose={onClose} />) };
};
const row = (view: string) => document.querySelector(`[data-view="${view}"]`) as HTMLElement;
const title = () => document.querySelector('.cfg-title')?.textContent;
const address = () => screen.queryByLabelText('Address') as HTMLInputElement | null;

const tile = () => row('add-wallet');
const type = (text: string) => fireEvent.change(address() as HTMLInputElement, { target: { value: text } });
const send = () => fireEvent.submit(address()?.closest('form') as HTMLFormElement);

afterEach(async () => { await startOver(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('a wallet to add, in Settings', () => {
  it('is offered after those in this browser, and before the addresses: "another" once there is one of any kind', () => {
    const offered = (addresses: string[], over: Record<string, unknown> = {}) => {
      const { unmount } = settings(addresses, over);
      const block = tile().closest('.sect') as HTMLElement;
      const said = [tile().querySelector('span:last-child')?.firstChild?.textContent,
        [...block.querySelectorAll('[data-view]')].map((b) => (b as HTMLElement).dataset.view)];
      unmount();
      return said;
    };
    expect(offered([])).toEqual(['Add a wallet', ['add-wallet']]);
    expect(offered([], { browserWallets: [metaMaskView()] })).toEqual(['Add another wallet', ['metamask', 'add-wallet']]);
    expect(offered([A])).toEqual(['Add another wallet', ['add-wallet', 'addresses']]);
    // (one connected on another device isn't one here)
    expect(offered([], { browserWallets: [metaMaskView({ here: false, on: true })] })).toEqual(['Add a wallet', ['add-wallet']]);
  });

  it('opens the form at once; once added, it is on the list of addresses', () => {
    const { props } = settings();
    fireEvent.click(tile());
    expect(title()).toBe('Add a wallet');
    expect(document.activeElement).toBe(address());
    type(EVM);
    send();
    expect(vi.mocked(props.saveAddress).mock.calls).toEqual([[EVM.toLowerCase(), null]]);
    expect(title()).toBe('Addresses');
    // (the one before it wasn't kept here: the keyboard goes on from Back, then from the way to add one)
    expect(document.activeElement?.textContent).toBe('Back');
    fireEvent.click(document.activeElement as HTMLElement);
    expect(title()).toBeUndefined();
    expect(document.activeElement).toBe(tile());
  });

  it('knows the addresses there are: one isn\'t added twice, nor one of a key on the list', () => {
    const key = { network: 'bitcoin', address: 'zpub', name: 'Ledger', addedAt: 0 };
    const { props } = settings([A], { refresh: { store: idleStore, keyOfAddress: (a: string) => (a === EVM.toLowerCase() ? key : undefined) } });
    fireEvent.click(tile());
    type(A);
    expect(screen.getByText('Already on your list.')).toBeTruthy();
    send();
    type(EVM);
    expect(screen.getByText(/^Already counted in “Ledger”/)).toBeTruthy();
    send();
    expect(props.saveAddress).not.toHaveBeenCalled();
  });

  it('Back and Cancel leave it for Settings, nothing added, and the keyboard goes on from where it was opened', async () => {
    const { props, onClose } = settings();
    await settled();
    for (const leave of [() => fireEvent.click(document.querySelector('.backbtn') as HTMLElement),
      () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' })), back]) {
      fireEvent.click(tile());
      await settled();
      type(EVM);
      await leave();
      await settled();
      expect(title()).toBeUndefined();
      expect(document.activeElement).toBe(tile());
    }
    expect(props.saveAddress).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('says how: scanned first on a laptop, pasted first on a phone, and not scanned with no camera', async () => {
    const how = async (cameras: number, touch: boolean) => {
      putCamera({ cameras });
      vi.stubGlobal('matchMedia', (q: string) => ({ matches: touch && q.includes('coarse') }));
      const inSettings = settings();
      // (with a camera, the text is the same before it is known of)
      expect(tile().querySelector('small')?.textContent).toMatch(/scan its QR/i);
      await act(async () => { await Promise.resolve(); });
      const long = tile().querySelector('small')?.textContent;
      inSettings.unmount();
      const inAdd = render(<EditDialog props={propsFor()} editing={null} onClose={vi.fn()} onSettings={vi.fn()} />);
      await act(async () => { await Promise.resolve(); });
      const short = document.querySelector('.connect-cta small')?.textContent;
      inAdd.unmount();
      return [long, short];
    };
    expect(await how(1, false)).toEqual(['Scan its QR or paste its address', 'By its QR or address']);
    expect(await how(1, true)).toEqual(['Paste its address or scan its QR', 'By its address or QR']);
    expect(await how(0, false)).toEqual(['Paste its address', 'By its address']);
    expect(await how(0, true)).toEqual(['Paste its address', 'By its address']);
  });
});

describe('the addresses in Settings', () => {
  it('are one row: how many, and how far the search of their tokens is', () => {
    settings([A, EVM.toLowerCase()], { refresh: { store: idleStore, metaMaskScan: { done: 1, total: 8 } } });
    const said = row('addresses').closest('.intg')?.querySelector('.intg__status')?.textContent;
    expect(said).toBe('2 addresses · searching tokens 12%');
  });

  it('one added from their list is on it, and Back goes on to Settings', () => {
    const { props } = settings([A]);
    fireEvent.click(row('addresses'));
    fireEvent.click(document.querySelector('[data-add]') as HTMLElement);
    fireEvent.change(address() as HTMLInputElement, { target: { value: EVM } });
    fireEvent.submit(address()?.closest('form') as HTMLFormElement);
    expect(props.saveAddress).toHaveBeenCalledWith(EVM.toLowerCase(), null);
    expect(title()).toBe('Addresses');
    fireEvent.click(document.querySelector('.backbtn') as HTMLElement);
    expect(title()).toBeUndefined();
    expect(document.activeElement).toBe(row('addresses'));
  });
});

describe('Add asset', () => {
  it('Back leaves the address for the currencies, then closes the window', async () => {
    const onClose = vi.fn();
    render(<EditDialog props={propsFor()} editing={null} onClose={onClose} onSettings={vi.fn()} />);
    await settled();
    fireEvent.click(document.querySelector('.connect-cta') as HTMLElement);
    await settled();
    expect(address()).toBeTruthy();
    await back();
    expect(address()).toBeNull();
    expect(screen.getByPlaceholderText(/Search all currencies/)).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    await back();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  /** opened at adding a wallet, as from an empty portfolio */
  const atWallet = (over: Record<string, unknown> = {}) => {
    const onClose = vi.fn(), props = propsFor([], over);
    render(<EditDialog props={props} editing={null} wallet onClose={onClose} onSettings={vi.fn()} />);
    return { onClose, props };
  };

  it('opened at a wallet: added, or left by Cancel or Back, it closes; there is no choice under it', async () => {
    const added = atWallet();
    expect(screen.getByRole('heading', { name: 'Add a wallet' })).toBeTruthy();
    type(EVM);
    send();
    expect(vi.mocked(added.props.saveAddress).mock.calls).toEqual([[EVM.toLowerCase(), null]]);
    expect(added.onClose).toHaveBeenCalledTimes(1);
    await startOver();
    const left = atWallet();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(left.onClose).toHaveBeenCalledTimes(1);
    await startOver();
    const gone = atWallet();
    await settled();
    await back();
    expect(gone.onClose).toHaveBeenCalledTimes(1);
  });

  it('opened at a wallet in the demo, asks for one of one\'s own; staying leaves the choice', () => {
    const { onClose } = atWallet({ demoPage: true });
    expect(address()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Stay in demo' }));
    expect(screen.queryByText('Not in the demo')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Add asset' })).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });
});
