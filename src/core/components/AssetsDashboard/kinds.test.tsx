// What a wallet is made of, as its cards show it: the total's split, a card for each kind held.
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import AssetsDashboard from './index';
import type Props from '../Props';
import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import UserData from '../../domain/UserData';
import PriceService from '../../services/PriceService';

const store = (() => { const status = {}; return { current: () => status, subscribe: () => () => undefined }; })();
const prices = PriceService.of({ binance: { BTCUSDT: '50000' }, monobank: [], okx: {}, coinGecko: {}, fiatRates: { USD: 1, EUR: 1.25 },
  stocks: { AAPL: { usd: 200, busy: true, at: Date.now() }, VOO: { usd: 600, busy: false, at: Date.now() } } });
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

  it('are by the sum each says, a debt counted: the smaller second, one with no price last', () => {
    const more = new AssetDTO('g', 'BTC', '0.2', 'Bitcoin', 8, AssetType.crypto); // $10 000
    const card = Object.assign(new AssetDTO('h', 'EUR', '8000', 'Card', 2, AssetType.fiat), { amount: '-8000' }); // -$10 000
    dashboard([more, eur, card]);
    expect(cards()).toEqual([['Crypto', '$10,000.00'], ['Fiat', '$5,000.00']]);
    cleanup();
    dashboard([nameless, new AssetDTO('i', 'EUR', '1', 'Cash', 2, AssetType.fiat)]);
    expect(cards().map(([label]) => label)).toEqual(['Fiat', 'Crypto · no price']);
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

describe('with stocks', () => {
  const apple = new AssetDTO('d', 'AAPL', '25', 'Apple', 8, AssetType.stock); // $5 000
  const voo = new AssetDTO('e', 'VOO', '1', 'Vanguard', 8, AssetType.stock);
  const LIGHT = 'rgb(185, 230, 208)';

  it('they are three, each part of the total after its dot', () => {
    dashboard([btc, eur, apple]);
    expect(split()).toEqual(['● Fiat 60%', '● Crypto 20%', '● Stocks 20%']);
    expect(bar().map(([, color]) => color)).toEqual([DARK, MIDDLE, LIGHT]);
    expect(cards()).toEqual([['Fiat', '$15,000.00'], ['Crypto', '$5,000.00'], ['Stocks', '$5,000.00']]);
    expect(document.querySelector('.cards--3')).not.toBeNull();
  });

  it('come by their sums, the biggest first, and so do the parts of the total', () => {
    const many = new AssetDTO('f', 'AAPL', '100', 'Apple', 8, AssetType.stock); // $20 000
    dashboard([btc, eur, many]);
    expect(cards()).toEqual([['Stocks', '$20,000.00'], ['Fiat', '$15,000.00'], ['Crypto', '$5,000.00']]);
    expect(split()).toEqual(['● Stocks 50%', '● Fiat 38%', '● Crypto 13%']);
    expect(bar().map(([, color]) => color)).toEqual([LIGHT, DARK, MIDDLE]);
  });

  it('they are of the kinds held only: none for coins there are none of', () => {
    dashboard([eur, apple]);
    expect(split()).toEqual(['● Fiat 75%', 'Stocks 25% ●']);
    expect(cards()).toEqual([['Fiat', '$15,000.00'], ['Stocks', '$5,000.00']]);
    expect(document.querySelector('.cards--3')).toBeNull();
  });

  it('there are none for stocks alone, and the total can\'t be shown in one', () => {
    dashboard([apple]);
    expect(cards()).toEqual([]);
    expect(text(document.querySelector('.kpi--total .kpi__leg .kpi__item'))).toBe('AAPL 100%');
    fireEvent.click(screen.getByTitle('Show amounts in another currency'));
    const offered = all('[role="dialog"] .asset-li__code').map(text);
    expect(offered).not.toContain('AAPL');
    // (nor is a coin offered as the wallet's own for a stock of its code)
    expect(offered.slice(0, 3)).toEqual(['USD', 'EUR', 'UAH']);
  });

  it('a row says a worth that is only about right, one of a price to count on as it is', () => {
    dashboard([apple, voo]);
    const worth = (name: string) => all('.list .row').filter((r) => text(r.querySelector('.row__name')) === name).map((r) => r.querySelector('.row__amt') as HTMLElement)[0];
    expect([text(worth('Apple')), text(worth('Vanguard'))]).toEqual(['$5,000.00', '≈ $600.00']);
    expect([worth('Apple').title, worth('Vanguard').title]).toEqual(['', 'Approximate price: on the stock exchange it may be different']);
  });
});
