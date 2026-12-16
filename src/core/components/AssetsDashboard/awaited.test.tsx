// An address just added shows on the dashboard at once, with how far the first search of its tokens is.
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import AssetsDashboard from './index';
import type Props from '../Props';
import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import UserData, { UserSettings } from '../../domain/UserData';
import PriceService from '../../services/PriceService';
import { USD } from '../../ui/money';

const A = '0x00000000000000000000000000000000000000aa';
const store = (() => { const status = {}; return { current: () => status, subscribe: () => () => undefined }; })();

function show(assets: AssetDTO[], awaitedScanOf: (key: string) => { done: number; total: number; waiting?: boolean } | null, { addressRead = () => true, ...over }: { addressRead?: () => boolean; anyAssetExist?: boolean; metaMaskScan?: object; tokenListRetryAt?: number | null } = {}) {
  const settings = Object.assign(new UserSettings(), { addresses: [{ network: 'evm', address: A, name: 'Main', addedAt: 0 }] });
  return render(<AssetsDashboard props={{
    loaded: true, allAssets: assets, anyAssetExist: over.anyAssetExist ?? true, userData: new UserData('u', settings, []), userDataHolder: {},
    firstPageChartView: 'pie', hideAmounts: false,
    priceService: new PriceService({ ETHUSDT: '1000' }, [], {}, {}, { USD: 1 }), pricePending: () => false,
    refresh: { store, assetScope: () => null, metaMaskScan: over.metaMaskScan ?? null, awaitedScanOf, addressRead, tokenListRetryAt: over.tokenListRetryAt },
    totalCurrency: USD, setTotalCurrency: vi.fn(),
  } as unknown as Props} />);
}
beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() { /* never resized here */ } unobserve() { /* */ } disconnect() { /* */ } });
});
afterAll(() => { vi.unstubAllGlobals(); });
const groups = () => [...document.querySelectorAll('.group__name')].map((e) => e.textContent);

it('is there by its name while its tokens are first looked for, and is found by it or by itself', () => {
  show([], (key) => (key === 'metamask' ? null : { done: 42, total: 100 }));
  expect(groups()).toEqual(['Main']);
  expect(document.querySelector('.group')?.textContent).toContain('42%');
  fireEvent.change(screen.getByPlaceholderText(/Search assets/), { target: { value: 'mai' } });
  expect(groups()).toEqual(['Main']);
  fireEvent.change(screen.getByPlaceholderText(/Search assets/), { target: { value: A.toUpperCase() } });
  expect(groups()).toEqual(['Main']);
  fireEvent.change(screen.getByPlaceholderText(/Search assets/), { target: { value: 'zzz' } });
  expect(groups()).toEqual([]);
});

it('is one group only once something is found, and none once nothing was', () => {
  const found = Object.assign(new AssetDTO('metamask ETH Base ' + A, 'ETH', '1', 'ETH Base', 8, AssetType.crypto), { address: A, addressName: 'Main' });
  const { unmount } = show([found], (key) => (key === 'metamask' ? null : { done: 42, total: 100 }));
  expect(groups()).toEqual(['Main']);
  unmount();
  show([], () => null);
  expect(groups()).toEqual([]);
});

it('in an empty wallet, an address whose tokens could not be looked for yet isn\'t said to have none', () => {
  const overview = () => document.querySelector('main')?.textContent;
  const unread = show([], () => null, { addressRead: () => false, anyAssetExist: false });
  expect(overview()).toContain('Not checked yet');
  unread.unmount();
  // (MetaMask's, searched for the first time: not among those awaited)
  const searched = show([], () => null, { addressRead: () => false, anyAssetExist: false, metaMaskScan: { done: 1, total: 9 } });
  expect(overview()).toContain('Looking for tokens');
  searched.unmount();
  show([], () => null, { anyAssetExist: false });
  expect(overview()).toContain('No balances yet');
});

it('MetaMask holding nothing yet is there too while its tokens are looked for', () => {
  show([], (key) => (key === 'metamask' ? { done: 7, total: 100 } : null), { anyAssetExist: false });
  expect(groups()).toEqual(['MetaMask']);
  expect(document.querySelector('.startpanel__title')?.textContent).toBe('Looking for tokens…');
});

it('waits for the list of tokens to look for with the reason, and when it is asked for again', () => {
  const waiting = (key: string) => (key === 'metamask' ? null : { done: 0, total: 0, waiting: true });
  const loading = show([], waiting);
  expect(groups()).toEqual(['Main']);
  expect(document.querySelector('.group')?.textContent).toContain('Getting the list of tokens to look for');
  expect(document.querySelector('[role=progressbar]')).toBeNull();
  loading.unmount();
  show([], waiting, { tokenListRetryAt: Date.now() + 90_000 });
  expect(document.querySelector('.group')?.textContent).toContain('CoinGecko didn’t give the list of tokens to look for. Asking again in 1 min.');
});

it('counts down to the next request for the list, and an empty wallet isn\'t said to be looking meanwhile', async () => {
  vi.useFakeTimers();
  try {
    const waiting = (key: string) => (key === 'metamask' ? null : { done: 0, total: 0, waiting: true });
    show([], waiting, { tokenListRetryAt: Date.now() + 150_000, addressRead: () => false, anyAssetExist: false });
    const line = () => document.querySelector('.scanline')?.textContent;
    // (whole minutes, rounded down: never later than said)
    expect(line()).toContain('Asking again in 2 min.');
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(line()).toContain('Asking again in 1 min.');
    // (asked for with the next check, up to half a minute after its time)
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(line()).toContain('Asking again in under a minute.');
    await act(async () => { await vi.advanceTimersByTimeAsync(45_000); });
    expect(line()).toContain('Asking again in under a minute.');
    expect(document.querySelector('.startpanel__title')?.textContent).toBe('Not checked yet');
  } finally {
    vi.useRealTimers();
  }
});
