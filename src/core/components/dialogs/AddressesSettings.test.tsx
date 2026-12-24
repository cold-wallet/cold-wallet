// Settings → Addresses: the wallet's whole list. One MetaMask gives here is marked as its and stays; any
// can be given a name; another can be taken off, asked first; one is added by pasting it.
import React from 'react';
import { cleanup, render, fireEvent, screen, within } from '@testing-library/react';
import type Props from '../Props';
import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import PriceService from '../../services/PriceService';
import SettingsDialog from './SettingsDialog';
import { back, settled, startOver } from '../../utils/backTestKit';
import { idleStore } from '../../refresh/refreshTestKit';
import { metaMaskView, RABBY, walletView } from './walletsTestKit';

const address = (end: string) => '0x' + end.padStart(40, '0');
const [A, B, C] = ['a1', 'b2', 'c3'].map(address);
const NEW = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
type Entry = { address: string; name?: string; network?: string };
const TRON = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const TON = 'UQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_p0p';

function propsFor(list: Entry[], over: Record<string, unknown> = {}) {
  const base: Record<string, unknown> = {
    demoPage: false,
    userDataHolder: { pinCodeEncrypted: true, encryptedData: 'x' },
    userData: { id: 'w', assets: [], settings: {
      metaMask: { enabled: false, accounts: {} }, addresses: list.map((a) => ({ network: 'evm', addedAt: 0, ...a })),
    } },
    browserWallets: [metaMaskView()], walletsSearched: true,
    integrationSwitches: { connecting: () => false, refused: () => null, turn: vi.fn(), forgetRefusal: vi.fn() },
    allAssets: [],
    priceService: new PriceService({ ETHUSDT: '1000' }, [], {}, {}, { USD: 1 }),
    pricePending: () => false,
    refresh: { store: idleStore },
    saveAddress: vi.fn(),
    removeMetaMaskAddress: vi.fn(),
    searchAllMetaMaskTokens: vi.fn(),
    changeUserData: vi.fn(),
    ...over,
  };
  return new Proxy(base, {
    get: (t, k: string) => (k in t ? t[k] : /^(set|load|toggle|revert|handle)/.test(k) ? (t[k] = vi.fn()) : undefined),
  }) as unknown as Props;
}
/** Settings with Addresses open in it, its row tapped (`listed`: left at the list of wallets). With no address there is no
 *  row: the last one was taken off while they were open. */
const open = (props: Props, listed = false) => {
  const onClose = vi.fn();
  const none = !listed && !props.userData.settings.addresses?.length;
  const view = render(<SettingsDialog props={none ? propsFor([{ address: A }]) : props} onClose={onClose} />);
  if (!listed) fireEvent.click(document.querySelector('.intg__name[data-view="addresses"]') as HTMLElement);
  if (none) view.rerender(<SettingsDialog props={props} onClose={onClose} />);
  return { onClose, ...view };
};
const show = (list: Entry[], over: Record<string, unknown> = {}, listed = false) => {
  const props = propsFor(list, over);
  return { props, ...open(props, listed) };
};
const gives = (...given: string[]) => ({ browserWallets: [metaMaskView({ on: true, given })] });
const short = (a: string) => a.slice(0, 6) + '…' + a.slice(-4);
const more = (called: string) => screen.getByRole('button', { name: 'More for ' + called });
const removeButton = (a: string) => screen.queryByRole('button', { name: 'Remove ' + a });
const question = () => screen.queryByRole('dialog', { name: 'Remove address?' }) as HTMLElement;
const marks = () => screen.queryAllByText('MetaMask', { selector: '.wallet-card__src' });
/** its buttons opened, Remove pressed */
const askFor = (a: string) => {
  if (!removeButton(a)) fireEvent.click(more(short(a)));
  fireEvent.click(removeButton(a) as HTMLElement);
};

describe('the list', () => {
  it('says what each holds, by its name; how far its search is; MetaMask\'s are marked', () => {
    const held = (a: string, amount: string) => Object.assign(
      new AssetDTO('metamask ETH Base ' + a, 'ETH', amount, 'ETH Base', 8, AssetType.crypto), { address: a });
    const { container } = show([{ address: A, name: 'Main' }, { address: B }, { address: C }], {
      ...gives(A), allAssets: [held(A, '2'), held(B, '0.5')],
      refresh: { store: idleStore, scanOfAddress: (a: string) => (a === C ? { done: 42, total: 100 } : null) },
    });
    const rows = [...container.querySelectorAll('.addr-row')].map((r) => r.textContent);
    expect(rows[0]).toMatch(/^MainMetaMask.*\$2,000\.001 token$/);
    expect(rows[1]).toMatch(/\$500\.001 token$/);
    expect(rows[2]).toMatch(/searching 42%$/);
    expect(marks()).toHaveLength(1);
  });

  it('says that what an address holds is hidden, and how many are', () => {
    const held = (a: string, currency: string, amount: string) => Object.assign(
      new AssetDTO(`metamask ${currency} Base ${a}`, currency, amount, currency + ' Base', 8, AssetType.crypto), { address: a });
    const allAssets = [held(A, 'ETH', '2'), held(A, 'NOPRICE', '5'), held(B, 'ETH', '0.000001')];
    const { container, unmount } = show([{ address: A }, { address: B }, { address: C }], { allAssets });
    const worth = () => [...container.querySelectorAll('.addr-row__worth small')].map((e) => e.textContent);
    expect(worth()).toEqual(['1 token', 'all hidden', 'no tokens found']);
    expect(screen.getByText(/· 2 hidden now$/)).toBeTruthy();
    unmount();
    const all = propsFor([{ address: A }, { address: B }], { allAssets });
    all.userData.settings.metaMask = { ...all.userData.settings.metaMask, hideSmallAssets: false };
    const shown = open(all).container;
    expect([...shown.querySelectorAll('.addr-row__worth small')].map((e) => e.textContent)).toEqual(['2 tokens', '1 token']);
    expect(screen.queryByText(/hidden now/)).toBeNull();
  });

  it('says a large total without its cents, which would leave no room for the address on a phone', () => {
    const held = Object.assign(new AssetDTO(`metamask ETH Base ${A}`, 'ETH', '123.4567', 'ETH Base', 8, AssetType.crypto), { address: A });
    const { container } = show([{ address: A }], { allAssets: [held] });
    expect(container.querySelector('.addr-row__worth b')?.textContent).toBe('$123,457');
    // (by its length as shown, not by its worth: $9,999.99 is a long sum in some currencies)
    cleanup();
    const prices = new PriceService({ ETHUSDT: '1000' }, [], {}, {}, { USD: 1, LKR: 0.0033 });
    const smaller = Object.assign(new AssetDTO(`metamask ETH Base ${A}`, 'ETH', '9.9', 'ETH Base', 8, AssetType.crypto), { address: A });
    const lkr = show([{ address: A }], { allAssets: [smaller], priceService: prices, totalCurrency: { code: 'LKR', kind: 'fiat' } });
    expect(lkr.container.querySelector('.addr-row__worth b')?.textContent).toBe('LKR 3,000,000');
  });

  it('says that nothing is known of an address yet, not that it has no tokens, before it was read', () => {
    const { container } = show([{ address: A }, { address: B }], { refresh: { store: idleStore, scanOfAddress: () => null, addressRead: (a: string) => a === B } });
    expect([...container.querySelectorAll('.addr-row__worth small')].map((e) => e.textContent)).toEqual(['not checked yet', 'no tokens found']);
  });

  it('hides the sums with the rest of the amounts', () => {
    const asset = Object.assign(new AssetDTO('x', 'ETH', '2', 'ETH Base', 8, AssetType.crypto), { address: A });
    show([{ address: A }], { allAssets: [asset], hideAmounts: true });
    expect(screen.queryByText(/2,000/)).toBeNull();
  });

  it('empty, says what it is for', () => {
    show([]);
    expect(screen.getByText(/Follow a wallet by its address/)).toBeTruthy();
    expect(screen.queryByText('Hide small balances')).toBeNull();
  });

  it('has a search of all the tokens to ask for, or how far one is; small balances are hidden or shown', () => {
    const { props, unmount } = show([{ address: A }]);
    fireEvent.click(screen.getByRole('button', { name: 'Search all now' }));
    expect(props.searchAllMetaMaskTokens).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Hide small balances' }));
    expect((props.changeUserData as ReturnType<typeof vi.fn>).mock.calls[0][0](props.userData).settings.metaMask.hideSmallAssets).toBe(false);
    expect(props.userData.settings.metaMask.hideSmallAssets).toBeUndefined(); // (the wallet as it is stays as it was)
    unmount();
    show([{ address: A }], { refresh: { store: idleStore, metaMaskScan: { done: 250, total: 1000 } } });
    expect(screen.queryByRole('button', { name: 'Search all now' })).toBeNull();
    expect(screen.getByText('25%')).toBeTruthy();
  });

  /** where Explorer leads, by pressing it. (Never a link: Google Analytics records where a link to another site leads,
   *  and there the address would be.) */
  const pressExplorer = (): string | undefined => {
    expect(screen.queryByRole('link', { name: 'Explorer' })).toBeNull();
    const button = screen.queryByRole('button', { name: 'Explorer' });
    if (!button) return undefined;
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    fireEvent.click(button);
    const [url, target, features] = open.mock.calls[0];
    open.mockRestore();
    expect([target, features]).toEqual(['_blank', 'noopener,noreferrer']);
    return String(url);
  };

  it('opens each address on its network\'s explorer; a Tron or TON one alone has no token search to start', () => {
    show([{ address: A }, { address: TRON, network: 'tron' }, { address: TON, network: 'ton' }]);
    const explorer = (a: string) => {
      fireEvent.click(more(short(a)));
      return pressExplorer();
    };
    expect(explorer(A)).toBe(`https://blockscan.com/address/${A}`);
    expect(explorer(TRON)).toBe(`https://tronscan.org/#/address/${TRON}`);
    expect(explorer(TON)).toBe(`https://tonviewer.com/${TON}`);
    cleanup();
    show([{ address: TRON, network: 'tron' }]);
    expect(screen.queryByRole('button', { name: 'Search all now' })).toBeNull();
  });

  it('a Bitcoin or Litecoin address on its own explorer; a wallet\'s key on none; one of a key\'s says it is counted there', () => {
    const BTC = 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh';
    const LTC = 'LVg2kJoFNg45Nbpy53h7Fe1wKyeXVRhMH9';
    const ZPUB = 'zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs';
    const ledger = { network: 'bitcoin', address: ZPUB, name: 'Ledger', addedAt: 0 };
    const { container } = show([{ address: BTC, network: 'bitcoin' }, { address: LTC, network: 'litecoin' }, ledger], {
      refresh: { store: idleStore, keyOfAddress: (a: string) => (a === BTC ? ledger : undefined) },
    });
    const explorer = (called: string) => {
      fireEvent.click(more(called));
      return pressExplorer();
    };
    expect(explorer(short(BTC))).toBe(`https://mempool.space/address/${BTC}`);
    expect(explorer(short(LTC))).toBe(`https://litecoinspace.org/address/${LTC}`);
    expect(explorer('Ledger')).toBeUndefined();
    expect(container.querySelector('.addr-row')?.textContent).toMatch(/counted in Ledger/);
  });

  it('a network that isn\'t answering: so far, and which one it is on hover and under More', () => {
    const note = 'Not all tokens on Fantom are checked yet: the network isn’t answering. The app keeps asking.';
    show([{ address: A }], { refresh: { store: idleStore, addressRead: () => true, addressNote: () => note } });
    expect(screen.getByText('none found so far').title).toBe(note);
    expect(screen.queryByText(note)).toBeNull();
    fireEvent.click(more(short(A)));
    expect(screen.getByText(note)).toBeTruthy();
  });

  it('says that what is shown of an address is so far, while its tokens aren\'t all checked', () => {
    const trx = new AssetDTO('chain TRX Tron ' + TRON, 'TRX', '10', 'TRX Tron', 6, AssetType.crypto);
    trx.address = TRON;
    const over = (read: boolean) => ({ allAssets: [trx], priceService: new PriceService({ TRXUSDT: '0.3' }, [], {}, {}, { USD: 1 }),
      refresh: { store: idleStore, addressRead: () => read } });
    show([{ address: TRON, network: 'tron' }], over(false));
    expect(screen.getByText('1 token so far')).toBeTruthy();
    cleanup();
    show([{ address: TRON, network: 'tron' }], over(true));
    expect(screen.getByText('1 token')).toBeTruthy();
  });

  it('is reached from the wallets, which say how many addresses there are', () => {
    show([{ address: A }, { address: B }], { refresh: { store: idleStore, metaMaskScan: { done: 42, total: 100 } } }, true);
    expect(document.querySelector('.cfg-title')).toBeNull();
    fireEvent.click(screen.getByText('2 addresses · searching tokens 42%'));
    expect(document.querySelector('.cfg-title')?.textContent).toBe('Addresses');
  });
});

describe('adding one', () => {
  const form = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    return { address: screen.getByLabelText('Address') as HTMLInputElement, name: screen.getByLabelText(/^Name/) as HTMLInputElement };
  };
  const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
  const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Add wallet' }));

  it('a wallet\'s key says what is read of it; an address of a key on the list is counted there already', () => {
    const ZPUB = 'zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs';
    const ONE = 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu';
    const ledger = { network: 'bitcoin', address: ZPUB, name: 'Ledger', addedAt: 0 };
    const { props } = show([ledger], { refresh: { store: idleStore, keyOfAddress: (a: string) => (a === ONE ? ledger : undefined) } });
    const f = form();
    type(f.address, `wpkh([73c5da0a/84'/0'/0']${ZPUB}/<0;1>/*)`);
    expect(screen.getByText(/^Already on your list as “Ledger”/)).toBeTruthy();
    type(f.address, 'xpub6BosfCnifzxcFwrSzQiqu2DBVTshkCXacvNsWGYJVVhhawA7d4R5WSWGFNbi8Aw6ZRc1brxMyWMzG3DSSSSoekkudhUd9yLb6qx39T9nMdj');
    expect(screen.getByText(/^Wallet key: the addresses it makes are read, and their BTC and LTC added up/)).toBeTruthy();
    type(f.address, ONE);
    expect(screen.getByText('Already counted in “Ledger”: it is one of its addresses.')).toBeTruthy();
    submit();
    expect(props.saveAddress).not.toHaveBeenCalled();
    type(f.address, 'LVg2kJoFNg45Nbpy53h7Fe1wKyeXVRhMH9');
    expect(screen.getByText(/^Litecoin address: its LTC is read/)).toBeTruthy();
  });

  it('a wider form of a key on the list widens it, its name kept', () => {
    const XPUB = 'xpub6BosfCnifzxcFwrSzQiqu2DBVTshkCXacvNsWGYJVVhhawA7d4R5WSWGFNbi8Aw6ZRc1brxMyWMzG3DSSSSoekkudhUd9yLb6qx39T9nMdj';
    const { props } = show([{ network: 'bitcoin', address: `wpkh(${XPUB})`, name: 'Electrum' }]);
    const f = form();
    type(f.address, XPUB);
    expect(screen.getByText(/^The same key as “Electrum” on your list: it is written as this one now/)).toBeTruthy();
    submit();
    expect(props.saveAddress).toHaveBeenCalledWith(XPUB, 'Electrum');
  });

  it('is saved in lower case, with its name or without one', () => {
    const { props } = show([]);
    let f = form();
    type(f.address, NEW);
    expect(screen.getByText(/^EVM address/)).toBeTruthy();
    type(f.name, '  Cold   one ');
    submit();
    expect(props.saveAddress).toHaveBeenLastCalledWith(NEW.toLowerCase(), 'Cold one');
    f = form(); // (back on the list)
    type(f.address, NEW);
    submit();
    expect(props.saveAddress).toHaveBeenLastCalledWith(NEW.toLowerCase(), null);
  });

  it('says what is wrong, once it is sent or left; one of another network at once', () => {
    const { props } = show([{ address: NEW.toLowerCase(), name: 'Main' }]);
    const f = form();
    type(f.address, '0xC02a');
    expect(screen.queryByText(/Not a whole address/)).toBeNull();
    submit();
    expect(screen.getByText(/Not a whole address/)).toBeTruthy();
    type(f.address, 'DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L');
    expect(screen.getByText(/A Dogecoin address/)).toBeTruthy();
    type(f.address, NEW);
    expect(screen.getByText('Already on your list as “Main”.')).toBeTruthy();
    submit();
    type(f.address, B);
    type(f.name, 'main');
    submit();
    expect(screen.getByText('0xc02a…6cc2 is called that already.')).toBeTruthy();
    type(f.name, 'x'.repeat(41));
    submit();
    expect(props.saveAddress).not.toHaveBeenCalled();
  });

  it('Back leaves it for the list, nothing added', () => {
    const { props } = show([]);
    const f = form();
    expect(document.querySelector('.cfg-title')?.textContent).toBe('Add a wallet');
    type(f.address, NEW);
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(document.querySelector('.cfg-title')?.textContent).toBe('Addresses');
    expect(props.saveAddress).not.toHaveBeenCalled();
  });

  it('in the demo, asks for a wallet of one\'s own', () => {
    show([{ address: A }], { demoPage: true });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.queryByLabelText('Address')).toBeNull();
    expect(screen.getByText(/an address of your own/)).toBeTruthy();
  });
});

describe('a name', () => {
  it('can be given to any, MetaMask\'s too, changed, or taken away', () => {
    const { props } = show([{ address: A }, { address: B, name: 'Old' }], gives(A));
    fireEvent.click(more(short(A)));
    expect(removeButton(A)).toBeNull(); // (MetaMask would give it again)
    expect(screen.getByText('MetaMask gives it here. To remove it, disconnect it in MetaMask first.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Name it' }));
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'Main' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(props.saveAddress).toHaveBeenLastCalledWith(A, 'Main');
    expect(document.activeElement).toBe(more(short(A)));
    fireEvent.click(more('Old'));
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    expect((screen.getByLabelText(/^Name/) as HTMLInputElement).value).toBe('Old');
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: ' ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(props.saveAddress).toHaveBeenLastCalledWith(B, null);
  });
});

describe('taking one off', () => {
  it('is asked first, showing its name and the whole address: Cancel, Escape or a tap beside it keep it', () => {
    const { unmount } = show([{ address: A, name: 'Savings' }]);
    fireEvent.click(more('Savings'));
    askFor(A);
    expect(within(question()).getByText('Savings')).toBeTruthy();
    unmount();
    const { props, onClose } = show([{ address: A }, { address: B }]);
    askFor(B);
    expect(question().textContent).toContain(B);
    fireEvent.click(within(question()).getByRole('button', { name: 'Cancel' }));
    expect(question()).toBeNull();
    askFor(B);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(question()).toBeNull();
    askFor(B);
    // a drag out of the box (selecting the address) ends on the scrim: not a tap beside it
    const scrim = question().parentElement as HTMLElement;
    fireEvent.pointerDown(question().querySelector('code') as HTMLElement);
    fireEvent.click(scrim);
    expect(question()).toBeTruthy();
    fireEvent.pointerDown(scrim);
    fireEvent.click(scrim);
    expect(question()).toBeNull();
    expect(props.removeMetaMaskAddress).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled(); // the Settings window stays
    expect(document.querySelector('.cfg-title')?.textContent).toBe('Addresses');
    askFor(B);
    fireEvent.click(within(question()).getByRole('button', { name: 'Remove' }));
    expect(props.removeMetaMaskAddress).toHaveBeenCalledWith(B);
    expect(question()).toBeNull();
  });

  it('is there for one MetaMask gives while MetaMask is off: it is the wallet\'s own then', () => {
    show([{ address: A }], { browserWallets: [metaMaskView({ given: [A] })] });
    expect(marks()).toHaveLength(0);
    fireEvent.click(more(short(A)));
    expect(removeButton(A)).toBeTruthy();
  });

  it('is not there for one that several wallets in the browser give: each is named, first the one it is counted under', () => {
    const { props } = show([{ address: A }], { browserWallets: [metaMaskView({ on: true, given: [A] }), walletView(RABBY, { on: true, given: [A] })] });
    // (Rabby was connected first)
    Object.assign(props.userData.settings, { metaMask: { enabled: true, accounts: {}, since: 9 }, browserWallets: { [RABBY.key]: { name: 'Rabby', since: 5 } } });
    fireEvent.click(more(short(A)));
    expect([...document.querySelectorAll('.wallet-card__src')].map((m) => m.textContent)).toEqual(['Rabby', 'MetaMask']);
    expect(removeButton(A)).toBeNull();
    expect(screen.getByText('Rabby and MetaMask give it here. To remove it, disconnect it in them first.')).toBeTruthy();
  });

  it('the question goes when MetaMask starts giving the address meanwhile, and isn\'t back after', () => {
    const { props, rerender } = show([{ address: A }, { address: B }]);
    askFor(B);
    rerender(<SettingsDialog props={propsFor([{ address: A }, { address: B }], gives(B))} onClose={vi.fn()} />);
    expect(question()).toBeNull();
    expect(marks()).toHaveLength(1);
    expect(document.activeElement).toBe(more(short(B))); // the keyboard stays in the Settings window
    rerender(<SettingsDialog props={propsFor([{ address: A }, { address: B }])} onClose={vi.fn()} />);
    expect(question()).toBeNull();
    expect(props.removeMetaMaskAddress).not.toHaveBeenCalled();
  });

  it('kept, the keyboard goes back to its own button, though the click didn\'t focus it (Safari)', async () => {
    await startOver();
    show([{ address: A }, { address: B }]);
    const ask = () => {
      (document.activeElement as HTMLElement | null)?.blur();
      askFor(B); // (a click focuses nothing here, as in Safari)
      expect(document.activeElement).toBe(within(question()).getByRole('button', { name: 'Cancel' }));
    };
    ask();
    fireEvent.click(within(question()).getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement).toBe(removeButton(B));
    ask();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.activeElement).toBe(removeButton(B));
    // Back too: a moment later, from the page's history
    await settled();
    ask();
    await settled();
    await back();
    expect(question()).toBeNull();
    expect(document.activeElement).toBe(removeButton(B));
  });

  it('removed, the keyboard goes on from the next address, the one before at the end, or Add', () => {
    const removeNow = (a: string) => { askFor(a); fireEvent.click(within(question()).getByRole('button', { name: 'Remove' })); };
    const { unmount } = show([{ address: A }, { address: B }, { address: C }]);
    removeNow(A);
    expect(document.activeElement).toBe(more(short(B)));
    removeNow(C);
    expect(document.activeElement).toBe(more(short(B)));
    unmount();
    show([{ address: A }]);
    removeNow(A);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add' }));
  });
});
