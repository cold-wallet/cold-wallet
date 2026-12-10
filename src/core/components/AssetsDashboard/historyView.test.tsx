import React, { useState } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import AssetsDashboard from './index';
import type Props from '../Props';
import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import UserData from '../../domain/UserData';
import PriceService from '../../services/PriceService';
import type { BalanceHistory, HistoryPoint } from '../../history/balanceHistory';
import { USD } from '../../ui/money';
import { HISTORY_WAIT_MS } from '../../history/totalChange';

const DAY = 24 * 60 * 60_000;

// $10 000 now: 0.1 BTC ($5 000) and 4 000 EUR ($5 000 at $1.25)
const assets = [
  new AssetDTO('a', 'BTC', '0.1', 'Bitcoin', 8, AssetType.crypto),
  new AssetDTO('b', 'EUR', '4000', 'Savings', 2, AssetType.fiat),
];
const idle = {};
const store = { current: () => idle, subscribe: () => () => undefined };
const prices = new PriceService({ BTCUSDT: '50000' }, [], {}, {}, { USD: 1, EUR: 1.25 });

const point = (ago: number, btc: number): HistoryPoint => ({
  at: Date.now() - ago, complete: true, sources: ['manual'],
  amounts: new Map([['a', 0.1], ['b', 4000]]),
  prices: new Map([['crypto:BTC', btc], ['fiat:EUR', 1.25]]),
});
// a month ago: BTC at 30 000 ($8 000 in all); a week ago at 40 000 ($9 000)
const month: BalanceHistory = {
  balances: new Map([
    ['a', { currency: 'BTC', name: 'Bitcoin', kind: 'crypto', source: 'manual' }],
    ['b', { currency: 'EUR', name: 'Savings', kind: 'fiat', source: 'manual' }],
  ]),
  points: [point(30 * DAY, 30_000), point(7 * DAY, 40_000)],
};

function Dashboard({ history = month, hidden = false, kind = 'total', view = 'history', onView, onKind }: {
  history?: BalanceHistory | null; hidden?: boolean; kind?: string; view?: string;
  onView?: (v: string) => void; onKind?: (k: string) => void;
}) {
  const [shown, setShown] = useState(view);
  const [chosen, setChosen] = useState(kind);
  return <AssetsDashboard props={{
    loaded: true, allAssets: assets, anyAssetExist: true, userData: new UserData(), userDataHolder: {},
    firstPageChartView: shown, setFirstPageChartView: (v: string) => { setShown(v); onView?.(v); },
    hideAmounts: hidden, enabledCcxtIntegrations: new Set(),
    priceService: prices, pricePending: () => false,
    syncing: false, refresh: { store, assetScope: () => null, metaMaskScan: null },
    totalCurrency: USD, setTotalCurrency: () => undefined,
    totalHistory: history, changePeriod: '24h', setChangePeriod: () => undefined,
    allocationPeriod: '24h', setAllocationPeriod: () => undefined,
    historyKind: chosen, setHistoryKind: (k: string) => { setChosen(k); onKind?.(k); },
  } as unknown as Props} />;
}
beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() { /* never resized here */ } unobserve() { /* */ } disconnect() { /* */ } });
});
afterAll(() => vi.unstubAllGlobals());

const allocation = () => document.querySelector('.allocation') as HTMLElement;
const chart = () => allocation().querySelector('.histchart svg') as SVGSVGElement & HTMLElement;
const kinds = () => within(allocation()).getByRole('group', { name: 'History of' });

describe('the History view', () => {
  it('is the last of the views: chosen, it is kept, and draws the total over the whole history', () => {
    const onView = vi.fn();
    render(<Dashboard view="pie" onView={onView} />);
    const views = within(allocation()).getByRole('group', { name: 'View' });
    expect(within(views).getAllByRole('button').map((b) => b.textContent)).toEqual(['Heatmap', 'Treemap', 'Donut', 'History']);
    fireEvent.click(within(views).getByRole('button', { name: 'History' }));
    expect(onView).toHaveBeenCalledWith('history');
    expect(within(views).getByRole('button', { name: 'History' })).toHaveAttribute('aria-pressed', 'true');
    // from the first point (a month ago, $8 000) to now ($10 000)
    expect(chart().getAttribute('aria-label')).toMatch(/^The total from .+ to now: from \$8,000\.00 to \$10,000\.00$/);
    expect(allocation().querySelector('.hc-line')).not.toBeNull();
    // no periods: the whole history
    expect(within(allocation()).queryByRole('group', { name: 'Heatmap over' })).toBeNull();
  });

  it('has its choice of what it draws where the periods would be: layers that add up to the total', () => {
    const onKind = vi.fn();
    render(<Dashboard onKind={onKind} />);
    expect(within(kinds()).getAllByRole('button').map((b) => b.textContent)).toEqual(['Total', 'Type', 'Currency', 'Holding']);
    expect(within(kinds()).getByRole('button', { name: 'Total' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(kinds()).getByRole('button', { name: 'Type' }));
    expect(onKind).toHaveBeenCalledWith('type');
    expect(chart().getAttribute('aria-label')).toMatch(/^The total by type from/);
    // fiat and crypto, in the donut's colors
    const bands = [...allocation().querySelectorAll('.hc-band')];
    expect(bands).toHaveLength(2);
    expect(bands.every((b) => b.getAttribute('fill')?.startsWith('#') || b.getAttribute('fill')?.startsWith('rgb'))).toBe(true);
    fireEvent.click(within(kinds()).getByRole('button', { name: 'Holding' }));
    expect(allocation().querySelectorAll('.hc-band')).toHaveLength(2);
  });

  it('offers the choice as a menu too, for where its buttons don\'t fit', () => {
    const onKind = vi.fn();
    render(<Dashboard onKind={onKind} />);
    const button = within(allocation()).getByRole('button', { name: 'Total' , expanded: false });
    fireEvent.click(button);
    const menu = within(allocation()).getByRole('menu', { name: 'History of' });
    expect(within(menu).getAllByRole('menuitemradio').map((b) => b.textContent)).toEqual(['Total', 'By type', 'By currency', 'By holding']);
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: 'By currency' }));
    expect(onKind).toHaveBeenCalledWith('currency');
    expect(within(allocation()).queryByRole('menu')).toBeNull();
  });

  it('says when a point was and the total then, where it is pointed at; over a layer, that layer too', () => {
    render(<Dashboard kind="type" />);
    const svg = chart();
    svg.getBoundingClientRect = () => new DOMRect(0, 0, 600, 300);
    // at the left edge: the first point, a month ago ($8 000: $3 000 of crypto over $5 000 of fiat)
    fireEvent.pointerMove(svg, { clientX: 2, clientY: 270, pointerType: 'mouse' });
    const tip = allocation().querySelector('.hc-tip') as HTMLElement;
    expect(tip.textContent).toContain('Total$8,000.00');
    expect(tip.textContent).toMatch(/Fiat\$5,000\.00 · 62\.5%/);
    fireEvent.pointerLeave(svg, { pointerType: 'mouse' });
    expect(allocation().querySelector('.hc-tip')).toBeNull();
  });

  it('is in the expanded view too, with its choice', () => {
    const onKind = vi.fn();
    render(<Dashboard kind="currency" onKind={onKind} />);
    fireEvent.click(within(allocation()).getByRole('button', { name: /Expand/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'History' })).toHaveAttribute('aria-pressed', 'true');
    expect(dialog.querySelector('.histchart svg')?.getAttribute('aria-label')).toMatch(/^The total by currency from/);
    expect(within(dialog).getByText(/· since /)).toBeInTheDocument();
    fireEvent.click(within(within(dialog).getByRole('group', { name: 'History of' })).getByRole('button', { name: 'Holding' }));
    expect(onKind).toHaveBeenCalledWith('holding');
    // (no menu there: its line has room for the buttons)
    expect(within(dialog).queryByRole('button', { expanded: false })).toBeNull();
  });

  it('hides the sums while amounts are hidden: the shape stays', () => {
    render(<Dashboard hidden />);
    expect(chart().getAttribute('aria-label')).not.toMatch(/\$/);
    expect(allocation().querySelectorAll('.hc-axis')).not.toHaveLength(0);
    expect([...allocation().querySelectorAll('.hc-axis')].some((t) => t.textContent?.includes('$'))).toBe(false);
  });

  it('says the history starts now where there is none yet, and waits while it is read', () => {
    render(<Dashboard history={{ balances: new Map(), points: [] }} />);
    expect(screen.getByText(/The history starts now/)).toBeInTheDocument();
  });

  it('shows dots while the history is still being read', () => {
    vi.useFakeTimers();
    try {
      render(<Dashboard history={null} />);
      expect(within(allocation()).getByRole('status', { name: 'History loading' })).toBeInTheDocument();
      act(() => { vi.advanceTimersByTime(HISTORY_WAIT_MS); });
      expect(within(allocation()).queryByRole('status', { name: 'History loading' })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
