import React, { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import AssetsDashboard from './index';
import type Props from '../Props';
import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import UserData from '../../domain/UserData';
import PriceService from '../../services/PriceService';
import type { CurrencyPick } from '../../domain/currencyKind';
import { USD } from '../../ui/money';

// $10 000 in all: 0.1 BTC ($5 000) and 4 000 EUR ($5 000 at $1.25)
const assets = [
  new AssetDTO('a', 'BTC', '0.1', 'Bitcoin', 8, AssetType.crypto),
  new AssetDTO('b', 'EUR', '4000', 'Savings', 2, AssetType.fiat),
];
const store = (() => { const status = {}; return { current: () => status, subscribe: () => () => undefined }; })();
const withRates = new PriceService({ BTCUSDT: '50000' }, [], {}, {}, { USD: 1, EUR: 1.25, UAH: 0.025, GBP: 1.3 });

function Dashboard({ prices = withRates, start = USD, onPick }: {
  prices?: PriceService; start?: CurrencyPick; onPick?: (c: CurrencyPick) => void;
}) {
  const [currency, setCurrency] = useState<CurrencyPick>(start);
  return <AssetsDashboard props={{
    loaded: true, allAssets: assets, anyAssetExist: true, userData: new UserData(), userDataHolder: {},
    firstPageChartView: 'pie', hideAmounts: false, enabledCcxtIntegrations: new Set(),
    priceService: prices, pricePending: () => false,
    refresh: { store, assetScope: () => null, metaMaskScan: null },
    totalCurrency: currency, setTotalCurrency: (c: CurrencyPick) => { setCurrency(c); onPick?.(c); },
  } as unknown as Props} />;
}
beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() { /* never resized here */ } unobserve() { /* */ } disconnect() { /* */ } });
});
afterAll(() => { vi.unstubAllGlobals(); });

const focused = () => document.activeElement as HTMLElement;
const totalButton = () => screen.getByTitle('Show amounts in another currency');
const dialog = () => screen.getByRole('dialog', { name: 'Show amounts in' });
/** a button's code, or its text when it has none (Close) */
const codeOf = (b: HTMLElement) => (b.querySelector('.asset-li__code') ?? b).textContent;
const codes = () => within(dialog()).getAllByRole('button').map(codeOf);
const option = (code: string) => within(dialog()).getAllByRole('button').find((b) => codeOf(b) === code)!;

describe('the currency of the total', () => {
  it('is USD at first, and the total opens the choice', () => {
    render(<Dashboard />);
    expect(totalButton().textContent).toBe('$10,000.00');
    fireEvent.click(totalButton());
    expect(option('USD').getAttribute('aria-pressed')).toBe('true');
  });

  it('offers USD, EUR, UAH and the wallet\'s own first, then the rest', () => {
    render(<Dashboard />);
    fireEvent.click(totalButton());
    const all = codes();
    // (BTC is the wallet's; EUR is first anyway)
    expect(all.slice(0, 4)).toEqual(['USD', 'EUR', 'UAH', 'BTC']);
    expect(all).toContain('ETH');
    expect(all).toContain('GBP');
    expect(all.filter((c) => c === 'EUR')).toHaveLength(1);
    expect(all).toHaveLength(44 + 3 + 1); // the fiat, USD, BTC and ETH, and Close
  });

  it('changes every sum on screen once picked, and is passed on to be remembered', () => {
    const onPick = vi.fn();
    render(<Dashboard onPick={onPick} />);
    fireEvent.click(totalButton());
    fireEvent.click(option('EUR'));
    expect(onPick).toHaveBeenCalledWith({ code: 'EUR', kind: 'fiat' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(totalButton().textContent).toBe('€8,000.00');
    // a row's value and the group's sum too, not only the total
    expect(screen.getAllByText('€4,000.00').length).toBeGreaterThan(0);
    // (the "$" of Cash / Manual is its mark, not a sum)
    expect(screen.queryAllByText(/\$\d/)).toEqual([]);
  });

  it('can be a coin', () => {
    render(<Dashboard start={{ code: 'BTC', kind: 'crypto' }} />);
    expect(totalButton().textContent).toBe('₿0.2000000');
  });

  it('can\'t be picked while there is no rate for it, and shows USD until there is', () => {
    const noFiat = new PriceService({ BTCUSDT: '50000' }, [], {}, {}, { USD: 1, EUR: 1.25 });
    render(<Dashboard prices={noFiat} start={{ code: 'GBP', kind: 'fiat' }} />);
    expect(totalButton().textContent).toBe('$10,000.00');
    fireEvent.click(totalButton());
    expect((option('UAH') as HTMLButtonElement).disabled).toBe(true);
    expect((option('EUR') as HTMLButtonElement).disabled).toBe(false);
    // the one marked is USD, as the sums are shown in it; the one picked waits for its rate
    expect(option('USD').getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement).toBe(option('USD'));
    expect(option('GBP').getAttribute('aria-pressed')).toBe('false');
    expect((option('GBP') as HTMLButtonElement).disabled).toBe(true);
    expect(option('GBP').textContent).toContain('no rate yet');
  });

  it('is found by its code or name, and the choice closes without a change', () => {
    const onPick = vi.fn();
    render(<Dashboard onPick={onPick} />);
    fireEvent.click(totalButton());
    fireEvent.change(within(dialog()).getByLabelText('Search currencies'), { target: { value: 'pound' } });
    expect(codes()).toEqual(['GBP', 'Close']);
    fireEvent.keyDown(focused(), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onPick).not.toHaveBeenCalled();
  });

  it('takes the keyboard when it opens: on the currency picked, Escape closes it, Tab stays in it', () => {
    render(<Dashboard start={{ code: 'EUR', kind: 'fiat' }} />);
    totalButton().focus();
    fireEvent.click(totalButton());
    // (not the search: that would bring up a phone's keyboard)
    expect(document.activeElement).toBe(option('EUR'));
    // Tab goes round the dialog's own buttons and its search, never on to the page under it
    const search = within(dialog()).getByLabelText('Search currencies');
    fireEvent.keyDown(focused(), { key: 'Tab', shiftKey: true });
    fireEvent.keyDown(focused(), { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(search);
    fireEvent.keyDown(focused(), { key: 'Tab', shiftKey: true });
    expect(dialog().contains(document.activeElement)).toBe(true);
    // right after it opened, too: Escape is heard wherever the focus is, and it goes back to the total
    fireEvent.keyDown(focused(), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(totalButton());
  });

  it('takes what is typed right after it opened into the search, but a space still picks', () => {
    const onPick = vi.fn();
    render(<Dashboard onPick={onPick} />);
    fireEvent.click(totalButton());
    const search = within(dialog()).getByLabelText('Search currencies') as HTMLInputElement;
    fireEvent.keyDown(focused(), { key: 'p' });
    expect(document.activeElement).toBe(search);
    expect(search.value).toBe('p');
    // the rest it gets as the browser types it there (not twice)
    fireEvent.keyDown(search, { key: 'o' });
    expect(search.value).toBe('p');
    fireEvent.change(search, { target: { value: 'pou' } });
    expect(codes()).toEqual(['GBP', 'Close']);
    // (a shortcut isn't typing)
    fireEvent.keyDown(option('GBP'), { key: 'c', metaKey: true });
    expect(search.value).toBe('pou');
    option('GBP').focus();
    fireEvent.keyDown(focused(), { key: ' ' });
    expect(document.activeElement).toBe(option('GBP'));
    expect(search.value).toBe('pou');
  });

  it('skips a currency without a rate when the keyboard goes round', () => {
    const noUah = new PriceService({ BTCUSDT: '50000' }, [], {}, {}, { USD: 1, EUR: 1.25, GBP: 1.3 });
    render(<Dashboard prices={noUah} />);
    fireEvent.click(totalButton());
    expect(document.activeElement).toBe(option('USD'));
    fireEvent.keyDown(focused(), { key: 'Tab' });
    fireEvent.keyDown(focused(), { key: 'Tab' });
    // USD, EUR, then not UAH (no rate yet) but BTC
    expect(document.activeElement).toBe(option('BTC'));
  });
});
