import React, { useState } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import AssetsDashboard from './index';
import type Props from '../Props';
import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import UserData from '../../domain/UserData';
import PriceService from '../../services/PriceService';
import type { BalanceHistory, HistoryPoint } from '../../history/balanceHistory';
import { USD } from '../../ui/money';
import type { CurrencyPick } from '../../domain/currencyKind';
import { CHANGE_WAIT_MS, HISTORY_WAIT_MS } from '../../history/totalChange';

const DAY = 24 * 60 * 60_000;

// $10 000 now: 0.1 BTC ($5 000) and 4 000 EUR ($5 000 at $1.25)
const assets = [
  new AssetDTO('a', 'BTC', '0.1', 'Bitcoin', 8, AssetType.crypto),
  new AssetDTO('b', 'EUR', '4000', 'Savings', 2, AssetType.fiat),
];
const idle = {};
const store = { current: () => idle, subscribe: () => () => undefined };
const prices = new PriceService({ BTCUSDT: '50000', ETHUSDT: '2000' }, [], {}, {}, { USD: 1, EUR: 1.25 });

const point = (ago: number, btc: number, eur = 1.25): HistoryPoint => ({
  at: Date.now() - ago, complete: true, sources: ['manual'],
  amounts: new Map([['a', 0.1], ['b', 4000]]),
  prices: new Map([['crypto:BTC', btc], ['fiat:EUR', eur]]),
});
// a day ago: BTC at 45 000, the euro as now; a week ago: BTC at 60 000, the euro at 1.5
const week: BalanceHistory = {
  balances: new Map([
    ['a', { currency: 'BTC', name: 'Bitcoin', kind: 'crypto', source: 'manual' }],
    ['b', { currency: 'EUR', name: 'Savings', kind: 'fiat', source: 'manual' }],
  ]),
  points: [point(7 * DAY, 60_000, 1.5), point(DAY, 45_000)],
};

function Dashboard({ history = week, hidden = false, period = '24h', onChoose, held = assets, view = 'change', ps = prices, syncing = false, currency = USD }: {
  history?: BalanceHistory | null; hidden?: boolean; period?: string; onChoose?: (p: string) => void; held?: AssetDTO[]; view?: string;
  ps?: PriceService; syncing?: boolean; currency?: CurrencyPick;
}) {
  const [chosen, setChosen] = useState(period);
  const [shown, setShown] = useState(view);
  return <AssetsDashboard props={{
    loaded: true, allAssets: held, anyAssetExist: true, userData: new UserData(), userDataHolder: {},
    firstPageChartView: shown, setFirstPageChartView: setShown, hideAmounts: hidden, enabledCcxtIntegrations: new Set(),
    priceService: ps, pricePending: () => syncing,
    syncing, refresh: { store, assetScope: () => null, metaMaskScan: null },
    totalCurrency: currency, setTotalCurrency: () => undefined,
    totalHistory: history, changePeriod: '24h', setChangePeriod: () => undefined,
    allocationPeriod: chosen, setAllocationPeriod: (p: string) => { setChosen(p); onChoose?.(p); },
  } as unknown as Props} />;
}
beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() { /* never resized here */ } unobserve() { /* */ } disconnect() { /* */ } });
});
afterAll(() => vi.unstubAllGlobals());

const tile = (name: string) => [...document.querySelectorAll<HTMLElement>('.allocation .tm-cell:not(.tm-probe)')]
  .find((t) => (t.getAttribute('aria-label') ?? '').startsWith(name)) as HTMLElement;
/** the heatmap is the view shown: its periods in its button's place, or its button on while they can't be
 *  shown yet (nothing to compare) */
const heatmapOn = (c: HTMLElement = document.body) => !!within(c).queryByRole('group', { name: 'Heatmap over' })
  || !!within(c).queryByRole('button', { name: 'Heatmap' })?.classList.contains('on');
const periods = () => within(screen.getByRole('group', { name: 'Heatmap over' })).getAllByRole('button') as HTMLButtonElement[];
const GAIN = 'rgb(52, 211, 154)', LOSS = 'rgb(239, 94, 107)', NONE = 'rgb(27, 38, 34)';

describe('the change view', () => {
  it('colors each holding by its change over the period, and says it', () => {
    render(<Dashboard />);
    // BTC up $500, the biggest change: the full green; the euro as it was: none
    expect(tile('BTC Bitcoin').getAttribute('aria-label')).toBe('BTC Bitcoin · Cash / Manual · 0.1 BTC · +$500 · +11.1% over 24 hours');
    expect(tile('BTC Bitcoin').style.background).toBe(GAIN);
    expect(tile('EUR Savings').getAttribute('aria-label')).toBe('EUR Savings · Cash / Manual · 4,000 EUR · $0.00 · 0.0% over 24 hours');
    expect(tile('EUR Savings').style.background).toBe(NONE);
  });

  it('says beside a tile pointed at or tapped its source and how much of its currency it holds, with its change', () => {
    render(<Dashboard />);
    fireEvent.mouseEnter(tile('BTC Bitcoin'));
    expect([...document.querySelectorAll('.allocation .tm-tip > *')].map((e) => e.textContent))
      .toEqual(['BTC Bitcoin · Cash / Manual', '0.1\u00A0BTC · +$500 · +11.1% over 24 hours']);
  });

  it('has the periods to choose from, those without history yet not', () => {
    const onChoose = vi.fn();
    render(<Dashboard onChoose={onChoose} />);
    expect(periods().map((b) => b.textContent + (b.disabled ? ' (none)' : ''))).toEqual(['24h', '7d', '30d (none)', '3m (none)', '1y (none)']);
    expect(periods()[0].getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(periods()[1]);
    expect(onChoose).toHaveBeenCalledWith('7d');
    // both down $1 000 over the week: the biggest loss, the full red
    expect(tile('BTC Bitcoin').getAttribute('aria-label')).toBe('BTC Bitcoin · Cash / Manual · 0.1 BTC · −$1,000 · −16.7% over 7 days');
    expect(tile('EUR Savings').style.background).toBe(LOSS);
  });

  it('shows the nearest period there is history for, and what it is over where the history is shorter', () => {
    render(<Dashboard period="1y" />);
    expect(periods().find((b) => b.getAttribute('aria-pressed') === 'true')?.textContent).toBe('7d');
    const three: BalanceHistory = { ...week, points: [point(3 * DAY, 60_000, 1.5)] };
    render(<Dashboard history={three} period="7d" />);
    expect(screen.getAllByRole('group', { name: 'Heatmap over' })[1].querySelector('.on')?.textContent).toBe('3d');
  });

  it('says on each period what it is over before it is chosen, and still after another one is', () => {
    // 2 days of history: 7 days stands for 2
    const two: BalanceHistory = { ...week, points: [point(2 * DAY, 60_000, 1.5), point(DAY, 45_000)] };
    render(<Dashboard history={two} />);
    expect(periods().map((b) => b.textContent)).toEqual(['24h', '2d', '30d', '3m', '1y']);
    expect(periods()[1].title).toBe('Change over 2 days');
    fireEvent.click(periods()[1]);
    expect(periods().map((b) => b.textContent)).toEqual(['24h', '2d', '30d', '3m', '1y']);
    fireEvent.click(periods()[0]);
    expect(periods()[1].textContent).toBe('2d');
  });

  it('counts a holding come since as a gain of all it is worth', () => {
    render(<Dashboard held={[...assets, new AssetDTO('c', 'ETH', '1', 'Ether', 8, AssetType.crypto)]} />);
    expect(tile('ETH Ether').getAttribute('aria-label')).toBe('ETH Ether · Cash / Manual · 1 ETH · new · +$2,000 over 24 hours');
    expect(tile('ETH Ether').style.background).toBe(GAIN);
  });

  it('has its periods in the expanded view too, chosen for both', () => {
    const onChoose = vi.fn();
    render(<Dashboard onChoose={onChoose} />);
    fireEvent.click(screen.getByTitle('Full breakdown'));
    const dialog = screen.getByRole('dialog');
    const inDialog = within(within(dialog).getByRole('group', { name: 'Heatmap over' })).getAllByRole('button') as HTMLButtonElement[];
    expect(inDialog.map((b) => b.textContent + (b.disabled ? ' (none)' : ''))).toEqual(['24h', '7d', '30d (none)', '3m (none)', '1y (none)']);
    fireEvent.click(inDialog[1]);
    expect(onChoose).toHaveBeenCalledWith('7d');
    expect(dialog.querySelector('.fs__sub')?.textContent).toContain('change over 7 days');
    // the line under the title says the change of what the pointer is on, not its share
    const btc = [...dialog.querySelectorAll<HTMLElement>('.tm-cell:not(.tm-probe)')].find((t) => (t.getAttribute('aria-label') ?? '').startsWith('BTC Bitcoin')) as HTMLElement;
    fireEvent.mouseEnter(btc);
    // (BTC: $60 000 a week ago, $50 000 now)
    expect(dialog.querySelector('.fs__focus')?.textContent).toMatch(/\$5,000\.00 · −\$1,000 · −16\.7% over 7 days$/);
    expect(dialog.querySelector('.fs__focus')?.textContent).not.toContain('50.00%');
    fireEvent.mouseLeave(btc);
    // (not in the treemap of the worth)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Treemap' }));
    expect(within(dialog).queryByRole('group', { name: 'Heatmap over' })).toBeNull();
  });

  it('can be turned to in the expanded view of the donut or the treemap', () => {
    for (const view of ['pie', 'tree']) {
      const { unmount } = render(<Dashboard view={view} />);
      fireEvent.click(screen.getByTitle('Full breakdown'));
      const dialog = screen.getByRole('dialog');
      expect(within(dialog).queryByRole('group', { name: 'Heatmap over' })).toBeNull();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Heatmap' }));
      expect(within(dialog).getByRole('group', { name: 'Heatmap over' })).not.toBeNull();
      expect(dialog.querySelector('.fs__sub')?.textContent).toContain('change over 24 hours');
      // (its button giving way to its periods, as on the dashboard)
      expect(within(dialog).queryByRole('button', { name: 'Heatmap' })).toBeNull();
      unmount();
    }
  });

  it('leaves the focus with the period chosen when its button, pressed from the keyboard, gives way to them', () => {
    render(<Dashboard view="tree" />);
    const heatmap = screen.getByRole('button', { name: 'Heatmap' });
    heatmap.focus();
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    fireEvent.click(heatmap);
    expect(document.activeElement).toBe(within(screen.getByRole('group', { name: 'Heatmap over' })).getByRole('button', { pressed: true }));
    // (without scrolling to it: the page may have been scrolled while the history was read)
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    focus.mockRestore();
    // the views a group of their own, as in the expanded view
    expect(screen.getAllByRole('group', { name: 'View' })).toHaveLength(1);
    fireEvent.click(screen.getByTitle('Full breakdown'));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Treemap' }));
    const inDialog = within(dialog).getByRole('button', { name: 'Heatmap' });
    inDialog.focus();
    fireEvent.click(inDialog);
    expect(document.activeElement).toBe(within(within(dialog).getByRole('group', { name: 'Heatmap over' })).getByRole('button', { pressed: true }));
  });

  it('has its periods in its button\'s place while it is shown, the other views beside them', () => {
    render(<Dashboard view="tree" />);
    const views = () => [...document.querySelectorAll('.allocation .seg--views button:not([hidden])')].map((b) => b.textContent);
    expect(views()).toEqual(['Heatmap', 'Treemap', 'Donut', 'History']);
    fireEvent.click(screen.getByRole('button', { name: 'Heatmap' }));
    expect(views()).toEqual(['Treemap', 'Donut', 'History']);
    expect(screen.getByRole('group', { name: 'Heatmap over' })).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Donut' }));
    expect(views()).toEqual(['Heatmap', 'Treemap', 'Donut', 'History']);
    expect(screen.queryByRole('group', { name: 'Heatmap over' })).toBeNull();
  });

  it('says only the % while amounts are hidden', () => {
    render(<Dashboard hidden />);
    expect(tile('BTC Bitcoin').getAttribute('aria-label')).toBe('BTC Bitcoin · Cash / Manual · +11.1% over 24 hours');
  });

  it('isn\'t offered without history a day old: the treemap in its place, the choice kept', () => {
    render(<Dashboard history={{ ...week, points: [] }} />);
    expect(screen.queryByRole('button', { name: 'Heatmap' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Treemap' }).className).toBe('on');
    expect(screen.queryByRole('group', { name: 'Heatmap over' })).toBeNull();
    const tiles = [...document.querySelectorAll<HTMLElement>('.allocation .tm-cell:not(.tm-probe)')];
    expect(tiles.length).toBe(2);
    expect(tiles.some((t) => (t.getAttribute('aria-label') ?? '').includes(' over '))).toBe(false);
  });

  it('waits while the wallet first loads for there to be something to compare (the prices), a few seconds at most', () => {
    vi.useFakeTimers();
    try {
      const none = new PriceService({}, [], {}, {});
      const { rerender } = render(<Dashboard ps={none} syncing />);
      // (the prices' dots in the chart's place, the change view still chosen)
      expect(heatmapOn()).toBe(true);
      expect(document.querySelector('.allocation .treemap')).toBeNull();
      rerender(<Dashboard syncing={false} />);
      expect(tile('BTC Bitcoin').getAttribute('aria-label')).toContain('over 24 hours');
      // still nothing to compare once it has waited: the treemap
      const again = render(<Dashboard ps={none} syncing />);
      act(() => { vi.advanceTimersByTime(CHANGE_WAIT_MS); });
      expect(within(again.container).queryByRole('button', { name: 'Heatmap' })).toBeNull();
      expect(within(again.container).getByRole('button', { name: 'Treemap' }).className).toBe('on');
    } finally {
      vi.useRealTimers();
    }
  });

  it('doesn\'t wait while the wallet first loads where the history doesn\'t reach a day: the treemap at once', () => {
    render(<Dashboard history={{ ...week, points: [{ ...week.points[1], at: Date.now() - 60 * 60_000 }] }} syncing />);
    expect(screen.queryByRole('status', { name: 'History loading' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Heatmap' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Treemap' }).className).toBe('on');
  });

  it('doesn\'t wait either where the history has no rate for the currency shown: the treemap at once', () => {
    const eur = { code: 'EUR', kind: 'fiat' as const };
    const noEur = { ...week, points: week.points.map((p) => ({ ...p, prices: new Map([['crypto:BTC', 45_000]]) })) };
    render(<Dashboard history={noEur} syncing currency={eur} />);
    expect(screen.queryByRole('button', { name: 'Heatmap' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Treemap' }).className).toBe('on');
    // with one, it waits
    const again = render(<Dashboard history={week} syncing currency={eur} ps={new PriceService({}, [], {}, {})} />);
    expect(heatmapOn(again.container)).toBe(true);
  });

  it('waits for the history while it is read, a while at most, and as long each time it is read again', () => {
    vi.useFakeTimers();
    try {
      const { rerender } = render(<Dashboard history={null} />);
      expect(screen.getByRole('status', { name: 'History loading' })).not.toBeNull();
      expect(heatmapOn()).toBe(true);
      rerender(<Dashboard history={week} />);
      expect(tile('BTC Bitcoin').getAttribute('aria-label')).toContain('over 24 hours');
      // read again (another wallet's) and never read: the change view waits as long again, then the treemap
      rerender(<Dashboard history={null} />);
      expect(screen.getByRole('status', { name: 'History loading' })).not.toBeNull();
      act(() => { vi.advanceTimersByTime(HISTORY_WAIT_MS - 1); });
      expect(heatmapOn()).toBe(true);
      act(() => { vi.advanceTimersByTime(1); });
      expect(screen.queryByRole('button', { name: 'Heatmap' })).toBeNull();
      expect(screen.getByRole('button', { name: 'Treemap' }).className).toBe('on');
      rerender(<Dashboard history={week} />);
      expect(heatmapOn()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
  describe('the small holdings of a type, one tile', () => {
    // $10 and $8 of ether beside $10 000: 0.1% and 0.08%, one tile
    const small = [...assets, new AssetDTO('c', 'ETH', '0.005', 'Hot wallet', 18, AssetType.crypto),
      new AssetDTO('d', 'ETH', '0.004', 'Paper wallet', 18, AssetType.crypto)];
    const row = (name: string) => [...document.querySelectorAll<HTMLElement>('.allocation .legend__item')].find((r) => r.textContent?.includes(name)) as HTMLElement;
    const others = () => tile('Other crypto');

    it('lights each of them in the list beside it while it is pointed at', () => {
      render(<Dashboard view="tree" held={small} />);
      fireEvent.mouseOver(others());
      expect(row('Hot wallet').classList.contains('hot')).toBe(true);
      expect(row('Paper wallet').classList.contains('hot')).toBe(true);
      expect(row('Savings').classList.contains('hot')).toBe(false);
    });

    it('is lit by one of them pointed at in the list, in the heatmap too', () => {
      render(<Dashboard view="tree" held={small} />);
      fireEvent.mouseOver(row('Paper wallet'));
      expect(others().classList.contains('hot')).toBe(true);
      expect(document.querySelector('.allocation .tm-tip li.on')?.textContent).toMatch(/^ETH Paper wallet/);
      fireEvent.click(screen.getByRole('button', { name: 'Heatmap' }));
      fireEvent.mouseOver(row('Hot wallet'));
      expect(others().classList.contains('hot')).toBe(true);
    });
  });
});
