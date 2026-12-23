import React, { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import AssetsDashboard from './index';
import type Props from '../Props';
import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import UserData from '../../domain/UserData';
import PriceService from '../../services/PriceService';
import { type BalanceHistory, type HistoryPoint, NewerHistoryError } from '../../history/balanceHistory';
import { back, depth, settled, startOver } from '../../utils/backTestKit';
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

function Dashboard({ history = month, hidden = false, kind = 'total', view = 'history', onView, onKind, onDelete, grows = false }: {
  history?: BalanceHistory | null; hidden?: boolean; kind?: string; view?: string; grows?: boolean;
  onView?: (v: string) => void; onKind?: (k: string) => void; onDelete?: (at: number) => Promise<void>;
}) {
  const [shown, setShown] = useState(view);
  const [chosen, setChosen] = useState(kind);
  return <AssetsDashboard props={{
    loaded: true, allAssets: assets, anyAssetExist: true, userData: new UserData(), userDataHolder: {},
    firstPageChartView: shown, setFirstPageChartView: (v: string) => { setShown(v); onView?.(v); },
    hideAmounts: hidden,
    priceService: prices, pricePending: () => false,
    syncing: false, refresh: { store, assetScope: () => null, metaMaskScan: null },
    totalCurrency: USD, setTotalCurrency: () => undefined,
    totalHistory: history, historyGrows: grows, deleteHistoryPoint: onDelete, changePeriod: '24h', setChangePeriod: () => undefined,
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
/** its choice of what it draws, its menu opened (in the expanded view, `in` it) */
const kinds = (at: HTMLElement = allocation()) => {
  const choice = at.querySelector('.choice:not(.choice--ghost)') as HTMLElement;
  if (!within(choice).queryByRole('menu')) fireEvent.click(within(choice).getByRole('button', { expanded: false }));
  return within(choice).getByRole('menu', { name: 'History of' });
};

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

  it('drawing the total, has no list of holdings beside it (it is the worth of them all); in layers, and in the other views, it has', () => {
    const list = () => allocation().querySelector('.legend--holdings');
    const solo = () => allocation().querySelector('.chartwrap')?.classList.contains('chartwrap--solo');
    render(<Dashboard />);
    expect([list(), solo()]).toEqual([null, true]);
    fireEvent.click(within(kinds()).getByRole('menuitemradio', { name: 'By currency' }));
    expect([list() === null, solo()]).toEqual([false, false]);
    fireEvent.click(within(kinds()).getByRole('menuitemradio', { name: 'Total' }));
    expect(list()).toBeNull();
    fireEvent.click(within(within(allocation()).getByRole('group', { name: 'View' })).getByRole('button', { name: 'Donut' }));
    expect([list() === null, solo()]).toEqual([false, false]);
  });

  it('has its choice of what it draws where the periods would be: layers that add up to the total', () => {
    const onKind = vi.fn();
    render(<Dashboard onKind={onKind} />);
    expect(within(kinds()).getAllByRole('menuitemradio').map((b) => b.textContent)).toEqual(['Total', 'By type', 'By currency', 'By holding']);
    expect(within(kinds()).getByRole('menuitemradio', { name: 'Total' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(within(kinds()).getByRole('menuitemradio', { name: 'By type' }));
    expect(onKind).toHaveBeenCalledWith('type');
    // (its button says it)
    expect(allocation().querySelector('.choice:not(.choice--ghost) .choice__label > .on')?.textContent).toBe('Type');
    expect(chart().getAttribute('aria-label')).toMatch(/^The total by type from/);
    // fiat and crypto, in the donut's colors
    const bands = [...allocation().querySelectorAll('.hc-band')];
    expect(bands).toHaveLength(2);
    expect(bands.every((b) => b.getAttribute('fill')?.startsWith('#') || b.getAttribute('fill')?.startsWith('rgb'))).toBe(true);
    fireEvent.click(within(kinds()).getByRole('menuitemradio', { name: 'By holding' }));
    expect(allocation().querySelectorAll('.hc-band')).toHaveLength(2);
  });

  it('has its menu taken from the keyboard: on the one chosen, the arrows through them, Escape back to the button', () => {
    render(<Dashboard />);
    // (its button named with what it chooses)
    const button = within(allocation()).getByRole('button', { name: 'History of: Total', expanded: false });
    fireEvent.click(button);
    const menu = within(allocation()).getByRole('menu', { name: 'History of' });
    expect(document.activeElement).toBe(within(menu).getByRole('menuitemradio', { name: 'Total' }));
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(within(menu).getByRole('menuitemradio', { name: 'By holding' }));
    // from none of them (a tap on the menu's edge): the first going down, the last going up
    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(within(menu).getByRole('menuitemradio', { name: 'By holding' }));
    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(within(menu).getByRole('menuitemradio', { name: 'Total' }));
    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(within(allocation()).queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(button);
    // a tap beside it closes it
    fireEvent.click(button);
    fireEvent.pointerDown(document.body);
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

  it('keeps its tip within the chart, beside the line where it has room there', () => {
    let width = 300;
    const offset = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
      .mockImplementation(function (this: HTMLElement) { return this.classList.contains('hc-tip') ? width : 0; });
    try {
      render(<Dashboard kind="type" />);
      const svg = chart();
      svg.getBoundingClientRect = () => new DOMRect(0, 0, 600, 300);
      const left = () => parseFloat((allocation().querySelector('.hc-tip') as HTMLElement).style.left);
      // at the right edge (now): at the line's left, all of it within the 600px
      fireEvent.pointerMove(svg, { clientX: 598, clientY: 270, pointerType: 'mouse' });
      expect(left() + width).toBeLessThanOrEqual(600 - 12);
      // too wide for either side of the line a week ago: as far as it fits
      width = 500;
      fireEvent.pointerMove(svg, { clientX: 300, clientY: 270, pointerType: 'mouse' });
      fireEvent.pointerMove(svg, { clientX: 301, clientY: 270, pointerType: 'mouse' });
      expect(left()).toBeGreaterThanOrEqual(0);
      expect(left() + width).toBeLessThanOrEqual(600);
    } finally {
      offset.mockRestore();
    }
  });

  it('is in the expanded view too, with its choice', () => {
    const onKind = vi.fn();
    render(<Dashboard kind="currency" onKind={onKind} />);
    fireEvent.click(within(allocation()).getByRole('button', { name: /Expand/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'History' })).toHaveAttribute('aria-pressed', 'true');
    expect(dialog.querySelector('.histchart svg')?.getAttribute('aria-label')).toMatch(/^The total by currency from/);
    expect(within(dialog).getByText(/· since /)).toBeInTheDocument();
    fireEvent.click(within(kinds(dialog)).getByRole('menuitemradio', { name: 'By holding' }));
    expect(onKind).toHaveBeenCalledWith('holding');
    // Escape in its menu closes the menu alone; again, the window
    fireEvent.keyDown(kinds(dialog), { key: 'Escape' });
    expect(within(dialog).queryByRole('menu')).toBeNull();
    expect(screen.getByRole('dialog')).toBe(dialog);
    // (so too where the focus has left it, a tap on its edge)
    kinds(dialog);
    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(within(dialog).queryByRole('menu')).toBeNull();
    expect(screen.getByRole('dialog')).toBe(dialog);
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes its menu on Back, as Escape does: not the page, nor the expanded view it is in', async () => {
    try {
      render(<Dashboard />);
      kinds();
      await settled();
      await back();
      expect(within(allocation()).queryByRole('menu')).toBeNull();
      expect(document.activeElement).toBe(within(allocation()).getByRole('button', { name: 'History of: Total' }));
      expect(depth()).toBe(0);
      fireEvent.click(within(allocation()).getByRole('button', { name: /Expand/ }));
      const dialog = screen.getByRole('dialog');
      // (a tap after the one that opened it: what opens at once is taken as one inside the other)
      await settled();
      kinds(dialog);
      await settled();
      await back();
      expect(within(dialog).queryByRole('menu')).toBeNull();
      expect(screen.getByRole('dialog')).toBe(dialog);
      // (again: the window)
      await back();
      expect(screen.queryByRole('dialog')).toBeNull();
    } finally {
      await startOver();
    }
  });

  it('hides the sums while amounts are hidden: the shape stays', () => {
    render(<Dashboard hidden />);
    expect(chart().getAttribute('aria-label')).not.toMatch(/\$/);
    expect(allocation().querySelectorAll('.hc-axis')).not.toHaveLength(0);
    expect([...allocation().querySelectorAll('.hc-axis')].some((t) => t.textContent?.includes('$'))).toBe(false);
  });

  it('chosen in the expanded view, is the dashboard\'s view once it is closed, and kept; so is any other', () => {
    const onView = vi.fn();
    render(<Dashboard view="tree" onView={onView} />);
    const views = () => within(allocation()).getByRole('group', { name: 'View' });
    fireEvent.click(within(allocation()).getByRole('button', { name: /Expand/ }));
    const expanded = screen.getByRole('dialog');
    fireEvent.click(within(expanded).getByRole('button', { name: 'History' }));
    expect(onView).toHaveBeenLastCalledWith('history');
    expect(within(expanded).getByRole('button', { name: 'History' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(expanded).getByTitle('Close'));
    expect(within(views()).getByRole('button', { name: 'History' })).toHaveAttribute('aria-pressed', 'true');
    expect(allocation().querySelector('.histchart')).not.toBeNull();
    // the donut, as the dashboard keeps it ('pie'); opened again, the expanded view shows what was chosen
    fireEvent.click(within(allocation()).getByRole('button', { name: /Expand/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Donut' }));
    expect(onView).toHaveBeenLastCalledWith('pie');
    fireEvent.click(within(screen.getByRole('dialog')).getByTitle('Close'));
    expect(within(views()).getByRole('button', { name: 'Donut' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(views()).getByRole('button', { name: 'History' }));
    fireEvent.click(within(allocation()).getByRole('button', { name: /Expand/ }));
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'History' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('is offered only from 2 points of the history: before, the treemap in its place, the choice kept', () => {
    const views = () => within(allocation()).getByRole('group', { name: 'View' });
    for (const points of [[], [month.points[0]]]) {
      const { unmount } = render(<Dashboard history={{ ...month, points }} />);
      expect(within(views()).queryByRole('button', { name: 'History' })).toBeNull();
      expect(within(views()).getByRole('button', { name: 'Treemap' })).toHaveAttribute('aria-pressed', 'true');
      expect(allocation().querySelector('.histchart')).toBeNull();
      // nor in the expanded view
      fireEvent.click(within(allocation()).getByRole('button', { name: /Expand/ }));
      expect(within(screen.getByRole('dialog')).queryByRole('button', { name: 'History' })).toBeNull();
      unmount();
    }
    // a dip between two others isn't drawn: 2 points
    const dip = { ...point(20 * DAY, 35_000), complete: false, sources: [] };
    render(<Dashboard history={{ ...month, points: [month.points[0], dip, month.points[1]] }} />);
    expect(within(views()).getByRole('button', { name: 'History' })).toHaveAttribute('aria-pressed', 'true');
    cleanup();
    // (a point and a dip: 1)
    render(<Dashboard history={{ ...month, points: [month.points[0], dip] }} />);
    expect(within(views()).queryByRole('button', { name: 'History' })).toBeNull();
  });

  it('where the history grows here, is offered before it has a line: says in its place when the line comes', () => {
    const views = () => within(allocation()).getByRole('group', { name: 'View' });
    const wait = (at: HTMLElement = allocation()) => within(at).getByRole('status', { name: 'History: too few points yet' });
    // (by holding: no list beside it either, nor the choice of what it draws)
    const { unmount } = render(<Dashboard grows kind="holding" history={{ ...month, points: [] }} />);
    expect(within(views()).getByRole('button', { name: 'History' })).toHaveAttribute('aria-pressed', 'true');
    expect([...wait().querySelectorAll('p')].map((l) => l.textContent)).toEqual([
      'History starts here.', 'A point is saved every 15 minutes while the wallet is open.', 'Saving a point now…']);
    expect(allocation().querySelector('.histchart')).toBeNull();
    expect(allocation().querySelector('.choice:not(.choice--ghost)')).toBeNull();
    expect(allocation().querySelector('.legend--holdings')).toBeNull();
    fireEvent.click(within(allocation()).getByRole('button', { name: /Expand/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'History' })).toHaveAttribute('aria-pressed', 'true');
    expect(wait(dialog).textContent).toContain('Saving a point now…');
    unmount();
    // a point of these 15 minutes: the line with the next
    render(<Dashboard grows history={{ ...month, points: [point(0, 50_000)] }} />);
    expect(wait().textContent).toMatch(/The line appears in (about \d+ min|under a minute)\.$/);
    // chosen elsewhere, it is offered beside the others
    fireEvent.click(within(views()).getByRole('button', { name: 'Donut' }));
    expect(within(views()).getAllByRole('button').map((b) => b.textContent)).toEqual(['Heatmap', 'Treemap', 'Donut', 'History']);
  });

  it('is offered once a point saved a moment ahead of this device\'s clock has come, not at the next one', () => {
    vi.useFakeTimers();
    try {
      // (a point's time is a server's: in whole seconds, and the device's clock may be behind it)
      render(<Dashboard view="pie" history={{ ...month, points: [month.points[0], point(-800, 50_000)] }} />);
      const views = within(allocation()).getByRole('group', { name: 'View' });
      expect(within(views).queryByRole('button', { name: 'History' })).toBeNull();
      act(() => { vi.advanceTimersByTime(801); });
      expect(within(views).getByRole('button', { name: 'History' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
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

describe('a point of the History view', () => {
  // three points: a month ago ($8 000), two weeks ago ($8 500, MetaMask not loaded yet), a week ago ($9 000)
  const three: BalanceHistory = {
    ...month,
    points: [month.points[0], { ...point(14 * DAY, 35_000), complete: false }, month.points[1]],
  };
  const first = three.points[0].at;
  const tip = () => allocation().querySelector('.hc-tip') as HTMLElement | null;
  const deleteButton = () => (tip() ? within(tip() as HTMLElement).queryByRole('button', { name: 'Delete this point' }) : null);
  const setUp = (props: Parameters<typeof Dashboard>[0] = {}) => {
    const onDelete = vi.fn(() => Promise.resolve());
    render(<Dashboard history={three} onDelete={onDelete} {...props} />);
    const svg = chart();
    svg.getBoundingClientRect = () => new DOMRect(0, 0, 600, 300);
    return { svg, onDelete };
  };

  it('pointed at, only reads; clicked, stays where it is as the mouse moves on, and offers to delete it', () => {
    const { svg } = setUp();
    fireEvent.pointerMove(svg, { clientX: 2, clientY: 150, pointerType: 'mouse' });
    expect(deleteButton()).toBeNull();
    fireEvent.pointerDown(svg, { clientX: 2, clientY: 150, pointerType: 'mouse', buttons: 1 });
    fireEvent.pointerUp(svg, { pointerType: 'mouse' });
    expect(deleteButton()).not.toBeNull();
    // (what it says read out, clicked too; its button not)
    const said = within(tip() as HTMLElement).getByRole('status');
    expect(said.textContent).toContain('Total$8,000.00');
    expect(said).not.toContainElement(deleteButton());
    // the mouse on its way to the button, over the other points, and out of the chart: the tip stays
    fireEvent.pointerMove(svg, { clientX: 400, clientY: 150, pointerType: 'mouse' });
    fireEvent.pointerLeave(svg, { pointerType: 'mouse' });
    expect(tip()?.textContent).toContain('Total$8,000.00');
    // another point clicked: chosen instead
    fireEvent.pointerDown(svg, { clientX: 598, clientY: 150, pointerType: 'mouse', buttons: 1 });
    fireEvent.pointerUp(svg, { pointerType: 'mouse' });
    expect(tip()?.textContent).toContain('Total$10,000.00');
    // a click elsewhere lets it go
    fireEvent.pointerDown(document.body, { pointerType: 'mouse' });
    expect(tip()).toBeNull();
  });

  it('is chosen by the main button only, not by one opening the page\'s menu', () => {
    const { svg } = setUp();
    fireEvent.pointerDown(svg, { clientX: 2, clientY: 150, pointerType: 'mouse', button: 2, buttons: 2 });
    fireEvent.pointerUp(svg, { pointerType: 'mouse', button: 2 });
    expect(tip()).toBeNull();
  });

  it('read with a pen hovering, goes as the pen leaves, as with a mouse', () => {
    const { svg } = setUp();
    fireEvent.pointerMove(svg, { clientX: 2, clientY: 150, pointerType: 'pen' });
    expect(tip()).not.toBeNull();
    fireEvent.pointerLeave(svg, { pointerType: 'pen' });
    expect(tip()).toBeNull();
  });

  it('lets go of the holding it lit once it is gone (deleted)', async () => {
    const { rerender } = render(<Dashboard history={three} kind="holding" onDelete={() => Promise.resolve()} />);
    const svg = chart();
    svg.getBoundingClientRect = () => new DOMRect(0, 0, 600, 300);
    fireEvent.pointerDown(svg, { clientX: 2, clientY: 250, pointerType: 'mouse', buttons: 1 });
    fireEvent.pointerUp(svg, { pointerType: 'mouse' });
    expect(allocation().querySelector('.histchart')).toHaveClass('has-hover');
    rerender(<Dashboard history={{ ...three, points: three.points.slice(1) }} kind="holding" onDelete={() => Promise.resolve()} />);
    expect(tip()).toBeNull();
    // (a moment after, as a hover leaving: see useLingeringHover)
    await waitFor(() => expect(allocation().querySelector('.histchart')).not.toHaveClass('has-hover'));
  });

  it('chooses none with a touch the page takes to scroll', () => {
    const { svg } = setUp();
    fireEvent.pointerDown(svg, { clientX: 2, clientY: 150, pointerType: 'touch', buttons: 1 });
    fireEvent.pointerCancel(svg, { pointerType: 'touch' });
    expect(tip()).toBeNull();
  });

  it('leaves Escape to the expanded view: it closes it, a point chosen or not', () => {
    setUp();
    fireEvent.click(within(allocation()).getByRole('button', { name: /Expand/ }));
    const svg = screen.getByRole('dialog').querySelector('.histchart svg') as SVGSVGElement & HTMLElement;
    svg.getBoundingClientRect = () => new DOMRect(0, 0, 600, 300);
    fireEvent.pointerDown(svg, { clientX: 2, clientY: 150, pointerType: 'mouse', buttons: 1 });
    fireEvent.pointerUp(svg, { pointerType: 'mouse' });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('offers no delete for now, which is no point of the history', () => {
    const { svg } = setUp();
    fireEvent.pointerDown(svg, { clientX: 598, clientY: 150, pointerType: 'mouse', buttons: 1 });
    fireEvent.pointerUp(svg, { pointerType: 'mouse' });
    expect(tip()).not.toBeNull();
    expect(deleteButton()).toBeNull();
  });

  it('offers no delete where fewer than two points would be drawn without it', () => {
    // B lacks Binance as A does, C has it: without A (or B), the other one is a dip beside C
    const lacking = (p: HistoryPoint): HistoryPoint => ({ ...p, complete: false, sources: [] });
    const { svg } = setUp({ history: { ...three, points: [lacking(three.points[0]), lacking(three.points[1]), three.points[2]] } });
    fireEvent.pointerDown(svg, { clientX: 2, clientY: 150, pointerType: 'mouse', buttons: 1 });
    fireEvent.pointerUp(svg, { pointerType: 'mouse' });
    expect(tip()).not.toBeNull();
    expect(deleteButton()).toBeNull();
  });

  it('offers no delete where two points or fewer are drawn, nor where the history can\'t be changed', () => {
    const { svg } = setUp({ history: month });
    fireEvent.pointerDown(svg, { clientX: 2, clientY: 150, pointerType: 'mouse', buttons: 1 });
    fireEvent.pointerUp(svg, { pointerType: 'mouse' });
    expect(tip()).not.toBeNull();
    expect(deleteButton()).toBeNull();
    cleanup();
    const demo = setUp({ onDelete: undefined });
    fireEvent.pointerDown(demo.svg, { clientX: 2, clientY: 150, pointerType: 'mouse', buttons: 1 });
    fireEvent.pointerUp(demo.svg, { pointerType: 'mouse' });
    expect(tip()).not.toBeNull();
    expect(deleteButton()).toBeNull();
  });

  it('follows a finger moved along it; lifted, stays at the point it was on and only then offers to delete it, till a touch elsewhere', () => {
    const { svg } = setUp();
    fireEvent.pointerDown(svg, { clientX: 598, clientY: 150, pointerType: 'touch', buttons: 1 });
    expect(tip()?.textContent).toContain('Total$10,000.00');
    // along to the first point: the tip with it, nothing to delete while the finger is down
    fireEvent.pointerMove(svg, { clientX: 300, clientY: 150, pointerType: 'touch', buttons: 1 });
    fireEvent.pointerMove(svg, { clientX: 2, clientY: 150, pointerType: 'touch', buttons: 1 });
    expect(tip()?.textContent).toContain('Total$8,000.00');
    expect(deleteButton()).toBeNull();
    fireEvent.pointerUp(svg, { clientX: 2, clientY: 150, pointerType: 'touch' });
    fireEvent.pointerLeave(svg, { pointerType: 'touch' });
    expect(tip()?.textContent).toContain('Total$8,000.00');
    expect(deleteButton()).not.toBeNull();
    fireEvent.pointerDown(tip() as HTMLElement, { pointerType: 'touch' });
    expect(deleteButton()).not.toBeNull();
    fireEvent.pointerDown(document.body, { pointerType: 'touch' });
    expect(tip()).toBeNull();
  });

  it('says which sources of now a point taken before they had loaded lacks', () => {
    // (a dip, one lacking what those around it have, isn't drawn at all: here none of them had it)
    const before = (p: HistoryPoint): HistoryPoint => ({ ...p, complete: false, sources: [] });
    const { svg } = setUp({ history: { ...three, points: three.points.map(before) } });
    fireEvent.pointerDown(svg, { clientX: 2, clientY: 150, pointerType: 'mouse', buttons: 1 });
    fireEvent.pointerUp(svg, { pointerType: 'mouse' });
    expect(allocation().querySelector('.hc-tip__when')?.textContent).toMatch(/ · without Cash \/ Manual$/);
    fireEvent.pointerDown(svg, { clientX: 598, clientY: 150, pointerType: 'mouse', buttons: 1 });
    fireEvent.pointerUp(svg, { pointerType: 'mouse' });
    expect(allocation().querySelector('.hc-tip__when')?.textContent).not.toContain('without');
  });

  it('names a source that lacks it by its name, one that holds nothing now too', () => {
    // (OKX connected, empty now: two points in a row before it loaded, then one with it)
    const before = (p: HistoryPoint): HistoryPoint => ({ ...p, complete: false });
    const withOkx = (p: HistoryPoint): HistoryPoint => ({ ...p, sources: ['manual', 'okx'] });
    const { svg } = setUp({ history: { ...three, points: [before(three.points[0]), before(three.points[1]), withOkx(three.points[2])] } });
    fireEvent.pointerDown(svg, { clientX: 2, clientY: 150, pointerType: 'mouse', buttons: 1 });
    fireEvent.pointerUp(svg, { pointerType: 'mouse' });
    expect(allocation().querySelector('.hc-tip__when')?.textContent).toMatch(/ · without OKX$/);
  });

  it('is deleted once that is confirmed: when it was and the total then are said; Cancel keeps it', async () => {
    const { svg, onDelete } = setUp();
    fireEvent.pointerDown(svg, { clientX: 2, clientY: 150, pointerType: 'mouse', buttons: 1 });
    fireEvent.pointerUp(svg, { pointerType: 'mouse' });
    fireEvent.click(deleteButton() as HTMLElement);
    let dialog = screen.getByRole('dialog', { name: 'Delete this point?' });
    expect(dialog.textContent).toContain('total $8,000.00');
    expect(dialog.textContent).toMatch(/every holding in it/);
    expect(dialog.textContent).toMatch(/can't be undone/);
    // (pressed as a finger or a mouse presses it: the point stays chosen, to be deleted after all)
    const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
    fireEvent.pointerDown(cancel, { pointerType: 'touch' });
    fireEvent.click(cancel);
    expect(screen.queryByRole('dialog', { name: 'Delete this point?' })).toBeNull();
    expect(onDelete).not.toHaveBeenCalled();
    expect(deleteButton()).not.toBeNull();

    fireEvent.pointerDown(svg, { clientX: 2, clientY: 150, pointerType: 'mouse', buttons: 1 });
    fireEvent.pointerUp(svg, { pointerType: 'mouse' });
    fireEvent.click(deleteButton() as HTMLElement);
    dialog = screen.getByRole('dialog', { name: 'Delete this point?' });
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' })); });
    expect(onDelete).toHaveBeenCalledWith(first);
    expect(screen.queryByRole('dialog', { name: 'Delete this point?' })).toBeNull();
  });

  it('over the expanded view, has the keys: Escape closes it only, Tab goes round its own buttons', () => {
    setUp();
    fireEvent.click(within(allocation()).getByRole('button', { name: /Expand/ }));
    const expanded = screen.getByRole('dialog');
    const svg = expanded.querySelector('.histchart svg') as SVGSVGElement & HTMLElement;
    svg.getBoundingClientRect = () => new DOMRect(0, 0, 600, 300);
    fireEvent.pointerDown(svg, { clientX: 2, clientY: 150, pointerType: 'mouse', buttons: 1 });
    fireEvent.pointerUp(svg, { pointerType: 'mouse' });
    const offer = within(expanded).getByRole('button', { name: 'Delete this point' });
    offer.focus();
    fireEvent.click(offer);
    const confirm = screen.getByRole('dialog', { name: 'Delete this point?' });
    const [cancel, del] = within(confirm).getAllByRole('button');
    // (Cancel first: Enter on its own deletes nothing)
    expect(document.activeElement).toBe(cancel);
    fireEvent.keyDown(cancel, { key: 'Tab' });
    expect(document.activeElement).toBe(del);
    fireEvent.keyDown(del, { key: 'Tab' });
    expect(document.activeElement).toBe(cancel);
    fireEvent.keyDown(cancel, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Delete this point?' })).toBeNull();
    expect(screen.getByRole('dialog')).toBe(expanded);
    // the focus back where it was
    expect(document.activeElement).toBe(offer);
  });

  it('keeps Tab while the point is being deleted, its buttons off: not to the expanded view under it', async () => {
    let done: () => void = () => undefined;
    setUp({ onDelete: () => new Promise<void>((resolve) => { done = resolve; }) });
    fireEvent.click(within(allocation()).getByRole('button', { name: /Expand/ }));
    const expanded = screen.getByRole('dialog');
    const svg = expanded.querySelector('.histchart svg') as SVGSVGElement & HTMLElement;
    svg.getBoundingClientRect = () => new DOMRect(0, 0, 600, 300);
    fireEvent.pointerDown(svg, { clientX: 2, clientY: 150, pointerType: 'mouse', buttons: 1 });
    fireEvent.pointerUp(svg, { pointerType: 'mouse' });
    fireEvent.click(within(expanded).getByRole('button', { name: 'Delete this point' }));
    const confirm = screen.getByRole('dialog', { name: 'Delete this point?' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));
    expect(within(confirm).getByRole('button', { name: 'Cancel' })).toBeDisabled();
    const before = document.activeElement;
    expect(fireEvent.keyDown(before ?? document.body, { key: 'Tab' })).toBe(false);
    expect(document.activeElement).toBe(before);
    await act(async () => { done(); });
    expect(screen.queryByRole('dialog', { name: 'Delete this point?' })).toBeNull();
  });

  it('closes on Back', async () => {
    try {
      const { svg } = setUp();
      fireEvent.pointerDown(svg, { clientX: 2, clientY: 150, pointerType: 'mouse', buttons: 1 });
      fireEvent.pointerUp(svg, { pointerType: 'mouse' });
      fireEvent.click(deleteButton() as HTMLElement);
      await settled();
      expect(screen.getByRole('dialog', { name: 'Delete this point?' })).toBeInTheDocument();
      await back();
      expect(screen.queryByRole('dialog', { name: 'Delete this point?' })).toBeNull();
    } finally {
      await startOver();
    }
  });

  it('says why where a newer version of the app saved it: trying again won\'t do', async () => {
    const onDelete = vi.fn(() => Promise.reject(new NewerHistoryError('newer')));
    const { svg } = setUp({ onDelete });
    fireEvent.pointerDown(svg, { clientX: 2, clientY: 150, pointerType: 'mouse', buttons: 1 });
    fireEvent.pointerUp(svg, { pointerType: 'mouse' });
    fireEvent.click(deleteButton() as HTMLElement);
    const dialog = screen.getByRole('dialog', { name: 'Delete this point?' });
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' })); });
    expect(dialog.textContent).toContain('a newer version of the app saved this part of the history');
    expect(dialog.textContent).not.toContain('Try again');
  });

  it('says so where it couldn\'t be deleted, and stays open to try again', async () => {
    const onDelete = vi.fn(() => Promise.reject(new Error('busy')));
    const { svg } = setUp({ onDelete });
    fireEvent.pointerDown(svg, { clientX: 2, clientY: 150, pointerType: 'mouse', buttons: 1 });
    fireEvent.pointerUp(svg, { pointerType: 'mouse' });
    fireEvent.click(deleteButton() as HTMLElement);
    const dialog = screen.getByRole('dialog', { name: 'Delete this point?' });
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' })); });
    expect(dialog.textContent).toContain("It couldn't be deleted. Try again.");
    expect(within(dialog).getByRole('button', { name: 'Delete' })).toBeEnabled();
  });

  it('doesn\'t say the total while amounts are hidden', () => {
    const { svg } = setUp({ hidden: true });
    fireEvent.pointerDown(svg, { clientX: 2, clientY: 150, pointerType: 'mouse', buttons: 1 });
    fireEvent.pointerUp(svg, { pointerType: 'mouse' });
    fireEvent.click(deleteButton() as HTMLElement);
    expect(screen.getByRole('dialog', { name: 'Delete this point?' }).textContent).not.toMatch(/total|\$/);
  });

  it('can be deleted in the expanded view too', () => {
    setUp();
    fireEvent.click(within(allocation()).getByRole('button', { name: /Expand/ }));
    const expanded = screen.getByRole('dialog');
    const svg = expanded.querySelector('.histchart svg') as SVGSVGElement & HTMLElement;
    svg.getBoundingClientRect = () => new DOMRect(0, 0, 600, 300);
    fireEvent.pointerDown(svg, { clientX: 2, clientY: 150, pointerType: 'mouse', buttons: 1 });
    fireEvent.pointerUp(svg, { pointerType: 'mouse' });
    fireEvent.click(within(expanded).getByRole('button', { name: 'Delete this point' }));
    expect(screen.getByRole('dialog', { name: 'Delete this point?' })).toBeInTheDocument();
  });
});
