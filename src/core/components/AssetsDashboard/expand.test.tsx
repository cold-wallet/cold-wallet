import React from 'react';
import { render, screen } from '@testing-library/react';
import AssetsDashboard from './index';
import type Props from '../Props';
import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import UserData from '../../domain/UserData';

const assets = [
  new AssetDTO('a', 'BTC', '1', 'Bitcoin', 8, AssetType.crypto),
  new AssetDTO('b', 'ETH', '1', 'Ether', 8, AssetType.crypto),
];
const store = (() => { const status = {}; return { current: () => status, subscribe: () => () => undefined }; })();

/** the dashboard with the prices known so far */
const dashboard = (view: 'pie' | 'tree', prices: Record<string, number>, pending = true) => (
  <AssetsDashboard props={{
    loaded: true, allAssets: assets, anyAssetExist: true, userData: new UserData(), userDataHolder: {},
    firstPageChartView: view, hideAmounts: false, enabledCcxtIntegrations: new Set(),
    priceService: { usdOf: (code: string, _kind: string, amount = 1) => amount * (prices[code] ?? NaN) },
    pricePending: () => pending,
    refresh: { store, assetScope: () => null, metaMaskScan: null },
  } as unknown as Props} />
);
// jsdom has none; the cards that shrink a long sum observe their size
beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() { /* never resized here */ } unobserve() { /* */ } disconnect() { /* */ } });
});
afterAll(() => { vi.unstubAllGlobals(); });

const expand = () => screen.queryByTitle('Full breakdown');

describe.each(['pie', 'tree'] as const)('Expand on the dashboard (%s)', (view) => {
  it('comes with the first price: without one there is nothing to expand', () => {
    const { rerender } = render(dashboard(view, {}));
    expect(screen.getByText('Prices loading')).toBeTruthy();
    expect(expand()).toBeNull();
    rerender(dashboard(view, { BTC: 50000 }));
    expect(screen.queryByText('Prices loading')).toBeNull();
    expect(expand()).toBeTruthy();
  });

  it('is not there when no holding has a price at all', () => {
    render(dashboard(view, {}, false));
    expect(screen.getByText('No prices for these holdings')).toBeTruthy();
    expect(expand()).toBeNull();
  });
});
