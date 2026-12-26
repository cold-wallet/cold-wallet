// What a wallet is made of, as its cards show it: the total's split, a card for each kind held.
import React from 'react';
import { render } from '@testing-library/react';
import AssetsDashboard from './index';
import type Props from '../Props';
import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import UserData from '../../domain/UserData';
import PriceService from '../../services/PriceService';

const store = (() => { const status = {}; return { current: () => status, subscribe: () => () => undefined }; })();
const prices = PriceService.of({ binance: { BTCUSDT: '50000' }, monobank: [], okx: {}, coinGecko: {}, fiatRates: { USD: 1, EUR: 1.25 } });
const btc = new AssetDTO('a', 'BTC', '0.1', 'Bitcoin', 8, AssetType.crypto); // $5 000
const eur = new AssetDTO('b', 'EUR', '12000', 'Savings', 2, AssetType.fiat); // $15 000
const nameless = new AssetDTO('c', 'XYZQ', '5', 'Some coin', 8, AssetType.crypto);

function dashboard(assets: AssetDTO[]) {
  render(<AssetsDashboard props={{
    loaded: true, allAssets: assets, anyAssetExist: true, userData: new UserData(), userDataHolder: {},
    firstPageChartView: 'tree', hideAmounts: false, priceService: prices, pricePending: () => false,
    refresh: { store, assetScope: () => null, metaMaskScan: null }, setTotalCurrency: () => undefined,
  } as unknown as Props} />);
}
beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() { /* never resized here */ } unobserve() { /* */ } disconnect() { /* */ } });
});
afterAll(() => { vi.unstubAllGlobals(); });

const text = (e: Element | null) => (e?.textContent ?? '').replace(/\u00A0/g, ' ').trim();
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
/** the total's split: what each part says, and on which side of it its dot is */
const split = () => all('.kpi--total .kpi__leg--split .kpi__item').map((i) => (i.firstElementChild?.className === 'dot' ? '● ' : '') + text(i) + (i.lastElementChild?.className === 'dot' ? ' ●' : ''));
const bar = () => all('.kpi--total .kpi__bar span').map((s) => [s.title, s.style.background]);
const cards = () => all('.statcard').map((c) => [text(c.querySelector('.kpi__lbl')), text(c.querySelector('.kpi__val'))]);
const DARK = 'rgb(14, 74, 56)', MIDDLE = 'rgb(63, 185, 133)';

describe('the cards of a wallet of money and coins', () => {
  it('are two, the total split between them: one dot at each end', () => {
    dashboard([btc, eur]);
    expect(split()).toEqual(['● Fiat 75%', 'Crypto 25% ●']);
    expect(bar()).toEqual([['Fiat 75.00%', DARK], ['Crypto 25.00%', MIDDLE]]);
    expect(cards()).toEqual([['Fiat', '$15,000.00'], ['Crypto', '$5,000.00']]);
  });

  it('are none where it holds one kind: the total says what that is made of', () => {
    dashboard([btc]);
    expect(split()).toEqual([]);
    expect(cards()).toEqual([]);
    expect(text(document.querySelector('.kpi--total .kpi__leg .kpi__item'))).toBe('BTC 100%');
  });

  it('are two where one kind has no price yet: it has no share, not 0%', () => {
    dashboard([eur, nameless]);
    expect(split()).toEqual(['● Fiat 100%', 'Crypto — ●']);
    expect(cards()).toEqual([['Fiat', '$15,000.00'], ['Crypto · no price', '—']]);
  });
});
