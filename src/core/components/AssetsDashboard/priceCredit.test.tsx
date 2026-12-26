// Whose prices these are, said on the page itself (the terms of Binance and CoinGecko ask for it): at the end of
// the sidebar's list on a wide screen, at the end of the page on a narrow one, in an empty wallet too.
import React from 'react';
import css from '../../../design.css?raw';
import { render } from '@testing-library/react';
import AssetsDashboard from './index';
import type Props from '../Props';
import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import UserData, { UserSettings } from '../../domain/UserData';
import PriceService from '../../services/PriceService';
import { USD } from '../../ui/money';

const store = (() => { const status = {}; return { current: () => status, subscribe: () => () => undefined }; })();

function show(assets: AssetDTO[]) {
  return render(<AssetsDashboard props={{
    loaded: true, allAssets: assets, anyAssetExist: assets.length > 0, userData: new UserData('u', new UserSettings(), []), userDataHolder: {},
    firstPageChartView: 'pie', hideAmounts: false,
    priceService: new PriceService({ ETHUSDT: '1000' }, [], {}, {}, { USD: 1 }), pricePending: () => false,
    refresh: { store, assetScope: () => null, metaMaskScan: null, awaitedScanOf: () => null, addressRead: () => true },
    totalCurrency: USD, setTotalCurrency: vi.fn(),
  } as unknown as Props} />);
}
beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() { /* never resized here */ } unobserve() { /* */ } disconnect() { /* */ } });
});
afterAll(() => { vi.unstubAllGlobals(); });

const eth = () => new AssetDTO('m1', 'ETH', '1', 'Savings', 8, AssetType.crypto);
const credits = () => [...document.querySelectorAll<HTMLElement>('.pricecredit')];

it('names both price sources and the licence, each with its link, opened beside the wallet', () => {
  show([eth()]);
  expect(credits()).toHaveLength(2);
  credits().forEach((c) => {
    expect(c.textContent).toBe('Prices: Binance (CC BY-NC-SA 4.0), shown in your currency. Powered by CoinGecko.');
    const links = [...c.querySelectorAll('a')];
    expect(links.map((a) => a.textContent)).toEqual(['Binance', 'CC BY-NC-SA 4.0', 'CoinGecko']);
    expect(links.map((a) => new URL(a.href).hostname)).toEqual(['bin.bnbstatic.com', 'creativecommons.org', 'www.coingecko.com']);
    links.forEach((a) => {
      expect(a.target).toBe('_blank');
      expect(a.rel).toBe('noopener noreferrer');
    });
  });
});

// (an empty wallet too: its total is a sum, and the prices are loaded before the first asset is added)
it.each([['with assets', () => [eth()], '.toprow'], ['empty', () => [], '.startpanel']])('stands last in the list, and last on the page (a wallet %s)', (_, assets, before) => {
  show(assets());
  expect(credits()).toHaveLength(2);
  const [inList, onPage] = credits();
  expect(inList).toBe(document.querySelector('.list')?.lastElementChild);
  expect(onPage).toBe(document.querySelector('.main')?.lastElementChild);
  expect(onPage.previousElementSibling).toBe(document.querySelector(before));
});

it('one of the two is seen at a time: the list\'s on a wide screen, the page\'s on a narrow one', () => {
  const narrow = css.slice(css.indexOf('@media (max-width: 980px) {'), css.indexOf('@media (max-width: 980px) and (max-height: 520px)'));
  expect(css).toMatch(/^\.pricecredit--page \{ display: none; \}/m);
  expect(narrow).toMatch(/\.app:not\(\.m-classic\) \.pricecredit--list\s*\{ display: none; \}/);
  // (after By source, which is 7th)
  expect(narrow).toMatch(/\.app:not\(\.m-classic\) \.pricecredit--page\s*\{ display: block; order: 8;/);
  // (a phone on its side places its rows by number)
  expect(css).toMatch(/\.app:not\(\.m-classic\) \.pricecredit--page \{ grid-column: 1 \/ -1; grid-row: 9; \}/);
});
