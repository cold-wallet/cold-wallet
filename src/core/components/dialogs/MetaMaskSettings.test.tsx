// MetaMask in Settings: it is switched on only with something to read (the addresses kept with the
// wallet, or the accounts MetaMask gives); an address MetaMask gives is marked as its, one it doesn't
// give can be taken off the wallet.
import React from 'react';
import { render, fireEvent, screen, act, within } from '@testing-library/react';
import type Props from '../Props';
import SettingsDialog from './SettingsDialog';
import { back, settled, startOver } from '../../utils/backTestKit';

const A = '0x00000000000000000000000000000000000000a1';
const B = '0x00000000000000000000000000000000000000b2';

function propsFor(name: string | null, over: Record<string, unknown> = {}, accounts: Record<string, object> = {}) {
  const base: Record<string, unknown> = {
    demoPage: false,
    isDemoMode: false,
    integrationWindowNameSelected: name,
    importOrExportSettingRequested: null,
    pinCodeSettingsRequested: false,
    passPhraseSettingsRequested: false,
    userDataHolder: { pinCodeEncrypted: true, encryptedData: 'x' },
    userData: { id: 'w', assets: [], settings: { metaMask: { enabled: false, accounts } } },
    metaMaskSettingsEnabled: false,
    metaMaskHasProvider: false,
    metaMaskWallet: { accounts: [] },
    enabledCcxtIntegrations: new Set(),
    refresh: {},
    metaMaskHandleConnect: vi.fn(async () => false),
    removeMetaMaskAddress: vi.fn(),
    searchAllMetaMaskTokens: vi.fn(),
    setUserData: vi.fn(),
    setMetaMaskSettingsEnabled: vi.fn(),
    ...over,
  };
  return new Proxy(base, {
    get: (t, k: string) => (k in t ? t[k] : /^(set|load|stateReset|toggle|revert|handle)/.test(k) ? vi.fn() : undefined),
    set: (t, k: string, v) => { t[k] = v; return true; },
  }) as unknown as Props;
}

function settings(name: string | null, over: Record<string, unknown> = {}, accounts: Record<string, object> = {}) {
  const props = propsFor(name, over, accounts);
  render(<SettingsDialog props={props} />);
  return props;
}

const calls = (f: unknown) => (f as ReturnType<typeof vi.fn>).mock.calls;
const panelSwitch = () => document.querySelector('.enable-row .switch') as HTMLElement;
const listSwitch = () => screen.getAllByRole('button')
  .find((b) => b.classList.contains('switch') && b.closest('.intg')?.textContent?.includes('MetaMask')) as HTMLElement;
const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

describe('switching MetaMask on', () => {
  it('stays off with nothing to read: no MetaMask on this device and no address kept', async () => {
    const props = settings('metamask');
    fireEvent.click(panelSwitch());
    await settle();
    expect(props.metaMaskHandleConnect).not.toHaveBeenCalled();
    expect(props.setMetaMaskSettingsEnabled).not.toHaveBeenCalled();
    expect(screen.getByText('MetaMask not detected')).toBeTruthy();
  });

  it('stays off without MetaMask on this device, though addresses are kept: they are read anyway, as the wallet\'s own', async () => {
    const props = settings('metamask', {}, { [A]: {} });
    // (its switch can't be turned here, and says why)
    expect((panelSwitch() as HTMLButtonElement).disabled).toBe(true);
    expect(panelSwitch().title).toBe('MetaMask isn’t on this device');
    fireEvent.click(panelSwitch());
    await settle();
    expect(props.metaMaskHandleConnect).not.toHaveBeenCalled();
    expect(props.setMetaMaskSettingsEnabled).not.toHaveBeenCalled();
  });

  it('stays off when MetaMask is turned down and no address is kept', async () => {
    const props = settings('metamask', { metaMaskHasProvider: true });
    fireEvent.click(panelSwitch());
    await settle();
    expect(props.metaMaskHandleConnect).toHaveBeenCalled();
    expect(props.setMetaMaskSettingsEnabled).not.toHaveBeenCalled();
  });

  it('goes on when MetaMask gives its accounts', async () => {
    const props = settings('metamask', { metaMaskHasProvider: true, metaMaskHandleConnect: vi.fn(async () => true) });
    fireEvent.click(panelSwitch());
    await settle();
    expect(props.setMetaMaskSettingsEnabled).toHaveBeenCalledWith(true);
  });

  it('in its own settings, on is saved at once: there is no Save or Cancel', async () => {
    const props = settings('metamask', { metaMaskHasProvider: true, metaMaskHandleConnect: vi.fn(async () => true) }, { [A]: {} });
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    fireEvent.click(panelSwitch());
    await settle();
    expect(calls(props.setUserData)[0][0].settings.metaMask.enabled).toBe(true);
  });

  it('in its own settings, off is saved at once, and Back doesn\'t put it back', async () => {
    const on = propsFor('metamask', { metaMaskSettingsEnabled: true, metaMaskHasProvider: true }, { [A]: {} });
    on.userData.settings.metaMask.enabled = true;
    render(<SettingsDialog props={on} />);
    fireEvent.click(panelSwitch());
    await settle();
    expect(calls(on.setUserData)[0][0].settings.metaMask.enabled).toBe(false);
    expect(on.setMetaMaskSettingsEnabled).toHaveBeenCalledWith(false);
    fireEvent.click(screen.getAllByRole('button', { name: 'Back' })[0]);
    expect(on.setMetaMaskSettingsEnabled).toHaveBeenCalledTimes(1); // nothing put back
  });

  it('from the list, stays off when MetaMask is turned down, though addresses are kept', async () => {
    const props = settings(null, { metaMaskHasProvider: true }, { [A]: {} });
    fireEvent.click(listSwitch());
    await settle();
    expect(props.metaMaskHandleConnect).toHaveBeenCalled();
    expect(props.setMetaMaskSettingsEnabled).not.toHaveBeenCalled();
    expect(calls(props.setUserData)).toHaveLength(0);
  });

  it('from the list, saved over the wallet as it is once MetaMask answers (what changed meanwhile stays)', async () => {
    let give: (ok: boolean) => void = () => undefined;
    const connect = vi.fn(() => new Promise<boolean>((r) => { give = r; }));
    const first = propsFor(null, { metaMaskHasProvider: true, metaMaskHandleConnect: connect }, { [A]: {} });
    const { rerender } = render(<SettingsDialog props={first} />);
    fireEvent.click(listSwitch());
    // while MetaMask's window is open, the chart view is changed
    const later = propsFor(null, { metaMaskHasProvider: true, metaMaskHandleConnect: connect }, { [A]: {} });
    later.userData.settings.chartView = 'donut';
    rerender(<SettingsDialog props={later} />);
    await act(async () => { give(true); await Promise.resolve(); await Promise.resolve(); });
    expect(calls(first.setUserData)).toHaveLength(0);
    const saved = calls(later.setUserData)[0][0];
    expect(saved.settings.metaMask.enabled).toBe(true);
    expect(saved.settings.chartView).toBe('donut');
  });

  it('not saved when MetaMask answers after the view is gone (Back, or Settings closed): what changed since stays', async () => {
    for (const where of ['metamask', null]) {
      let give: (ok: boolean) => void = () => undefined;
      const connect = vi.fn(() => new Promise<boolean>((r) => { give = r; }));
      const props = propsFor(where, { metaMaskHasProvider: true, metaMaskHandleConnect: connect }, { [A]: {} });
      const { unmount } = render(<SettingsDialog props={props} />);
      fireEvent.click(where ? panelSwitch() : listSwitch());
      unmount();
      await act(async () => { give(true); await Promise.resolve(); await Promise.resolve(); });
      expect(calls(props.setUserData)).toHaveLength(0);
      expect(props.setMetaMaskSettingsEnabled).not.toHaveBeenCalled();
    }
  });

  it('a kept key that isn\'t an address (an edited backup) is no address: nothing to read', async () => {
    const props = settings('metamask', {}, { hello: {} });
    expect(screen.queryByText(/hello/)).toBeNull();
    fireEvent.click(panelSwitch());
    await settle();
    expect(props.setMetaMaskSettingsEnabled).not.toHaveBeenCalled();
  });
});

describe('the addresses kept with MetaMask', () => {
  it('MetaMask off, the one it gives is the wallet\'s own: not marked, and it can be taken off', () => {
    settings('metamask', { metaMaskHasProvider: true, metaMaskWallet: { accounts: [A] } }, { [A]: {}, [B]: {} });
    expect(screen.queryAllByText('MetaMask', { selector: '.wallet-card__src' })).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Remove ' + A })).toBeTruthy();
  });

  it('until MetaMask answers on this visit, the one it gave last time is its here too, as on the dashboard', () => {
    settings('metamask', { metaMaskSettingsEnabled: true, metaMaskHasProvider: true, metaMaskWallet: {}, metaMaskGiven: [A] },
      { [A]: {}, [B]: {} });
    expect(screen.getAllByText('MetaMask', { selector: '.wallet-card__src' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Remove ' + A })).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove ' + B })).toBeTruthy();
  });

  it('MetaMask off or not on this device, the addresses, their search and small balances stay usable', () => {
    for (const over of [{ metaMaskHasProvider: true }, { metaMaskSettingsEnabled: true, metaMaskHasProvider: false }]) {
      const { unmount } = render(<SettingsDialog props={propsFor('metamask', over, { [A]: {} })} />);
      // (a dimmed part takes no taps: .cfg-fields.off has pointer-events: none)
      const dimmed = (el: Element) => !!el.closest('.off');
      expect(dimmed(screen.getByRole('button', { name: 'Remove ' + A }))).toBe(false);
      expect(dimmed(screen.getByRole('button', { name: 'Search all now' }))).toBe(false);
      expect(dimmed(screen.getByText('Hide small balances'))).toBe(false);
      // what is MetaMask's own is
      expect(dimmed(screen.getByText(/Read-only access/))).toBe(true);
      unmount();
    }
  });

  it('one MetaMask gives is marked as its and stays; another can be taken off, asked first', () => {
    const props = settings('metamask', { metaMaskSettingsEnabled: true, metaMaskHasProvider: true, metaMaskWallet: { accounts: [A.toUpperCase().replace('0X', '0x')] } },
      { [A]: {}, [B]: {} });
    expect(screen.getAllByText('MetaMask', { selector: '.wallet-card__src' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Remove ' + A })).toBeNull();

    // asked in a window of its own, showing the whole address: Cancel, Escape or a tap beside it keep it
    fireEvent.click(screen.getByRole('button', { name: 'Remove ' + B }));
    const asked = screen.getByRole('dialog', { name: 'Remove address?' });
    expect(asked.textContent).toContain(B);
    fireEvent.click(within(asked).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Remove address?' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Remove ' + B }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Remove address?' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Remove ' + B }));
    // a drag out of the box (selecting the address) ends on the scrim: not a tap beside it
    const box = screen.getByRole('dialog', { name: 'Remove address?' });
    const scrim = box.parentElement as HTMLElement;
    fireEvent.pointerDown(box.querySelector('code') as HTMLElement);
    fireEvent.click(scrim);
    expect(screen.getByRole('dialog', { name: 'Remove address?' })).toBeTruthy();
    fireEvent.pointerDown(scrim);
    fireEvent.click(scrim);
    expect(screen.queryByRole('dialog', { name: 'Remove address?' })).toBeNull();
    expect(props.removeMetaMaskAddress).not.toHaveBeenCalled();
    expect(props.stateReset).not.toHaveBeenCalled(); // the Settings window stays

    fireEvent.click(screen.getByRole('button', { name: 'Remove ' + B }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Remove address?' })).getByRole('button', { name: 'Remove' }));
    expect(props.removeMetaMaskAddress).toHaveBeenCalledWith(B);
    expect(screen.queryByRole('dialog', { name: 'Remove address?' })).toBeNull();
  });

  it('without MetaMask on this device, each can be taken off', () => {
    settings('metamask', {}, { [A]: {}, [B]: {} });
    expect(screen.queryByText('MetaMask', { selector: '.wallet-card__src' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove ' + A })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove ' + B })).toBeTruthy();
  });

  it('the question goes when MetaMask starts giving the address meanwhile, and isn\'t back after', () => {
    const props = propsFor('metamask', { metaMaskHasProvider: true }, { [A]: {}, [B]: {} });
    const { rerender } = render(<SettingsDialog props={props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove ' + B }));
    expect(screen.getByRole('dialog', { name: 'Remove address?' })).toBeTruthy();

    rerender(<SettingsDialog props={propsFor('metamask', { metaMaskSettingsEnabled: true, metaMaskHasProvider: true, metaMaskWallet: { accounts: [B] } }, { [A]: {}, [B]: {} })} />);
    expect(screen.queryByRole('dialog', { name: 'Remove address?' })).toBeNull();
    expect(screen.getAllByText('MetaMask', { selector: '.wallet-card__src' })).toHaveLength(1);
    // the keyboard stays in the Settings window: on the other address there is to remove
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Remove ' + A }));

    rerender(<SettingsDialog props={propsFor('metamask', { metaMaskHasProvider: true }, { [A]: {}, [B]: {} })} />);
    expect(screen.queryByRole('dialog', { name: 'Remove address?' })).toBeNull();
    expect(props.removeMetaMaskAddress).not.toHaveBeenCalled();
  });

  it('kept, the keyboard goes back to its own button, though the click didn\'t focus it (Safari)', async () => {
    await startOver();
    settings('metamask', {}, { [A]: {}, [B]: {} });
    const own = () => screen.getByRole('button', { name: 'Remove ' + B });
    const ask = () => {
      (document.activeElement as HTMLElement | null)?.blur();
      fireEvent.click(own()); // (a click focuses nothing here, as in Safari)
      expect(document.activeElement).toBe(within(screen.getByRole('dialog', { name: 'Remove address?' })).getByRole('button', { name: 'Cancel' }));
    };
    ask();
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Remove address?' })).getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement).toBe(own());
    ask();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.activeElement).toBe(own());
    ask();
    const scrim = (screen.getByRole('dialog', { name: 'Remove address?' }).parentElement as HTMLElement);
    fireEvent.pointerDown(scrim);
    fireEvent.click(scrim);
    expect(document.activeElement).toBe(own());
    // Back too: a moment later, from the page's history
    await settled();
    ask();
    await settled();
    await back();
    expect(screen.queryByRole('dialog', { name: 'Remove address?' })).toBeNull();
    expect(document.activeElement).toBe(own());
  });

  const removeThrough = (address: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Remove ' + address }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Remove address?' })).getByRole('button', { name: 'Remove' }));
  };

  it('removed, the keyboard goes on from the next address, the one before at the end, or Back', () => {
    const C = '0x00000000000000000000000000000000000000c3';
    const { unmount } = render(<SettingsDialog props={propsFor('metamask', {}, { [A]: {}, [B]: {}, [C]: {} })} />);
    removeThrough(A);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Remove ' + B }));
    removeThrough(C);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Remove ' + B }));
    unmount();

    settings('metamask', {}, { [A]: {} });
    removeThrough(A);
    expect((document.activeElement as HTMLElement).classList.contains('backbtn')).toBe(true);
  });
});

describe('searching all the tokens', () => {
  it('can be asked for while MetaMask is on', () => {
    const props = settings('metamask', { metaMaskSettingsEnabled: true }, { [A]: {} });
    fireEvent.click(screen.getByRole('button', { name: 'Search all now' }));
    expect(props.searchAllMetaMaskTokens).toHaveBeenCalled();
  });

  it('shows how far it is instead while one goes', () => {
    settings('metamask', { metaMaskSettingsEnabled: true, refresh: { metaMaskScan: { done: 250, total: 1000 } } }, { [A]: {} });
    expect(screen.queryByRole('button', { name: 'Search all now' })).toBeNull();
    expect(screen.getByText('25%')).toBeTruthy();
  });

  it('can be asked for while MetaMask is off: the wallet\'s addresses are read then too', () => {
    const props = settings('metamask', {}, { [A]: {} });
    fireEvent.click(screen.getByRole('button', { name: 'Search all now' }));
    expect(props.searchAllMetaMaskTokens).toHaveBeenCalled();
  });
});

describe('MetaMask in the list of integrations', () => {
  it('names the accounts it gives here; none (locked, or none allowed to the site) is said so', () => {
    const on = { metaMaskSettingsEnabled: true, metaMaskHasProvider: true };
    const { unmount } = render(<SettingsDialog props={propsFor(null, { ...on, metaMaskWallet: { accounts: [] } }, { [A]: {}, [B]: {} })} />);
    expect(screen.getByText('No account shared now')).toBeTruthy();
    unmount();
    render(<SettingsDialog props={propsFor(null, { ...on, metaMaskWallet: { accounts: [A] } }, { [A]: {}, [B]: {} })} />);
    expect(screen.getByText('0x0000…00a1')).toBeTruthy();
  });
});
