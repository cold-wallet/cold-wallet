// The wallets in the browser in Settings: those found are listed, each is connected on its own; its settings show the
// addresses it gives here. (The wallet's whole list: AddressesSettings.test.tsx.)
import React from 'react';
import { render, fireEvent, screen } from '@testing-library/react';
import type Props from '../Props';
import type { BrowserWalletView } from '../Props';
import SettingsDialog from './SettingsDialog';
import { idleStore } from '../../refresh/refreshTestKit';
import { metaMaskView, RABBY, walletView } from './walletsTestKit';

const A = '0x00000000000000000000000000000000000000a1';
const B = '0x00000000000000000000000000000000000000b2';

/** the wallet's settings: its addresses, and the wallets in the browser connected in it, first the first connected */
const settingsWith = (addresses: string[], connected: string[] = []) => ({
  metaMask: { enabled: connected.includes('metamask'), accounts: {}, since: connected.indexOf('metamask') + 1 },
  browserWallets: Object.fromEntries(connected.filter((k) => k !== 'metamask').map((k) => [k, { name: 'Rabby', since: connected.indexOf(k) + 1 }])),
  addresses: addresses.map((address) => ({ network: 'evm', address, addedAt: 0 })),
});

function propsFor(browserWallets: BrowserWalletView[], addresses: string[] = [], over: Record<string, unknown> = {}, connected?: string[]) {
  const base: Record<string, unknown> = {
    demoPage: false,
    isDemoMode: false,
    userDataHolder: { pinCodeEncrypted: true, encryptedData: 'x' },
    userData: { id: 'w', assets: [], settings: settingsWith(addresses, connected ?? browserWallets.filter((v) => v.on).map((v) => v.wallet.key)) },
    browserWallets, walletsSearched: true,
    integrationSwitches: { connecting: () => false, refused: () => null, turn: vi.fn(), forgetRefusal: vi.fn() },
    refresh: { store: idleStore },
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

const calls = (f: unknown) => (f as ReturnType<typeof vi.fn>).mock.calls;
const panelSwitch = () => document.querySelector('.enable-row .switch') as HTMLElement;
const row = (name: string) => screen.getByText(name, { selector: '.intg__name' }).closest('.intg') as HTMLElement;
const listSwitch = (name = 'MetaMask') => row(name).querySelector('.switch') as HTMLElement;
/** the names of the wallets listed (after them: another one to add, the addresses) */
const listed = () =>
  [...(screen.getByText('Wallets').closest('.sect')?.querySelectorAll('.intg-grid:not(.intg-grid--after) .intg__name') ?? [])].map((n) => n.textContent);

describe('a wallet\'s switch', () => {
  it('is the same in the list and in its own settings: off it asks, on it is off at once, while asking it is called off', () => {
    for (const wallet of ['metamask', RABBY.key]) {
      const [make, name] = wallet === 'metamask' ? [metaMaskView, 'MetaMask'] as const
        : [(over: Parameters<typeof metaMaskView>[0]) => walletView(RABBY, over), 'Rabby'] as const;
      for (const where of [null, wallet]) {
        for (const [on, says, shownOn, turned] of [
          [false, {}, false, true],
          [true, {}, true, false],
          [false, { asking: true }, true, false],
          [false, { refused: true }, false, true],
        ] as const) {
          const view = make({ on, switch: says });
          const { unmount } = open(where, propsFor([view], [A]));
          const button = (where ? panelSwitch() : listSwitch(name)) as HTMLButtonElement;
          expect(button.disabled).toBe(false);
          expect(button.classList.contains('on')).toBe(shownOn);
          expect(!!screen.queryByText(`Connecting… Allow it in ${name}.`)).toBe('asking' in says);
          expect(!!screen.queryByText(`Not allowed in ${name}. Open it and try again.`)).toBe('refused' in says);
          fireEvent.click(button);
          expect(calls(view.switch.turn)).toEqual([[turned]]);
          unmount();
        }
      }
    }
  });

  it('turns its own wallet alone', () => {
    const [metaMask, rabby] = [metaMaskView({ on: true, given: [A] }), walletView(RABBY)];
    open(null, propsFor([metaMask, rabby], [A]));
    fireEvent.click(listSwitch('Rabby'));
    expect([calls(metaMask.switch.turn), calls(rabby.switch.turn)]).toEqual([[], [[true]]]);
  });

  it('in its own settings there is no Save or Cancel: it is saved at once', () => {
    open('metamask', propsFor([metaMaskView()], [A]));
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  });

  it('why it wasn\'t allowed is said until Settings, where it was seen, is closed: of that wallet alone', async () => {
    const [metaMask, rabby] = [metaMaskView(), walletView(RABBY, { switch: { refused: true } })];
    open(null, propsFor([metaMask, rabby])).unmount();
    await Promise.resolve();
    expect([calls(metaMask.switch.forgetRefusal).length, calls(rabby.switch.forgetRefusal).length]).toEqual([0, 1]);
  });
});

describe('a wallet\'s settings', () => {
  it('show the addresses it gives here; the wallet\'s others are a tap away, in Addresses', () => {
    open('metamask', propsFor([metaMaskView({ on: true, given: [A] })], [A, B]));
    expect(screen.getByRole('button', { name: 'Copy address ' + A })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Copy address ' + B })).toBeNull();
    expect(screen.queryByText(/Nothing is read from it/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Addresses, names and token search' }));
    // (Addresses is open in its place, with the wallet's others too)
    expect(document.querySelector('.cfg-title')?.textContent).toBe('Addresses');
    expect(screen.getByRole('button', { name: 'Copy address ' + B })).toBeTruthy();
  });

  it('not connected, say that it will ask, and that nothing is read from it; the addresses it gave before aren\'t its', () => {
    open(RABBY.key, propsFor([metaMaskView(), walletView(RABBY, { given: [A] })], [A]));
    expect(document.querySelector('.cfg-title')?.textContent).toBe('Rabby');
    expect((document.querySelector('.cfg-title img') as HTMLImageElement).getAttribute('src')).toBe(RABBY.icon);
    expect(screen.getByText('Rabby will ask which of its addresses to give this site')).toBeTruthy();
    expect(screen.getByText(/Nothing is read from it until you connect it/)).toBeTruthy();
    expect(screen.getByText('Read-only: Cold Wallet asks only for your addresses, never for a signature, a transaction or your seed phrase.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Copy address ' + A })).toBeNull();
  });

  it('say, before MetaMask is allowed, that its list of permissions is the same for every site; not of another wallet, nor once it is on', () => {
    const says = (key: string, view: BrowserWalletView) => {
      const { unmount } = open(key, propsFor([view], [A]));
      const said = !!screen.queryByText(/MetaMask shows every site the same list of permissions/);
      unmount();
      return said;
    };
    expect(says('metamask', metaMaskView())).toBe(true);
    expect(says('metamask', metaMaskView({ switch: { asking: true } }))).toBe(true);
    expect(says('metamask', metaMaskView({ on: true, given: [A] }))).toBe(false);
    expect(says(RABBY.key, walletView(RABBY))).toBe(false);
  });

  it('show a bar while the wallet is waited for, and only then', () => {
    const { unmount } = open('metamask', propsFor([metaMaskView({ switch: { asking: true } })]));
    expect(screen.getByRole('progressbar', { name: 'Connecting… Allow it in MetaMask.' })).toBeTruthy();
    unmount();
    open('metamask', propsFor([metaMaskView()]));
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('say which other wallet gives an address too, and that it is counted once', () => {
    const both = () => [metaMaskView({ on: true, given: [A] }), walletView(RABBY, { on: true, given: [A, B] })];
    const { unmount } = open(RABBY.key, propsFor(both(), [A, B]));
    const lines = () => [...document.querySelectorAll('.wallet-card__addr')].map((l) => l.querySelector('.wallet-card__also')?.textContent ?? '');
    expect(lines()).toEqual(['· also in MetaMask', '']);
    expect(screen.getByText(/counted once, under the wallet connected first/)).toBeTruthy();
    unmount();
    // (MetaMask off: Rabby's alone)
    open(RABBY.key, propsFor([metaMaskView({ given: [A] }), walletView(RABBY, { on: true, given: [A, B] })], [A, B]));
    expect(lines()).toEqual(['', '']);
    expect(screen.queryByText(/counted once/)).toBeNull();
  });

  it('go back to the list when the wallet is gone from the browser', () => {
    const { rerender } = open(RABBY.key, propsFor([walletView(RABBY)]));
    // (connected in the wallet, it is known of all the same)
    for (const views of [[walletView(RABBY, { here: false, on: true })], []]) {
      rerender(<SettingsDialog props={propsFor(views)} onClose={vi.fn()} />);
      expect(document.querySelector('.cfg-title')).toBeNull();
      expect(screen.getByText('Exchanges and banks')).toBeTruthy();
    }
  });
});

describe('the wallets in the list', () => {
  it('are those in this browser, not among the exchanges; one connected on another device isn\'t shown', () => {
    open(null, propsFor([metaMaskView({ here: false, on: true, given: [] }), walletView(RABBY)]));
    expect(listed()).toEqual(['Rabby']);
    expect(row('Rabby').textContent).toContain('Found · not connected');
    expect(screen.queryByText('MetaMask', { selector: '.intg__name' })).toBeNull();
  });

  it('are listed with the connected first; one switched here stays in its place until the list is opened again', () => {
    const phantom = (on: boolean) => walletView({ key: 'wallet:app.phantom', name: 'Phantom' }, { on });
    const views = (metaMask: boolean, rabby: boolean) => [metaMaskView({ on: metaMask }), phantom(false), walletView(RABBY, { on: rabby })];
    const { rerender } = open(null, propsFor(views(false, true)));
    expect(listed()).toEqual(['Rabby', 'MetaMask', 'Phantom']);
    rerender(<SettingsDialog props={propsFor(views(true, false))} onClose={vi.fn()} />);
    expect(listed()).toEqual(['Rabby', 'MetaMask', 'Phantom']);
    // (its own settings opened, and back)
    fireEvent.click(screen.getByText('Phantom', { selector: '.intg__name' }));
    fireEvent.click(document.querySelector('.backbtn') as HTMLElement);
    expect(listed()).toEqual(['MetaMask', 'Phantom', 'Rabby']);
  });

  it('name the accounts they give here; none (locked, or none allowed to the site) is said so', () => {
    open(null, propsFor([metaMaskView({ on: true }), walletView(RABBY, { on: true, given: [A] })], [A, B]));
    expect(row('MetaMask').textContent).toContain('No account shared now');
    expect(row('Rabby').textContent).toContain('0x0000…00a1');
  });

  it('say how far the search of their own addresses is', () => {
    const scanOf = (key: string) => (key === RABBY.key ? { done: 1, total: 4 } : null);
    open(null, propsFor([metaMaskView({ on: true, given: [A] }), walletView(RABBY, { on: true, given: [A, B] })], [A, B], { refresh: { store: idleStore, scanOf } }));
    expect(row('MetaMask').textContent).not.toContain('searching');
    expect(row('Rabby').textContent).toContain('2 addresses · searching tokens 25%');
  });

  it('none in this browser: says how one would come here; not before they were looked for, nor once a wallet was added by its address', () => {
    const says = () => !!screen.queryByText(/^A wallet extension, such as MetaMask or Rabby, shows up here by itself/);
    const { rerender } = open(null, propsFor([], [], { walletsSearched: false }));
    expect(says()).toBe(false);
    rerender(<SettingsDialog props={propsFor([metaMaskView({ here: false, on: true })])} onClose={vi.fn()} />);
    expect([says(), listed()]).toEqual([true, []]);
    expect(screen.getByRole('link', { name: 'Get MetaMask' }).getAttribute('href')).toBe('https://metamask.io');
    rerender(<SettingsDialog props={propsFor([], [A])} onClose={vi.fn()} />);
    expect(says()).toBe(false);
    rerender(<SettingsDialog props={propsFor([metaMaskView()])} onClose={vi.fn()} />);
    expect(says()).toBe(false);
  });

  it('on a phone: the one whose app the page is open in; in a phone\'s own browser, how to come by that', () => {
    const phone = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) MetaMaskMobile');
    try {
      const { unmount } = open(null, propsFor([metaMaskView()]));
      expect(listed()).toEqual(['MetaMask']);
      unmount();
      open(null, propsFor([]));
      expect(screen.getByText(/open this site in the browser inside your wallet’s app/)).toBeTruthy();
      expect(screen.queryByText(/wallet extension/)).toBeNull();
    } finally {
      phone.mockRestore();
    }
  });
});
