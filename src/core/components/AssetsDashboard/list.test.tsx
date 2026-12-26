// The sidebar's list: what "+N" after a group's sum means, a holding's actions, an address read for the first
// time, and a wallet just made opening with Add asset.
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import AssetsDashboard from './index';
import type Props from '../Props';
import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import UserData, { UserSettings } from '../../domain/UserData';
import PriceService from '../../services/PriceService';
import { USD } from '../../ui/money';

const A = 'TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf';
const store = (() => { const status = {}; return { current: () => status, subscribe: () => () => undefined }; })();
type Awaited = { done: number; total: number; reading?: { network: string; failed?: string; retryAt?: number } } | null;

function show(assets: AssetDTO[], { awaitedScanOf = () => null, addFirst, onAddShown }: {
  awaitedScanOf?: (key: string) => Awaited, addFirst?: boolean, onAddShown?: () => void,
} = {}) {
  const settings = Object.assign(new UserSettings(), { addresses: [{ network: 'tron', address: A, name: 'Tron one', addedAt: 0 }] });
  return render(<AssetsDashboard addFirst={addFirst} onAddShown={onAddShown} props={{
    loaded: true, allAssets: assets, anyAssetExist: assets.length > 0, userData: new UserData('u', settings, []), userDataHolder: {},
    firstPageChartView: 'pie', hideAmounts: false,
    priceService: new PriceService({ ETHUSDT: '1000' }, [], {}, {}, { USD: 1 }), pricePending: () => false,
    refresh: { store, assetScope: () => null, metaMaskScan: null, awaitedScanOf, addressRead: () => true },
    totalCurrency: USD, setTotalCurrency: vi.fn(),
  } as unknown as Props} />);
}
beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() { /* never resized here */ } unobserve() { /* */ } disconnect() { /* */ } });
});
afterAll(() => { vi.unstubAllGlobals(); });

const eth = () => new AssetDTO('m1', 'ETH', '1', 'Savings', 8, AssetType.crypto);
const unknown = () => new AssetDTO('m2', 'ZZZQ', '5', 'Something', 8, AssetType.crypto);

it('"+1" after a group\'s sum says on a tap what it means, and a second tap puts it away', () => {
  show([eth(), unknown()]);
  const note = () => document.querySelector('.group__note')?.textContent;
  expect(note()).toBeUndefined();
  fireEvent.click(screen.getByRole('button', { name: '+1' }));
  expect(note()).toBe('1 holding not counted in the total: no price');
  expect(screen.getByRole('button', { name: '+1' }).getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: '+1' }));
  expect(note()).toBeUndefined();
});

it('a holding tapped shows its actions, and tapped again puts them away', () => {
  show([eth()]);
  const row = () => document.querySelector('.row') as HTMLElement;
  expect(row().classList.contains('is-active')).toBe(false);
  fireEvent.click(row());
  expect(row().classList.contains('is-active')).toBe(true);
  fireEvent.click(row());
  expect(row().classList.contains('is-active')).toBe(false);
});

it('an address read for the first time that couldn\'t be says why, and in how many whole minutes it is asked again', () => {
  const retryAt = Date.now() + 150_000;
  show([eth()], { awaitedScanOf: (key) => (key === 'metamask' ? null : { done: 0, total: 0, reading: { network: 'Tron', failed: 'TronGrid did not answer', retryAt } }) });
  // (rounded down: never later than said)
  expect(document.querySelector('.scanline')?.textContent).toBe('TronGrid did not answer. Asking again in 2 min.');
});

it('a wallet just made opens with Add asset, and says once that it did', () => {
  const onAddShown = vi.fn();
  show([], { addFirst: true, onAddShown });
  expect(screen.getByPlaceholderText('Search currencies, coins, stocks')).toBeTruthy();
  expect(onAddShown).toHaveBeenCalledTimes(1);
});
