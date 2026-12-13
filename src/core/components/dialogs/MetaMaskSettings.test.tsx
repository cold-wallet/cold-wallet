// MetaMask in Settings: it is switched on only with something to read (the addresses kept with the
// wallet, or the accounts MetaMask gives); its settings show the addresses it gives here. (The wallet's whole
// list: AddressesSettings.test.tsx.)
import React from 'react';
import { render, fireEvent, screen, act } from '@testing-library/react';
import type Props from '../Props';
import SettingsDialog from './SettingsDialog';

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
    setIntegrationWindowNameSelected: vi.fn(),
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

  it('not saved when MetaMask answers after Settings is closed: what changed since stays', async () => {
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

describe('the addresses in MetaMask\'s settings', () => {
  const on = { metaMaskSettingsEnabled: true, metaMaskHasProvider: true };

  it('are those it gives here; the wallet\'s others are a tap away, in Addresses', () => {
    const props = settings('metamask', { ...on, metaMaskWallet: { accounts: [A] } }, { [A]: {}, [B]: {} });
    expect(screen.getByRole('button', { name: 'Copy address ' + A })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Copy address ' + B })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Addresses, names and token search' }));
    expect(props.setIntegrationWindowNameSelected).toHaveBeenCalledWith('addresses');
  });

  it('until MetaMask answers on this visit, are those it gave last time', () => {
    settings('metamask', { ...on, metaMaskWallet: {}, metaMaskGiven: [A] }, { [A]: {}, [B]: {} });
    expect(screen.getByRole('button', { name: 'Copy address ' + A })).toBeTruthy();
  });

  it('MetaMask off or not on this device, the way to the wallet\'s addresses stays usable; what is its own is dimmed', () => {
    for (const over of [{ metaMaskHasProvider: true }, { metaMaskSettingsEnabled: true, metaMaskHasProvider: false }]) {
      const { unmount } = render(<SettingsDialog props={propsFor('metamask', over, { [A]: {} })} />);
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
    const { unmount } = render(<SettingsDialog props={propsFor(null, { ...on, metaMaskWallet: { accounts: [] } }, { [A]: {}, [B]: {} })} />);
    expect(screen.getByText('No account shared now')).toBeTruthy();
    unmount();
    render(<SettingsDialog props={propsFor(null, { ...on, metaMaskWallet: { accounts: [A] } }, { [A]: {}, [B]: {} })} />);
    expect(screen.getByText('0x0000…00a1')).toBeTruthy();
  });

  const row = () => screen.getByText('MetaMask', { selector: '.intg__name' }).closest('.intg') as HTMLElement;
  const added = { id: 'w', assets: [], settings: { metaMask: { enabled: false, accounts: {} }, addresses: [{ network: 'evm', address: A, addedAt: 1 }] } };

  it('has a switch where MetaMask is on this device, whatever it gives and whatever addresses there are', () => {
    const none = { id: 'w', assets: [], settings: { metaMask: { enabled: false, accounts: {} } } };
    for (const userData of [none, added]) {
      for (const metaMaskHasProvider of [true, false]) {
        for (const metaMaskGiven of [[], [A]]) {
          const { unmount } = render(<SettingsDialog props={propsFor(null, { metaMaskHasProvider, metaMaskGiven, userData })} />);
          expect(!!row().querySelector('.switch')).toBe(metaMaskHasProvider);
          unmount();
        }
      }
    }
  });

  it('switched off while MetaMask is locked, keeps its switch', () => {
    const on = { metaMaskHasProvider: true, metaMaskGiven: [] };
    const { rerender } = render(<SettingsDialog props={propsFor(null, { ...on, metaMaskSettingsEnabled: true })} />);
    fireEvent.click(listSwitch());
    rerender(<SettingsDialog props={propsFor(null, { ...on, metaMaskSettingsEnabled: false })} />);
    expect((listSwitch() as HTMLButtonElement).disabled).toBe(false);
    expect(row().textContent).toContain('Not connected');
  });

  it('says it is connecting while MetaMask asks, and that it was turned down; not once tried again', async () => {
    let give: (ok: boolean) => void = () => undefined;
    settings(null, { metaMaskHasProvider: true, metaMaskHandleConnect: vi.fn(() => new Promise<boolean>((r) => { give = r; })) });
    const answer = (ok: boolean) => act(async () => { give(ok); await Promise.resolve(); await Promise.resolve(); });
    fireEvent.click(listSwitch());
    expect(row().textContent).toContain('Connecting…');
    expect((listSwitch() as HTMLButtonElement).disabled).toBe(true);
    await answer(false);
    expect(row().textContent).toContain('Not allowed in MetaMask');
    expect((listSwitch() as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(listSwitch());
    await answer(true);
    expect(row().textContent).not.toMatch(/Not allowed|Connecting/);
  });

  it('asked from the list, its answer is taken in its settings too, and the other way: one request, said in both', async () => {
    for (const from of [null, 'metamask']) {
      let give: (ok: boolean) => void = () => undefined;
      const over = { metaMaskHasProvider: true, metaMaskHandleConnect: vi.fn(() => new Promise<boolean>((r) => { give = r; })) };
      const here = propsFor(from, over), there = propsFor(from ? null : 'metamask', over);
      const switchIn = (p: typeof here) => (p.integrationWindowNameSelected ? panelSwitch() : listSwitch()) as HTMLButtonElement;
      const answer = (ok: boolean) => act(async () => { give(ok); await Promise.resolve(); await Promise.resolve(); });
      const { rerender, unmount } = render(<SettingsDialog props={here} />);
      fireEvent.click(switchIn(here));
      rerender(<SettingsDialog props={there} />);
      expect(switchIn(there).disabled).toBe(true);
      expect(screen.getByText(/Connecting…/)).toBeTruthy();
      fireEvent.click(switchIn(there));
      await answer(true);
      expect(over.metaMaskHandleConnect).toHaveBeenCalledTimes(1);
      expect(calls(there.setUserData)[0][0].settings.metaMask.enabled).toBe(true);
      expect(there.setMetaMaskSettingsEnabled).toHaveBeenCalledWith(true);
      expect(screen.queryByText(/Connecting…/)).toBeNull();
      // turned down while the other is open: said in the list
      fireEvent.click(switchIn(there));
      await answer(false);
      rerender(<SettingsDialog props={propsFor(null, over)} />);
      expect(row().textContent).toContain('Not allowed in MetaMask');
      expect((listSwitch() as HTMLButtonElement).disabled).toBe(false);
      unmount();
    }
  });

  it('still being asked as Settings is opened again, is said so', () => {
    settings(null, { metaMaskHasProvider: true, metaMaskIsConnecting: true });
    expect(row().textContent).toContain('Connecting…');
    expect((listSwitch() as HTMLButtonElement).disabled).toBe(true);
  });
});
