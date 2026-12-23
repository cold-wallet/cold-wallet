// The dashboard with two wallets in the browser: each is a source of its own, by its own name, with its own refresh
// button; the "Refresh all" tooltip names the one an address is under, also where nothing is held at it now.
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import AssetsDashboard from './index';
import refreshControls from '../coldWallet/refreshControls';
import type Props from '../Props';
import AssetDTO, { AssetType, METAMASK_WALLET, type BrowserWallet } from '../../domain/AssetDTO';
import UserData, { UserSettings } from '../../domain/UserData';
import PriceService from '../../services/PriceService';
import { USD } from '../../ui/money';

const RABBY: BrowserWallet = { key: 'wallet:io.rabby', name: 'Rabby' };
const [A, B, EMPTY] = ['aa', 'bb', 'ee'].map((end) => '0x' + end.padStart(40, '0'));

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() { /* never resized here */ } unobserve() { /* */ } disconnect() { /* */ } });
});
afterAll(() => { vi.unstubAllGlobals(); });

const eth = (address: string, more: Partial<AssetDTO>) => Object.assign(
  new AssetDTO(`metamask ETH Base ${address}`, 'ETH', '1', `ETH Base ${address}`, 8, AssetType.crypto), { address, addressName: address }, more);

/** the controls the app gives the dashboard, over a loader that only notes what it is asked */
function controls(status: object, awaited: string[]) {
  const refreshMetaMask = vi.fn();
  const scopes: Record<string, string[]> = { metamask: [`address:${A}`], [RABBY.key]: [`address:${B}`, `address:${EMPTY}`] };
  const none = () => null;
  const all = refreshControls({
    refreshTracker: { current: () => status, subscribe: () => () => undefined }, wakeBalances: () => undefined, keyedSources: [],
    chains: { isChainSource: () => false, isChainAddress: () => false, isChainHolding: () => false },
    refreshMetaMask, scopesOf: (key: string) => scopes[key] ?? [], metaMaskRefreshable: () => false, metaMaskScan: null,
    searchOfSource: none, searchOfAddress: none, awaitedSearchOf: (key: string) => (awaited.includes(key) ? { done: 5, total: 100 } : null), addressRead: () => true, noteOf: none,
  } as unknown as Parameters<typeof refreshControls>[0]);
  return { refreshMetaMask, refresh: { ...all, wallets: [METAMASK_WALLET, RABBY] } };
}

function show(status: object = {}, { assets = [eth(A, { isMetaMaskAsset: true }), eth(B, { wallet: RABBY })], awaited = [] as string[] } = {}) {
  const { refresh, refreshMetaMask } = controls(status, awaited);
  render(<AssetsDashboard props={{
    loaded: true, allAssets: assets, anyAssetExist: true, userData: new UserData('u', new UserSettings(), []), userDataHolder: {},
    firstPageChartView: 'pie', hideAmounts: false,
    priceService: new PriceService({ ETHUSDT: '1000' }, [], {}, {}, { USD: 1 }), pricePending: () => false,
    refresh, totalCurrency: USD, setTotalCurrency: vi.fn(),
  } as unknown as Props} />);
  return refreshMetaMask;
}

it('lists each wallet\'s balances under its own name, and refreshes each on its own', () => {
  const asked = show();
  expect([...document.querySelectorAll('.list .group__name')].map((g) => g.textContent).sort()).toEqual(['MetaMask', 'Rabby']);
  const button = screen.getByRole('button', { name: 'Refresh Rabby' });
  expect(button.title.split('\n')[0]).toBe('Refresh Rabby');
  fireEvent.click(button);
  expect(asked.mock.calls).toEqual([[RABBY.key]]);
});

it('a wallet\'s button is busy with its own addresses, not with another\'s', () => {
  const loading = { running: 1, loud: true, lastAttemptAt: Date.now(), lastAttemptManual: true, lastSuccessAt: 0, failures: 0 };
  show({ [`address:${B}/metamask ETH Base ${B}`]: loading });
  expect(screen.getByRole('button', { name: 'Refresh Rabby' }).getAttribute('aria-busy')).toBe('true');
  expect(screen.getByRole('button', { name: 'Refresh MetaMask' }).getAttribute('aria-busy')).toBe('false');
});

it('"Refresh all" says which wallet an address that failed is under, also one that holds nothing', () => {
  const failed = { running: 0, loud: false, lastAttemptAt: Date.now(), lastAttemptManual: true, lastSuccessAt: 0, failures: 1,
    error: { at: Date.now(), message: 'The network did not answer', kind: 'retry' } };
  show({ [`address:${EMPTY}/metamask USDC Polygon ${EMPTY}`]: failed });
  expect(screen.getByRole('button', { name: 'Refresh all' }).title).toMatch(/\nRabby · USDC on Polygon failed: /);
});

it('a wallet just connected, with nothing found yet, is listed while its tokens are looked for', () => {
  show({}, { assets: [eth(A, { isMetaMaskAsset: true })], awaited: [RABBY.key] });
  const names = [...document.querySelectorAll('.list .group__name')].map((g) => g.textContent);
  expect(names.sort()).toEqual(['MetaMask', 'Rabby']);
});
