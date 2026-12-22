// MetaMask in Settings: it is switched on only with something to read (the addresses kept with the
// wallet, or the accounts MetaMask gives); its settings show the addresses it gives here. (The wallet's whole
// list: AddressesSettings.test.tsx.)
import React from 'react';
import { render, fireEvent, screen } from '@testing-library/react';
import type Props from '../Props';
import SettingsDialog from './SettingsDialog';
import { idleStore } from '../../refresh/refreshTestKit';

const A = '0x00000000000000000000000000000000000000a1';
const B = '0x00000000000000000000000000000000000000b2';

function propsFor(over: Record<string, unknown> = {}, accounts: Record<string, object> = {}) {
  const base: Record<string, unknown> = {
    demoPage: false,
    isDemoMode: false,
    userDataHolder: { pinCodeEncrypted: true, encryptedData: 'x' },
    userData: { id: 'w', assets: [], settings: { metaMask: { enabled: false, accounts } } },
    metaMaskSettingsEnabled: false,
    metaMaskHasProvider: false,
    metaMaskWallet: { accounts: [] },
    integrationSwitches: { connecting: () => false, refused: () => null, turn: vi.fn(), forgetRefusal: vi.fn() },
    refresh: { store: idleStore },
    metaMaskSwitch: { asking: false, refused: false, turn: vi.fn(), forgetRefusal: vi.fn() },
    changeUserData: vi.fn(),
    ...over,
  };
  return new Proxy(base, {
    get: (t, k: string) => (k in t ? t[k] : /^(set|load|toggle|revert|handle)/.test(k) ? vi.fn() : undefined),
    set: (t, k: string, v) => { t[k] = v; return true; },
  }) as unknown as Props;
}

/** Settings, open at the list of integrations (no `name`), or at the one named: its row tapped. */
function open(name: string | null, props: Props) {
  const view = render(<SettingsDialog props={props} onClose={vi.fn()} />);
  if (name) fireEvent.click(document.querySelector(`.intg__name[data-view="${name}"]`) as HTMLElement);
  return view;
}

function settings(name: string | null, over: Record<string, unknown> = {}, accounts: Record<string, object> = {}) {
  const props = propsFor(over, accounts);
  open(name, props);
  return props;
}

const calls = (f: unknown) => (f as ReturnType<typeof vi.fn>).mock.calls;
const panelSwitch = () => document.querySelector('.enable-row .switch') as HTMLElement;
const listSwitch = () => screen.getAllByRole('button')
  .find((b) => b.classList.contains('switch') && b.closest('.intg')?.textContent?.includes('MetaMask')) as HTMLElement;
const switchSays = (over: object) => ({ metaMaskSwitch: { asking: false, refused: false, turn: vi.fn(), forgetRefusal: vi.fn(), ...over } });

describe('MetaMask\'s switch', () => {
  it('can\'t be turned without MetaMask on this device, though addresses are kept: they are read anyway, as the wallet\'s own', () => {
    for (const accounts of [{}, { [A]: {} }, { hello: {} }] as Record<string, object>[]) { // (the last: an edited backup)
      const { unmount } = open('metamask', propsFor({}, accounts));
      expect((panelSwitch() as HTMLButtonElement).disabled).toBe(true);
      expect(panelSwitch().title).toBe('MetaMask isn’t on this device');
      expect(screen.queryByText(/hello/)).toBeNull();
      expect(!!screen.queryByText('MetaMask not detected')).toBe(!(A in accounts));
      unmount();
    }
  });

  it('without MetaMask on this device, says how to get it though the wallet follows a Tron or TON address: not one of MetaMask\'s', () => {
    settings('metamask', { userData: { id: 'w', assets: [], settings: { metaMask: { enabled: false, accounts: {} },
      addresses: [{ network: 'tron', address: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', addedAt: 0 }] } } });
    expect(screen.getByText('MetaMask not detected')).toBeTruthy();
    expect(screen.queryByText(/MetaMask isn’t on this device\. The wallet’s addresses/)).toBeNull();
  });

  it('is the same in the list and in its own settings: off it asks, on it is off at once, while asking it is called off', () => {
    for (const where of [null, 'metamask']) {
      for (const [over, says, shownOn, turned] of [
        [{}, {}, false, true],
        [{ metaMaskSettingsEnabled: true }, {}, true, false],
        [{}, { asking: true }, true, false],
        [{}, { refused: true }, false, true],
      ] as const) {
        const props = propsFor({ metaMaskHasProvider: true, ...over, ...switchSays(says) }, { [A]: {} });
        const { unmount } = open(where, props);
        const button = (where ? panelSwitch() : listSwitch()) as HTMLButtonElement;
        expect(button.disabled).toBe(false);
        expect(button.classList.contains('on')).toBe(shownOn);
        expect(!!screen.queryByText('Connecting… Allow it in MetaMask.')).toBe('asking' in says);
        expect(!!screen.queryByText('Not allowed in MetaMask. Open it and try again.')).toBe('refused' in says);
        fireEvent.click(button);
        expect(calls(props.metaMaskSwitch.turn)).toEqual([[turned]]);
        unmount();
      }
    }
  });

  it('in its own settings there is no Save or Cancel: it is saved at once', () => {
    settings('metamask', { metaMaskHasProvider: true }, { [A]: {} });
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  });
});

describe('the addresses in MetaMask\'s settings', () => {
  const on = { metaMaskSettingsEnabled: true, metaMaskHasProvider: true };

  it('are those it gives here; the wallet\'s others are a tap away, in Addresses', () => {
    settings('metamask', { ...on, metaMaskWallet: { accounts: [A] } }, { [A]: {}, [B]: {} });
    expect(screen.getByRole('button', { name: 'Copy address ' + A })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Copy address ' + B })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Addresses, names and token search' }));
    // (Addresses is open in its place, with the wallet's others too)
    expect(document.querySelector('.cfg-title')?.textContent).toBe('Addresses');
    expect(screen.getByRole('button', { name: 'Copy address ' + B })).toBeTruthy();
  });

  it('until MetaMask answers on this visit, are those it gave last time', () => {
    settings('metamask', { ...on, metaMaskWallet: {}, metaMaskGiven: [A] }, { [A]: {}, [B]: {} });
    expect(screen.getByRole('button', { name: 'Copy address ' + A })).toBeTruthy();
  });

  it('MetaMask off or not on this device, the way to the wallet\'s addresses stays usable; what is its own is dimmed', () => {
    for (const over of [{ metaMaskHasProvider: true }, { metaMaskSettingsEnabled: true, metaMaskHasProvider: false }]) {
      const { unmount } = open('metamask', propsFor(over, { [A]: {} }));
      // (a dimmed part takes no taps: .cfg-fields.off has pointer-events: none)
      const dimmed = (el: Element) => !!el.closest('.off');
      expect(dimmed(screen.getByRole('button', { name: 'Addresses, names and token search' }))).toBe(false);
      expect(dimmed(screen.getByText(/Read-only access/))).toBe(true);
      // (not on this device: where to get it, though addresses are kept)
      expect(!!screen.queryByRole('link', { name: 'Install MetaMask' })).toBe(!over.metaMaskHasProvider);
      unmount();
    }
  });
});

describe('MetaMask in the list of integrations', () => {
  it('names the accounts it gives here; none (locked, or none allowed to the site) is said so', () => {
    const on = { metaMaskSettingsEnabled: true, metaMaskHasProvider: true };
    const { unmount } = open(null, propsFor({ ...on, metaMaskWallet: { accounts: [] } }, { [A]: {}, [B]: {} }));
    expect(screen.getByText('No account shared now')).toBeTruthy();
    unmount();
    open(null, propsFor({ ...on, metaMaskWallet: { accounts: [A] } }, { [A]: {}, [B]: {} }));
    expect(screen.getByText('0x0000…00a1')).toBeTruthy();
  });

  const row = () => screen.getByText('MetaMask', { selector: '.intg__name' }).closest('.intg') as HTMLElement;
  const added = { id: 'w', assets: [], settings: { metaMask: { enabled: false, accounts: {} }, addresses: [{ network: 'evm', address: A, addedAt: 1 }] } };

  it('has a switch where MetaMask is on this device, whatever it gives and whatever addresses there are', () => {
    const none = { id: 'w', assets: [], settings: { metaMask: { enabled: false, accounts: {} } } };
    for (const userData of [none, added]) {
      for (const metaMaskHasProvider of [true, false]) {
        for (const metaMaskGiven of [[], [A]]) {
          const { unmount } = open(null, propsFor({ metaMaskHasProvider, metaMaskGiven, userData }));
          expect(!!row().querySelector('.switch')).toBe(metaMaskHasProvider);
          unmount();
        }
      }
    }
  });

  it('switched off while MetaMask is locked, keeps its switch', () => {
    const on = { metaMaskHasProvider: true, metaMaskGiven: [] };
    const { rerender } = open(null, propsFor({ ...on, metaMaskSettingsEnabled: true }));
    fireEvent.click(listSwitch());
    rerender(<SettingsDialog props={propsFor({ ...on, metaMaskSettingsEnabled: false })} onClose={vi.fn()} />);
    expect((listSwitch() as HTMLButtonElement).disabled).toBe(false);
    expect(row().textContent).toContain('Not connected');
  });
});
