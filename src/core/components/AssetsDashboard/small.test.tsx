// The small balances hidden from the dashboard: a search finds them too and says so, shown for that search.
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import AssetsDashboard from './index';
import type Props from '../Props';
import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import UserData, { UserSettings } from '../../domain/UserData';
import PriceService from '../../services/PriceService';
import { USD } from '../../ui/money';
import { emptyHistory } from '../../history/balanceHistory';

const A = '0x00000000000000000000000000000000000000aa';
const held = (currency: string, chain: string, amount: string) => Object.assign(
  new AssetDTO(`metamask ${currency} ${chain} ${A}`, currency, amount, `${currency} ${chain} ${A}`, 8, AssetType.crypto), { address: A, addressName: 'Main' });
const store = (() => { const status = {}; return { current: () => status, subscribe: () => () => undefined }; })();

function show(assets: AssetDTO[], hideSmallAssets?: boolean) {
  const settings = Object.assign(new UserSettings(), { metaMask: { enabled: false, accounts: {}, hideSmallAssets }, addresses: [{ network: 'evm', address: A, name: 'Main', addedAt: 0 }] });
  const setUserData = vi.fn();
  const view = render(<AssetsDashboard props={{
    loaded: true, allAssets: assets, anyAssetExist: true, userData: new UserData('u', settings, []), userDataHolder: {}, setUserData,
    firstPageChartView: 'pie', hideAmounts: false, enabledCcxtIntegrations: new Set(), totalHistory: emptyHistory(),
    priceService: new PriceService({ ETHUSDT: '1000', PEPEUSDT: '0.00001' }, [], {}, {}, { USD: 1 }), pricePending: () => false,
    refresh: { store, assetScope: () => null, metaMaskScan: null },
    totalCurrency: USD, setTotalCurrency: vi.fn(),
  } as unknown as Props} />);
  return { ...view, setUserData };
}
beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() { /* never resized here */ } unobserve() { /* */ } disconnect() { /* */ } });
});
afterAll(() => { vi.unstubAllGlobals(); });
const rows = () => [...document.querySelectorAll('.list .row__name')].map((e) => e.textContent);
const search = (text: string) => fireEvent.change(screen.getByPlaceholderText(/search/i), { target: { value: text } });

it('a search says how many of those it finds are hidden, and shows them until it is cleared', () => {
  const { setUserData } = show([held('ETH', 'Base', '1'), held('ETH', 'Polygon', '0.000001'), held('PEPE', 'Ethereum', '3')]);
  expect(rows()).toEqual(['Base']);
  expect(screen.queryByText(/hidden/)).toBeNull(); // (not said until something is searched for)
  search('eth');
  expect(rows()).toEqual(['Base']);
  expect(screen.getByText(/^2 small balances hidden/)).toBeTruthy(); // (PEPE by its chain)
  search('pepe');
  expect(screen.getByText(/^1 small balance hidden/)).toBeTruthy();
  expect(screen.queryByText(/No holdings match/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Show' }));
  expect(rows()).toEqual(['Ethereum']);
  search('');
  expect(rows()).toEqual(['Base']);
  search('nosuch');
  expect(screen.getByText(/No holdings match/)).toBeTruthy();
  expect(setUserData).not.toHaveBeenCalled(); // (the setting is as it was)
});

it('with small balances shown, has nothing to say', () => {
  show([held('ETH', 'Base', '1'), held('PEPE', 'Ethereum', '3')], false);
  search('pepe');
  expect(rows()).toEqual(['Ethereum']);
  expect(screen.queryByText(/hidden/)).toBeNull();
});

it('the legend names a holding by its address\'s name once', () => {
  show([held('ETH', 'Base', '1')]);
  expect([...document.querySelectorAll('.legend__sub')].map((e) => e.textContent)).toEqual(['ETH Base · Main']);
});
