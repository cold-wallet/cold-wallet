import React from 'react';
import { render, fireEvent, screen } from '@testing-library/react';
import EditDialog from './EditDialog';
import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import UserData, { UserSettings } from '../../domain/UserData';
import type Props from '../Props';
import PriceService from '../../services/PriceService';

// Minimal Props for the dialog; only the fields it reads or calls.
function makeProps(over: Partial<Props>): Props {
  return {
    binanceCurrencies: null,
    currencyOptions: () => [],
    userData: new UserData('u1', new UserSettings(), []),
    changeUserData: vi.fn(),
    prefetchPrice: vi.fn(),
    ...over,
  } as unknown as Props;
}

/** the dialog, adding (no `editing`) or editing a holding; its callbacks are mocks */
function renderDialog(props: Props, editing: AssetDTO | null = null) {
  const onClose = vi.fn();
  const onSettings = vi.fn();
  const view = render(<EditDialog props={props} editing={editing} onClose={onClose} onSettings={onSettings} />);
  return { ...view, onClose, onSettings };
}

/** the input of the details' field labelled `label` (Amount, Name) */
const input = (label: string) => screen.getByText(label, { selector: 'label' }).closest('.field')?.querySelector('input') as HTMLInputElement;
/** typed into the details' field labelled `label` */
const type = (label: string, value: string) => fireEvent.change(input(label), { target: { value } });
/** one of the popular currencies picked */
const pickPopular = (code: string) => fireEvent.click(screen.getByText(code, { selector: '.asset-card__code' }));
/** a currency found by the search and picked: the result named `name` */
function pickFound(query: string, name: string) {
  fireEvent.change(screen.getByPlaceholderText(/Search/), { target: { value: query } });
  fireEvent.click(screen.getByText(name));
}

/** the wallet after the change it was asked for (a new holding: of a wallet with none) */
const savedBy = (change: ReturnType<typeof vi.fn>, now = new UserData('u1', new UserSettings(), [])): UserData => change.mock.calls[0][0](now);

describe('EditDialog', () => {
  it('renaming a holding keeps an amount that has more decimals than the currency precision', () => {
    // e.g. entered before the input mask existed: 12 decimals, Binance precision for BTC is 8
    const btc = new AssetDTO('a1', 'BTC', '0.123456789012', 'Cold storage', 8, AssetType.crypto);
    const changeUserData = vi.fn();
    renderDialog(makeProps({
      binanceCurrencies: { BTC: { precision: 8 } } as unknown as Props['binanceCurrencies'],
      userData: new UserData('u1', new UserSettings(), [btc]),
      changeUserData,
    }), btc);
    expect((screen.getAllByRole('textbox')[0] as HTMLInputElement).value).toBe('0.123456789012');
    type('Name', 'Renamed only');
    fireEvent.click(screen.getByText('Save'));
    const saved = savedBy(changeUserData, new UserData('u1', new UserSettings(), [btc])).assets[0];
    expect(saved.amount).toBe('0.123456789012');
    expect(saved.name).toBe('Renamed only');
  });

  it('saving a new amount for a legacy holding stores the currency precision, not the old one', () => {
    const btc = new AssetDTO('a1', 'BTC', '0.123456789012', 'Cold storage', 12, AssetType.crypto);
    const changeUserData = vi.fn();
    renderDialog(makeProps({
      binanceCurrencies: { BTC: { precision: 8 } } as unknown as Props['binanceCurrencies'],
      userData: new UserData('u1', new UserSettings(), [btc]),
      changeUserData,
    }), btc);
    expect(input('Name').value).toBe('Cold storage');
    type('Amount', '5');
    fireEvent.click(screen.getByText('Save'));
    const saved = savedBy(changeUserData, new UserData('u1', new UserSettings(), [btc])).assets[0];
    expect(saved.amount).toBe('5');
    expect(saved.decimalScale).toBe(8);
  });

  it('a new holding is still rounded to the currency precision', () => {
    // (the field takes no more decimals than the precision it knows: more can be there only when the coin's
    // precision comes after the amount was typed)
    const changeUserData = vi.fn();
    const props = makeProps({ changeUserData });
    const { rerender, onClose, onSettings } = renderDialog(props);
    pickPopular('BTC');
    type('Amount', '10.555');
    type('Name', 'Cash');
    rerender(<EditDialog props={{ ...props, binanceCurrencies: { BTC: { precision: 2 } } } as unknown as Props}
                         editing={null} onClose={onClose} onSettings={onSettings} />);
    fireEvent.click(screen.getByText('Add asset'));
    const saved = savedBy(changeUserData).assets[0];
    expect([saved.amount, saved.decimalScale]).toEqual(['10.56', 2]);
  });

  it('a coin whose ticker is a fiat code is saved as a coin, with a coin\'s decimals', () => {
    const changeUserData = vi.fn();
    renderDialog(makeProps({ changeUserData, currencyOptions: () => [
      { code: 'ALL', kind: 'fiat', name: 'Albanian Lek' }, { code: 'ALL', kind: 'crypto', name: 'All Coin' },
    ] }));
    pickFound('all', 'All Coin');
    type('Amount', '1.12345678');
    type('Name', 'Token');
    expect(screen.getByText('· crypto')).toBeTruthy();
    fireEvent.click(screen.getByText('Add asset'));
    const saved = savedBy(changeUserData).assets[0];
    expect([saved.type, saved.amount, saved.decimalScale]).toEqual([AssetType.crypto, '1.12345678', 8]);
  });

  it('the fiat of that code is saved as fiat', () => {
    const changeUserData = vi.fn();
    renderDialog(makeProps({ changeUserData, currencyOptions: () => [
      { code: 'ALL', kind: 'fiat', name: 'Albanian Lek' }, { code: 'ALL', kind: 'crypto', name: 'All Coin' },
    ] }));
    pickFound('all', 'Albanian Lek');
    // (a fiat's decimals: the third one isn't taken)
    type('Amount', '1.55');
    type('Amount', '1.555');
    expect(input('Amount').value).toBe('1.55');
    type('Name', 'Cash');
    fireEvent.click(screen.getByText('Add asset'));
    const saved = savedBy(changeUserData).assets[0];
    expect([saved.type, saved.amount, saved.decimalScale]).toEqual([AssetType.fiat, '1.55', 2]);
  });

  it('the search offers both, and a pick carries what it is', () => {
    const props = makeProps({ refresh: {} as Props['refresh'], currencyOptions: () => [
      { code: 'ALL', kind: 'fiat', name: 'Albanian Lek' }, { code: 'ALL', kind: 'crypto', name: 'All Coin' },
    ] });
    renderDialog(props);
    fireEvent.change(screen.getByPlaceholderText(/Search/), { target: { value: 'all' } });
    expect(screen.getByText('Albanian Lek')).toBeTruthy();
    fireEvent.click(screen.getByText('All Coin'));
    // (its details: the coin, not the lek)
    expect(screen.getByRole('heading', { name: 'New asset' })).toBeTruthy();
    expect(screen.getByText('ALL', { selector: '.sel-chip__code', exact: false })).toBeTruthy();
    expect(screen.getByText('· crypto')).toBeTruthy();
    expect(props.prefetchPrice).toHaveBeenCalledWith('ALL');
  });

  it('the search finds a currency by its name too, the code matches first', () => {
    const props = makeProps({ refresh: {} as Props['refresh'], currencyOptions: () => [
      { code: 'AETH', kind: 'crypto', name: 'Ankr Staked ETH' },
      { code: 'BTC', kind: 'crypto', name: 'Bitcoin' },
      { code: 'ETH', kind: 'crypto', name: 'Ethereum' },
      { code: 'SETH', kind: 'crypto', name: 'sETH' },
      { code: 'ALL', kind: 'fiat', name: 'Albanian Lek' },
    ] });
    const { container } = renderDialog(props);
    const found = (query: string) => {
      fireEvent.change(screen.getByPlaceholderText(/Search/), { target: { value: query } });
      return [...container.querySelectorAll('.asset-li__code')].map((e) => e.textContent);
    };
    expect(found('bitcoin')).toEqual(['BTC']);
    expect(found('lek')).toEqual(['ALL']);
    expect(found('eth')).toEqual(['ETH', 'AETH', 'SETH']);
  });

  it('shows a character counter near the 40-character name limit, counting emoji as one', () => {
    renderDialog(makeProps({}));
    pickPopular('EUR');
    type('Amount', '1');
    type('Name', '🙂'.repeat(35));
    expect(screen.getByText(/35\/40/)).toBeTruthy();
  });
});

describe('EditDialog for an empty wallet', () => {
  it('offers to import a backup token, which opens Settings → Import', () => {
    const { onSettings } = renderDialog(makeProps({ anyAssetExist: false }));
    fireEvent.click(screen.getByText('Import it'));
    expect(onSettings).toHaveBeenCalledTimes(1);
    expect(onSettings).toHaveBeenCalledWith('import');
  });

  it('does not offer it once the wallet has assets', () => {
    renderDialog(makeProps({ anyAssetExist: true }));
    expect(screen.queryByText('Import it')).toBeNull();
  });
});

describe('an address to track, in Add asset', () => {
  const ADDRESS = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
  const search = (text: string) => fireEvent.change(screen.getByPlaceholderText(/Search currencies/), { target: { value: text } });
  const open = (over: Partial<Props> = {}) => {
    const props = makeProps({ saveAddress: vi.fn(), ...over });
    return { props, ...renderDialog(props) };
  };

  it('is offered under the currencies, and once one is pasted in the search', () => {
    const { props, onClose } = open();
    fireEvent.click(screen.getByText('Add a wallet'));
    expect((screen.getByLabelText('Address') as HTMLInputElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' })); // (back to the choice)
    expect(onClose).not.toHaveBeenCalled();
    search(ADDRESS);
    fireEvent.click(screen.getByText('Track 0xc02a…6cc2'));
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'Main' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add wallet' }));
    expect(props.saveAddress).toHaveBeenCalledWith(ADDRESS.toLowerCase(), 'Main');
    expect(onClose).toHaveBeenCalled();
  });

  it('already tracked, or of a network not read yet, is said so', () => {
    const settings = Object.assign(new UserSettings(), { addresses: [{ network: 'evm', address: ADDRESS.toLowerCase(), name: 'Main', addedAt: 0 }] });
    open({ userData: new UserData('u1', settings, []) });
    search(ADDRESS);
    expect((screen.getByText('Main').closest('button') as HTMLButtonElement).disabled).toBe(true);
    search('DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L');
    expect(screen.getByText(/^A Dogecoin address/)).toBeTruthy();
    // (mistyped, or with something around it)
    for (const text of [ADDRESS + '.', ADDRESS + '5', `(${ADDRESS})`]) {
      search(text);
      expect(screen.getByText(/^Not an address: paste an EVM \(0x…\), Tron \(T…\), TON/)).toBeTruthy();
    }
    search('nosuchcoin');
    expect(screen.queryByText(/address/)).toBeNull();
  });

  it('of Tron or TON is offered to track; one already tracked, however it is written, isn\'t', () => {
    const settings = Object.assign(new UserSettings(), { addresses: [{ network: 'ton', address: 'UQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_p0p', name: 'Telegram', addedAt: 0 }] });
    open({ userData: new UserData('u1', settings, []) });
    search('TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t');
    expect((screen.getByText('Track TR7NHq…Lj6t').closest('button') as HTMLButtonElement).disabled).toBe(false);
    search('EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs');
    expect((screen.getByText('Telegram').closest('button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('in the demo, asks for a wallet of one\'s own', () => {
    const { onClose } = open({ demoPage: true });
    fireEvent.click(screen.getByText('Add a wallet'));
    expect(screen.queryByLabelText('Address')).toBeNull();
    expect(screen.getByText(/an address of your own/)).toBeTruthy();
    // a tap beside it closes it alone: Add asset is still there
    fireEvent.click(screen.getByText('Not in the demo').closest('.scrim') as HTMLElement);
    expect(screen.queryByText('Not in the demo')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('a stock edited', () => {
  it('stays the paper it was, in its group', () => {
    const apple = Object.assign(new AssetDTO('s', 'AAPL', '10', 'Apple', 8, AssetType.stock), { stock: { id: 'apple', type: 'stock' as const }, group: 'Broker' });
    const changeUserData = vi.fn();
    const userData = new UserData('u1', new UserSettings(), [apple]);
    renderDialog(makeProps({ userData, changeUserData, priceService: PriceService.of({ binance: {}, monobank: [], okx: {}, coinGecko: {}, fiatRates: {} }), pricePending: () => false }), apple);
    expect(document.querySelector('.stock-worth')?.textContent).toBe('No price for it now.');
    type('How many', '12.5');
    fireEvent.click(screen.getByText('Save'));
    expect(savedBy(changeUserData, userData).assets).toEqual([Object.assign(new AssetDTO('s', 'AAPL', '12.5', 'Apple', 8, AssetType.stock), { group: 'Broker', stock: { id: 'apple', type: 'stock' } })]);
  });
});
