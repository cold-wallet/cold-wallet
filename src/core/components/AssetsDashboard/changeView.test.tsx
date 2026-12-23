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

function Dashboard({ history = week, hidden = false, period = '24h', onChoose, held = assets, view = 'change', ps = prices, syncing = false, currency = USD, grows = false }: {
  history?: BalanceHistory | null; hidden?: boolean; period?: string; onChoose?: (p: string) => void; held?: AssetDTO[]; view?: string;
  ps?: PriceService; syncing?: boolean; currency?: CurrencyPick; grows?: boolean;
}) {
  const [chosen, setChosen] = useState(period);
  const [shown, setShown] = useState(view);
  return <AssetsDashboard props={{
    loaded: true, allAssets: held, anyAssetExist: true, userData: new UserData(), userDataHolder: {},
    firstPageChartView: shown, setFirstPageChartView: setShown, hideAmounts: hidden,
    priceService: ps, pricePending: () => syncing,
    syncing, refresh: { store, assetScope: () => null, metaMaskScan: null },
    totalCurrency: currency, setTotalCurrency: () => undefined,
    totalHistory: history, historyGrows: grows, changePeriod: '24h', setChangePeriod: () => undefined,
    allocationPeriod: chosen, setAllocationPeriod: (p: string) => { setChosen(p); onChoose?.(p); },
  } as unknown as Props} />;
}
beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() { /* never resized here */ } unobserve() { /* */ } disconnect() { /* */ } });
});
afterAll(() => vi.unstubAllGlobals());

const tile = (name: string) => [...document.querySelectorAll<HTMLElement>('.allocation .tm-cell:not(.tm-probe)')]
  .find((t) => (t.getAttribute('aria-label') ?? '').startsWith(name)) as HTMLElement;
/** the heatmap is the view shown */
const heatmapOn = (c: HTMLElement = document.body) => !!within(c).queryByRole('button', { name: 'Heatmap' })?.classList.contains('on');
/** the view's own choice, where it has one (not the copy only measured) */
const choice = (c: HTMLElement = document.querySelector('.allocation') as HTMLElement) => c.querySelector<HTMLElement>('.choice:not(.choice--ghost)');
/** the period its button says */
const shown = (c?: HTMLElement) => choice(c)?.querySelector('.choice__label > .on')?.textContent;
/** the heatmap's periods, its menu opened: each as it says it, and whether it can be chosen */
const periods = (c?: HTMLElement) => {
  const at = choice(c) as HTMLElement;
  if (!within(at).queryByRole('menu', { name: 'Heatmap over' })) fireEvent.click(within(at).getByRole('button', { expanded: false }));
  return within(within(at).getByRole('menu', { name: 'Heatmap over' })).getAllByRole('menuitemradio') as HTMLButtonElement[];
};
const said = (b: HTMLButtonElement) => (b.firstChild?.textContent ?? '') + (b.disabled ? ' (none)' : '');
const GAIN = 'rgb(52, 211, 154)', LOSS = 'rgb(239, 94, 107)', NONE = 'rgb(27, 38, 34)';

describe('the change view', () => {
  it('colors each holding by its change over the period, and says it', () => {
    render(<Dashboard />);
    // BTC up $500, the biggest change: the full green; the euro as it was: none
    expect(tile('Bitcoin').getAttribute('aria-label')).toBe('Bitcoin · Cash / Manual · 0.1 BTC · +$500 · +11.1% over 24 hours');
    expect(tile('Bitcoin').style.background).toBe(GAIN);
    expect(tile('Savings').getAttribute('aria-label')).toBe('Savings · Cash / Manual · 4,000 EUR · $0.00 · 0.0% over 24 hours');
    expect(tile('Savings').style.background).toBe(NONE);
  });

  it('says beside a tile pointed at or tapped its source and how much of its currency it holds, with its change', () => {
    render(<Dashboard />);
    fireEvent.mouseEnter(tile('Bitcoin'));
    expect([...document.querySelectorAll('.allocation .tm-tip > *')].map((e) => e.textContent))
      .toEqual(['Bitcoin · Cash / Manual', '0.1\u00A0BTC · +$500 · +11.1% over 24 hours']);
  });

  it('has the periods to choose from, those without history yet not', () => {
    const onChoose = vi.fn();
    render(<Dashboard onChoose={onChoose} />);
    expect(shown()).toBe('24h');
    // (its button named with what it chooses, and with what it says)
    expect(screen.getByRole('button', { name: 'Heatmap over: 24h' })).toBeInTheDocument();
    expect(periods().map(said)).toEqual(['24 hours', '7 days', '30 days (none)', '3 months (none)', '1 year (none)']);
    expect(periods()[2].textContent).toContain('no history yet');
    expect(periods()[0].getAttribute('aria-checked')).toBe('true');
    fireEvent.click(periods()[1]);
    expect(onChoose).toHaveBeenCalledWith('7d');
    // (chosen, the menu goes)
    expect(screen.queryByRole('menu')).toBeNull();
    expect(shown()).toBe('7d');
    // from the keyboard, those that can't be chosen passed over
    periods();
    expect(document.activeElement?.firstChild?.textContent).toBe('7 days');
    fireEvent.keyDown(screen.getByRole('menu', { name: 'Heatmap over' }), { key: 'ArrowDown' });
    expect(document.activeElement?.firstChild?.textContent).toBe('24 hours');
    // both down $1 000 over the week: the biggest loss, the full red
    expect(tile('Bitcoin').getAttribute('aria-label')).toBe('Bitcoin · Cash / Manual · 0.1 BTC · −$1,000 · −16.7% over 7 days');
    expect(tile('Savings').style.background).toBe(LOSS);
  });

  it('shows the nearest period there is history for, and what it is over where the history is shorter', () => {
    render(<Dashboard period="1y" />);
    expect(shown()).toBe('7d');
    expect(periods().find((b) => b.getAttribute('aria-checked') === 'true')?.firstChild?.textContent).toBe('7 days');
    const three: BalanceHistory = { ...week, points: [point(3 * DAY, 60_000, 1.5)] };
    const { container } = render(<Dashboard history={three} period="7d" />);
    expect(shown(container.querySelector('.allocation') as HTMLElement)).toBe('3d');
  });

  it('says on each period what it is over before it is chosen, and still after another one is', () => {
    // 2 days of history: 7 days stands for 2
    const two: BalanceHistory = { ...week, points: [point(2 * DAY, 60_000, 1.5), point(DAY, 45_000)] };
    render(<Dashboard history={two} />);
    expect(periods().map((b) => b.firstChild?.textContent)).toEqual(['24 hours', '2 days', '30 days', '3 months', '1 year']);
    expect(periods()[1].title).toBe('Change over 2 days');
    fireEvent.click(periods()[1]);
    expect(shown()).toBe('2d');
    expect(periods().map((b) => b.firstChild?.textContent)).toEqual(['24 hours', '2 days', '30 days', '3 months', '1 year']);
    fireEvent.click(periods()[0]);
    expect(periods()[1].firstChild?.textContent).toBe('2 days');
  });

  it('counts a holding come since as a gain of all it is worth', () => {
    render(<Dashboard held={[...assets, new AssetDTO('c', 'ETH', '1', 'Ether', 8, AssetType.crypto)]} />);
    expect(tile('Ether').getAttribute('aria-label')).toBe('Ether · Cash / Manual · 1 ETH · new · +$2,000 over 24 hours');
    expect(tile('Ether').style.background).toBe(GAIN);
  });

  it('has its periods in the expanded view too, chosen for both', () => {
    const onChoose = vi.fn();
    render(<Dashboard onChoose={onChoose} />);
    fireEvent.click(screen.getByTitle('Full breakdown'));
    const dialog = screen.getByRole('dialog');
    expect(periods(dialog).map(said)).toEqual(['24 hours', '7 days', '30 days (none)', '3 months (none)', '1 year (none)']);
    fireEvent.click(periods(dialog)[1]);
    expect(onChoose).toHaveBeenCalledWith('7d');
    expect(dialog.querySelector('.fs__sub')?.textContent).toContain('change over 7 days');
    // the line under the title says the change of what the pointer is on, not its share
    const btc = [...dialog.querySelectorAll<HTMLElement>('.tm-cell:not(.tm-probe)')].find((t) => (t.getAttribute('aria-label') ?? '').startsWith('Bitcoin')) as HTMLElement;
    fireEvent.mouseEnter(btc);
    // (BTC: $60 000 a week ago, $50 000 now)
    expect(dialog.querySelector('.fs__focus')?.textContent).toMatch(/\$5,000\.00 · −\$1,000 · −16\.7% over 7 days$/);
    expect(dialog.querySelector('.fs__focus')?.textContent).not.toContain('50.00%');
    fireEvent.mouseLeave(btc);
    // (not in the treemap of the worth)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Treemap' }));
    expect(choice(dialog)).toBeNull();
  });

  it('can be turned to in the expanded view of the donut or the treemap', () => {
    for (const view of ['pie', 'tree']) {
      const { unmount } = render(<Dashboard view={view} />);
      fireEvent.click(screen.getByTitle('Full breakdown'));
      const dialog = screen.getByRole('dialog');
      expect(choice(dialog)).toBeNull();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Heatmap' }));
      expect(shown(dialog)).toBe('24h');
      expect(dialog.querySelector('.fs__sub')?.textContent).toContain('change over 24 hours');
      // (its button stays, on, as on the dashboard)
      expect(within(dialog).getByRole('button', { name: 'Heatmap' })).toHaveAttribute('aria-pressed', 'true');
      unmount();
    }
  });

  it('keeps its button among the views while it is shown, on, its period beside them', () => {
    render(<Dashboard view="tree" />);
    const views = () => [...document.querySelectorAll('.allocation .seg--views button')].map((b) => b.textContent);
    expect(views()).toEqual(['Heatmap', 'Treemap', 'Donut', 'History']);
    expect(choice()).toBeNull();
    const heatmap = screen.getByRole('button', { name: 'Heatmap' });
    heatmap.focus();
    fireEvent.click(heatmap);
    expect(views()).toEqual(['Heatmap', 'Treemap', 'Donut', 'History']);
    expect(heatmap).toHaveAttribute('aria-pressed', 'true');
    // (pressed from the keyboard, the focus stays on it)
    expect(document.activeElement).toBe(heatmap);
    expect(shown()).toBe('24h');
    fireEvent.click(screen.getByRole('button', { name: 'Donut' }));
    expect(views()).toEqual(['Heatmap', 'Treemap', 'Donut', 'History']);
    expect(choice()).toBeNull();
    // the views a group of their own, as in the expanded view
    expect(screen.getAllByRole('group', { name: 'View' })).toHaveLength(1);
  });

  it('has Expand where it is seen, in the order read: after the views on one line, before them on two', () => {
    // (jsdom lays nothing out: the head's layout given here, measured again as the view is switched)
    let mode: 'row' | 'two' = 'row';
    // (on two lines where one is too short)
    const width = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return mode === 'two' && this.classList.contains('panel-lg__head') && !(this.dataset.fit ?? '').startsWith('two') ? 1000 : 0;
    });
    try {
      render(<Dashboard />);
      const head = document.querySelector('.allocation .panel-lg__head') as HTMLElement;
      const order = () => [...head.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.textContent);
      const expand = screen.getByRole('button', { name: 'Expand' });
      expect(order()).toEqual(['Heatmap over: 24h', 'Heatmap', 'Treemap', 'Donut', 'History', 'Expand']);
      mode = 'two';
      fireEvent.click(screen.getByRole('button', { name: 'Heatmap' }));
      fireEvent.click(screen.getByRole('button', { name: 'Treemap' }));
      expect(head.dataset.fit).toBe('two');
      expect(order()).toEqual(['Expand', 'Heatmap', 'Treemap', 'Donut', 'History']);
      mode = 'row';
      fireEvent.click(screen.getByRole('button', { name: 'Donut' }));
      expect(order()).toEqual(['Heatmap', 'Treemap', 'Donut', 'History', 'Expand']);
      // the same button all the while, moved: the focus on it, or to come back to it, stays
      expect(screen.getByRole('button', { name: 'Expand' })).toBe(expand);
    } finally {
      width.mockRestore();
    }
  });

  it('in the expanded view on a phone, has Close beside the title, then the choice and the views, the choice\'s place kept in every view', () => {
    // (a phone: the head on lines of its own, see design.css)
    window.matchMedia = ((q: string) => ({ matches: q === '(max-width: 720px)', addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
    try {
      render(<Dashboard />);
      fireEvent.click(screen.getByRole('button', { name: 'Expand' }));
      const dialog = screen.getByRole('dialog');
      const head = dialog.querySelector('.fs__head') as HTMLElement;
      const order = () => [...head.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') || b.title || b.textContent);
      expect(order().slice(0, 4)).toEqual(['Close', 'Heatmap over: 24h', 'Heatmap', 'Treemap']);
      // in a view without a choice, its place is kept (as wide, not seen): the views don't move
      fireEvent.click(within(dialog).getByRole('button', { name: 'Treemap' }));
      expect(order().slice(0, 3)).toEqual(['Close', 'Heatmap', 'Treemap']);
      expect(head.querySelector('.fs__choice.fs__choice--none > .choice--ghost')).not.toBeNull();
    } finally {
      Reflect.deleteProperty(window, 'matchMedia');
    }
  });

  it('says only the % while amounts are hidden', () => {
    render(<Dashboard hidden />);
    expect(tile('Bitcoin').getAttribute('aria-label')).toBe('Bitcoin · Cash / Manual · +11.1% over 24 hours');
  });

  it('isn\'t offered without history a day old: the treemap in its place, the choice kept', () => {
    render(<Dashboard history={{ ...week, points: [] }} />);
    expect(screen.queryByRole('button', { name: 'Heatmap' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Treemap' }).className).toBe('on');
    expect(choice()).toBeNull();
    const tiles = [...document.querySelectorAll<HTMLElement>('.allocation .tm-cell:not(.tm-probe)')];
    expect(tiles.length).toBe(2);
    expect(tiles.some((t) => (t.getAttribute('aria-label') ?? '').includes(' over '))).toBe(false);
  });

  it('where the history grows here, is offered before it is a day old: says in its place when the change comes', () => {
    const wait = (at: HTMLElement = document.querySelector('.allocation') as HTMLElement) =>
      within(at).getByRole('status', { name: 'Heatmap: the history is too young' });
    const { unmount } = render(<Dashboard grows history={{ ...week, points: [] }} />);
    expect(heatmapOn()).toBe(true);
    expect([...wait().querySelectorAll('p')].map((l) => l.textContent)).toEqual([
      'The change shows once the history is 18 hours old.', 'A point is saved every 15 minutes while the wallet is open.']);
    expect(choice()).toBeNull();
    expect(document.querySelector('.allocation .treemap')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Expand/ }));
    const dialog = screen.getByRole('dialog');
    expect(heatmapOn(dialog)).toBe(true);
    expect(wait(dialog).textContent).toContain('18 hours old.');
    unmount();
    render(<Dashboard grows history={{ ...week, points: [point(3 * 60 * 60_000 + 60_000, 45_000)] }} />);
    expect(wait().textContent).toContain('The change appears in about 15 h.');
  });

  it('where the history grows here but reaches a day back, isn\'t offered while there is nothing to compare', () => {
    vi.useFakeTimers();
    try {
      render(<Dashboard grows ps={new PriceService({}, [], {}, {})} syncing />);
      act(() => { vi.advanceTimersByTime(CHANGE_WAIT_MS); });
      expect(screen.queryByRole('button', { name: 'Heatmap' })).toBeNull();
      expect(screen.getByRole('button', { name: 'Treemap' }).className).toBe('on');
    } finally {
      vi.useRealTimers();
    }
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
      expect(tile('Bitcoin').getAttribute('aria-label')).toContain('over 24 hours');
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
      expect(tile('Bitcoin').getAttribute('aria-label')).toContain('over 24 hours');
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
    const others = () => tile('Other crypto');

    it('names each of them on its tip while it is pointed at (no list beside the treemap names them)', () => {
      render(<Dashboard view="tree" held={small} />);
      fireEvent.mouseOver(others());
      const named = [...document.querySelectorAll('.allocation .tm-tip li')].map((l) => l.textContent);
      expect(named.some((n) => n?.startsWith('Hot wallet'))).toBe(true);
      expect(named.some((n) => n?.startsWith('Paper wallet'))).toBe(true);
    });
  });
});

describe('the list beside the chart', () => {
  const list = () => document.querySelector('.allocation .legend--holdings');
  const solo = () => !!document.querySelector('.allocation .chartwrap')?.classList.contains('chartwrap--solo');
  const views = () => within(document.querySelector('.allocation') as HTMLElement).getByRole('group', { name: 'View' });

  it('stands beside the donut only: the treemap and the heatmap say on their tiles what it would, and take its room', () => {
    render(<Dashboard view="tree" />);
    expect([list(), solo()]).toEqual([null, true]);
    fireEvent.click(within(views()).getByRole('button', { name: 'Heatmap' }));
    expect([list(), solo()]).toEqual([null, true]);
    fireEvent.click(within(views()).getByRole('button', { name: 'Donut' }));
    expect([list() === null, solo()]).toEqual([false, false]);
  });

  it('under 981px wide, from 900px and not on a phone on its side, has the donut ready for its labels beside it instead', () => {
    const labels = () => document.querySelector('.allocation .chartwrap > .dlabels .donut');
    const { unmount } = render(<Dashboard view="donut" />);
    expect(labels()).toBeNull();
    unmount();
    // (only this one: the file's own stubs stay)
    const own = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    Object.defineProperty(window, 'matchMedia', {
      configurable: true, writable: true,
      value: (q: string) => ({ matches: q === '(width >= 900px) and (max-width: 980px) and (height > 560px)', media: q }),
    });
    try {
      render(<Dashboard view="donut" />);
      // (jsdom measures nothing: the donut as it is without them, as where they don't fit)
      expect(labels()).not.toBeNull();
      expect(document.querySelector('.allocation .dlabels')?.classList.contains('dlabels--bare')).toBe(true);
    } finally {
      if (own) Object.defineProperty(window, 'matchMedia', own);
      else delete (window as { matchMedia?: unknown }).matchMedia;
    }
  });

  it('lights the holdings of a currency, or of a type, pointed at on the donut\'s inner rings', () => {
    const two = [...assets, new AssetDTO('c', 'BTC', '0.5', 'Cold storage', 8, AssetType.crypto)];
    render(<Dashboard view="donut" held={two} />);
    const lit = () => [...document.querySelectorAll<HTMLElement>('.allocation .legend__item.hot')].map((r) => r.querySelector('.legend__sub')?.textContent?.split(' ·')[0]).sort();
    // each arc of the rings in turn: the holdings each lights in the list
    const each = [...document.querySelectorAll<SVGPathElement>('.allocation .donut path.arc')].map((arc) => {
      fireEvent.mouseEnter(arc);
      const got = lit().join(', ');
      fireEvent.mouseLeave(arc);
      return got;
    });
    // every arc lights what it holds: one of the inner rings both bitcoin holdings
    expect(each.filter((g) => g === '')).toEqual([]);
    expect(each).toContain('Bitcoin, Cold storage');
  });
});

