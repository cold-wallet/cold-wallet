// The balances hidden from the dashboard (small, or without a price): a search finds them too and says so, and
// shows them until it is cleared.
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import AssetsDashboard from './index';
import type Props from '../Props';
import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import UserData, { UserSettings } from '../../domain/UserData';
import PriceService from '../../services/PriceService';
import { USD } from '../../ui/money';
import { type BalanceHistory, emptyHistory } from '../../history/balanceHistory';

const A = '0x00000000000000000000000000000000000000aa';
const held = (currency: string, chain: string, amount: string) => Object.assign(
  new AssetDTO(`metamask ${currency} ${chain} ${A}`, currency, amount, `${currency} ${chain} ${A}`, 8, AssetType.crypto), { address: A, addressName: 'Main' });
const store = (() => { const status = {}; return { current: () => status, subscribe: () => () => undefined }; })();

function show(assets: AssetDTO[], hideSmallAssets?: boolean, over: Partial<Props> = {}) {
  const settings = Object.assign(new UserSettings(), { metaMask: { enabled: false, accounts: {}, hideSmallAssets }, addresses: [{ network: 'evm', address: A, name: 'Main', addedAt: 0 }] });
  const changeUserData = vi.fn();
  const view = render(<AssetsDashboard props={{
    loaded: true, allAssets: assets, anyAssetExist: true, userData: new UserData('u', settings, []), userDataHolder: {}, changeUserData,
    firstPageChartView: 'pie', hideAmounts: false, totalHistory: emptyHistory(),
    priceService: new PriceService({ ETHUSDT: '1000', PEPEUSDT: '0.00001' }, [], {}, {}, { USD: 1 }), pricePending: () => false,
    refresh: { store, assetScope: () => null, metaMaskScan: null },
    totalCurrency: USD, setTotalCurrency: vi.fn(), ...over,
  } as unknown as Props} />);
  return { ...view, changeUserData };
}
beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() { /* never resized here */ } unobserve() { /* */ } disconnect() { /* */ } });
});
afterAll(() => { vi.unstubAllGlobals(); });
const rows = () => [...document.querySelectorAll('.list .row__name')].map((e) => e.textContent);
const search = (text: string) => fireEvent.change(screen.getByPlaceholderText(/search/i), { target: { value: text } });

it('a search says how many of those it finds are hidden, and shows them until it is cleared', () => {
  const { changeUserData } = show([held('ETH', 'Base', '1'), held('ETH', 'Polygon', '0.000001'), held('PEPE', 'Ethereum', '3')]);
  expect(rows()).toEqual(['Ether']);
  expect(screen.queryByText(/hidden/)).toBeNull(); // (not said until something is searched for)
  search('eth');
  expect(rows()).toEqual(['Ether']);
  expect(screen.getByText(/^2 balances hidden/)).toBeTruthy(); // (PEPE by its chain)
  search('pepe');
  expect(screen.getByText(/^1 balance hidden/)).toBeTruthy();
  expect(screen.queryByText(/No holdings match/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Show' }));
  expect(rows()).toEqual(['PEPE']);
  expect(document.activeElement).toBe(screen.getByPlaceholderText(/search/i)); // (the keyboard goes on from there)
  search('');
  expect(rows()).toEqual(['Ether']);
  search(`${A} `); // (pasted with a space after it)
  expect(rows()).toEqual(['Ether']);
  expect(screen.getByText(/^2 balances hidden/)).toBeTruthy();
  search('nosuch');
  expect(screen.getByText(/No holdings match/)).toBeTruthy();
  expect(changeUserData).not.toHaveBeenCalled(); // (the setting is as it was)
});

it('with small balances shown, has nothing to say', () => {
  show([held('ETH', 'Base', '1'), held('PEPE', 'Ethereum', '3')], false);
  search('pepe');
  expect(rows()).toEqual(['PEPE']);
  expect(screen.queryByText(/hidden/)).toBeNull();
});

it('the legend names a holding as its row does, and its address by its name', () => {
  show([held('ETH', 'Base', '1')]);
  expect([...document.querySelectorAll('.legend__sub')].map((e) => e.textContent)).toEqual(['Ether · Main']);
  expect(rows()).toEqual(['Ether']);
});

it('shown while the address\'s tokens are still first looked for, is in one group with it', () => {
  show([held('PEPE', 'Ethereum', '3')], undefined, { refresh: { store, assetScope: () => null, metaMaskScan: null, awaitedScanOf: () => ({ done: 5, total: 100 }) } } as unknown as Partial<Props>);
  const groups = () => [...document.querySelectorAll('.group__name')].map((e) => e.textContent);
  search('main');
  expect(groups()).toEqual(['Main']); // (the search of its tokens)
  fireEvent.click(screen.getByRole('button', { name: 'Show' }));
  expect(groups()).toEqual(['Main']);
  expect(rows()).toEqual(['PEPE']);
});

it('an address with nothing else says its balances are hidden, not that they are small', () => {
  show([held('NOPRICE', 'Base', '5000')]);
  expect(screen.getByText('Only hidden balances')).toBeTruthy();
  expect(screen.getByText(/or have no price/)).toBeTruthy();
});

it('in the History view, two addresses\' hidden balances of one token are told apart by their names', () => {
  const B = '0x00000000000000000000000000000000000000bb';
  const other = Object.assign(new AssetDTO(`metamask PEPE Ethereum ${B}`, 'PEPE', '3', `PEPE Ethereum ${B}`, 8, AssetType.crypto), { address: B, addressName: 'Second' });
  const both = [held('PEPE', 'Ethereum', '3'), other];
  // worth $300 each then, hidden now
  const at = (ago: number) => ({
    at: Date.now() - ago, complete: true, sources: ['manual', `address:${A}`, `address:${B}`],
    amounts: new Map([['cash', 1], ...both.map((a) => [a.id, 3] as [string, number])]),
    prices: new Map([['crypto:ETH', 1000], ['crypto:PEPE', 100]]),
  });
  const totalHistory: BalanceHistory = {
    balances: new Map([['cash', { currency: 'ETH', name: 'ETH cash', kind: 'crypto' as const, source: 'manual' }],
      ...both.map((a) => [a.id, { currency: 'PEPE', name: a.name, kind: 'crypto' as const, source: `address:${a.address}` }] as const)]),
    points: [at(48 * 3600_000), at(30 * 3600_000)],
  };
  show([new AssetDTO('cash', 'ETH', '1', 'ETH cash', 8, AssetType.crypto), ...both], undefined, { firstPageChartView: 'history', historyKind: 'holding', totalHistory } as unknown as Partial<Props>);
  const svg = document.querySelector('.histchart svg') as SVGSVGElement;
  svg.getBoundingClientRect = () => new DOMRect(0, 0, 600, 300);
  const named = new Set<string>();
  for (let y = 5; y < 300; y += 5) {
    fireEvent.pointerMove(svg, { clientX: 2, clientY: y, pointerType: 'mouse' });
    const name = document.querySelector('.hc-tip__name')?.textContent;
    if (name) named.add(name);
  }
  expect([...named].sort()).toEqual(['PEPE · Main', 'PEPE · Second', 'cash · Cash / Manual']);
});

it('in the History view, a holding is called what it is and where: with a price, without, or not held any more', () => {
  const B = '0x00000000000000000000000000000000000000bb', C = '0x00000000000000000000000000000000000000cc';
  // the same tokens on an address with a name, one without, and one of MetaMask's
  const addresses = [{ address: A, name: 'Main' }, { address: B }, { address: C, name: 'Phone' }];
  const everywhere = (code: string) => addresses.map(({ address, name }) => Object.assign(
    new AssetDTO(`metamask ${code} Base ${address}`, code, '1', `${code} Base ${address}`, 8, AssetType.crypto, false, false, false, false, null, address === C),
    { address, addressName: name ?? '0x0000…00bb' }));
  const eth = everywhere('ETH'), unpriced = everywhere('NOPRICE'), gone = everywhere('GONE');
  const at = (ago: number) => ({
    at: Date.now() - ago, complete: true, sources: ['manual', 'binance', 'okx', ...addresses.map((a) => `address:${a.address}`)],
    amounts: new Map([...[...eth, ...unpriced, ...gone].map((a) => a.id), 'binance BTC', 'okx BTC'].map((id) => [id, 1] as const)),
    prices: new Map(['ETH', 'NOPRICE', 'GONE', 'BTC'].map((code) => ['crypto:' + code, 1000] as const)),
  });
  const totalHistory: BalanceHistory = {
    balances: new Map([
      ...[...eth, ...unpriced, ...gone].map((a) => ({ id: a.id, currency: a.currency, name: a.name, source: `address:${a.address}` })),
      ...['binance', 'okx'].map((source) => ({ id: source + ' BTC', currency: 'BTC', name: 'BTC Spot', source })),
    ].map(({ id, ...b }) => [id, { ...b, kind: 'crypto' as const }] as const)),
    points: [at(48 * 3600_000), at(30 * 3600_000)],
  };
  const settings = Object.assign(new UserSettings(), { addresses: addresses.map((a) => ({ network: 'evm', addedAt: 0, ...a })) });
  show([...eth, ...unpriced], undefined, {
    firstPageChartView: 'history', historyKind: 'holding', totalHistory, userData: new UserData('u', settings, []),
    refresh: { store, assetScope: () => null, metaMaskScan: null, scopesOf: () => [`address:${C}`] },
  } as unknown as Partial<Props>);
  const svg = document.querySelector('.histchart svg') as SVGSVGElement;
  svg.getBoundingClientRect = () => new DOMRect(0, 0, 600, 300);
  const named = new Set<string>();
  for (let y = 2; y < 300; y += 2) {
    fireEvent.pointerMove(svg, { clientX: 2, clientY: y, pointerType: 'mouse' });
    const name = document.querySelector('.hc-tip__name')?.textContent;
    if (name) named.add(name);
  }
  // (as its row in the list: an exchange's by its account and its coin, an address's by its coin)
  expect([...named].sort()).toEqual([
    ...['Ether', 'GONE', 'NOPRICE'].flatMap((c) => [`${c} · 0x0000…00bb`, `${c} · Main`, `${c} · MetaMask`]),
    'Spot · BTC · Binance', 'Spot · BTC · OKX']);
});
