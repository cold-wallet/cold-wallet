import React, { useState } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import AssetsDashboard from './index';
import type Props from '../Props';
import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import UserData from '../../domain/UserData';
import PriceService from '../../services/PriceService';
import type { CurrencyPick } from '../../domain/currencyKind';
import type { BalanceHistory, HistoryPoint } from '../../history/balanceHistory';
import { USD, usdMoney } from '../../ui/money';
import { CHANGE_WAIT_MS, type Rung, RUNGS } from '../../history/totalChange';
import TotalChange from '../dashboard/TotalChange';
import { back, depth, settled, startOver } from '../../utils/backTestKit';

const DAY = 24 * 60 * 60_000;
const rung = (key: string) => RUNGS.find((r) => r.key === key) as Rung;
/** a point the change is counted from, where only its sums matter */
const NO_POINT = { at: 0, amounts: new Map<string, number>(), prices: new Map<string, number>(), sources: [], complete: true };

// $10 000 now: 0.1 BTC ($5 000) and 4 000 EUR ($5 000 at $1.25)
const assets = [
  new AssetDTO('a', 'BTC', '0.1', 'Bitcoin', 8, AssetType.crypto),
  new AssetDTO('b', 'EUR', '4000', 'Savings', 2, AssetType.fiat),
];
const idle = {};
const storeOf = (status: object) => ({ current: () => status, subscribe: () => () => undefined });
const store = storeOf(idle);
// Binance loading its balances: for the first time, and again a minute later (the refresh button spins both times)
const binance = (lastSuccessAt: number) => storeOf({ 'binance/spot': { running: 1, loud: false, lastAttemptAt: 1, lastAttemptManual: false, lastSuccessAt, failures: 0, error: null } });
const loading = binance(0);
const polling = binance(1);
const prices = new PriceService({ BTCUSDT: '50000' }, [], {}, {}, { USD: 1, EUR: 1.25 });

const point = (ago: number, btc: number, eur = 1.25): HistoryPoint => ({
  at: Date.now() - ago, complete: true, sources: ['manual'],
  amounts: new Map([['a', 0.1], ['b', 4000]]),
  prices: new Map([['crypto:BTC', btc], ['fiat:EUR', eur]]),
});
// a day ago: $9 500 (BTC at 45 000); a week ago: $12 000 (BTC at 60 000, the euro at 1.5)
const year: BalanceHistory = {
  balances: new Map([
    ['a', { currency: 'BTC', name: 'Bitcoin', kind: 'crypto', source: 'manual' }],
    ['b', { currency: 'EUR', name: 'Savings', kind: 'fiat', source: 'manual' }],
  ]),
  points: [point(7 * DAY, 60_000, 1.5), point(DAY, 45_000)],
};

function Dashboard({ history = year, hidden = false, currency = USD, period = '24h', onChoose, held = assets, syncing = false, status = store, priceService = prices, scopesOf }: {
  history?: BalanceHistory | null; hidden?: boolean; currency?: CurrencyPick; period?: string; onChoose?: (p: string) => void;
  held?: AssetDTO[]; syncing?: boolean; status?: ReturnType<typeof storeOf>; priceService?: PriceService; scopesOf?: (source: string) => string[] | undefined;
}) {
  const [chosen, setChosen] = useState(period);
  return <AssetsDashboard props={{
    loaded: true, allAssets: held, anyAssetExist: true, userData: new UserData(), userDataHolder: {},
    firstPageChartView: 'pie', hideAmounts: hidden,
    priceService, pricePending: () => false,
    syncing, refresh: { store: status, assetScope: () => null, metaMaskScan: null, scopesOf },
    totalCurrency: currency, setTotalCurrency: () => undefined,
    totalHistory: history, changePeriod: chosen,
    setChangePeriod: (p: string) => { setChosen(p); onChoose?.(p); },
  } as unknown as Props} />;
}
// (cards with room: the change beside the total, its sum in full)
beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() { /* never resized here */ } unobserve() { /* */ } disconnect() { /* */ } });
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(1000);
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const change = () => document.querySelector('.kpi__delta') as HTMLElement;
const menu = () => screen.getByRole('menu', { name: 'Change over' });
const item = (label: string) => within(menu()).getAllByRole('menuitemradio').find((b) => b.textContent?.startsWith(label)) as HTMLElement;

describe('the change of the total', () => {
  it('shows the sum and the % since the day before, beside the total', () => {
    render(<Dashboard />);
    expect(change().textContent).toBe('+$500.00▲ 5.3% · 24h');
    expect(change().className).toContain('kpi__delta--up');
  });

  it('opens a menu of the periods, and shows the one chosen there', () => {
    const onChoose = vi.fn();
    render(<Dashboard onChoose={onChoose} />);
    fireEvent.click(change());
    expect(within(menu()).getAllByRole('menuitemradio').map((b) => b.textContent)).toEqual([
      '24 hours+$500.00▲ 5.3%', '7 days−$2,000.00▼ 16.7%', '30 daysno history yet', '3 monthsno history yet', '1 yearno history yet',
    ]);
    expect(item('24 hours').getAttribute('aria-checked')).toBe('true');
    expect((item('30 days') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(item('7 days'));
    expect(onChoose).toHaveBeenCalledWith('7d');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(change().textContent).toBe('−$2,000.00▼ 16.7% · 7d');
    expect(change().className).toContain('kpi__delta--down');
  });

  it('closes its menu with Escape, giving the focus back', () => {
    render(<Dashboard />);
    fireEvent.click(change());
    expect(document.activeElement).toBe(item('24 hours'));
    fireEvent.keyDown(menu(), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(item('7 days'));
    fireEvent.keyDown(menu(), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(change());
  });

  it('closes its menu on Back, not the page: the focus back on it', async () => {
    try {
      render(<Dashboard />);
      fireEvent.click(change());
      await settled();
      expect(depth()).toBe(1);
      await back();
      expect(screen.queryByRole('menu')).toBeNull();
      expect(document.activeElement).toBe(change());
      expect(depth()).toBe(0);
    } finally {
      await startOver();
    }
  });

  it('is in the currency the sums are shown in, at its rate of then', () => {
    const { unmount } = render(<Dashboard currency={{ code: 'EUR', kind: 'fiat' }} />);
    // €8 000 now, against €7 600 a day ago
    expect(change().textContent).toBe('+€400.00▲ 5.3% · 24h');
    unmount();
    // a week ago: $12 000 at $1.5, €8 000 as now
    render(<Dashboard currency={{ code: 'EUR', kind: 'fiat' }} period="7d" />);
    expect(change().textContent).toBe('€0.000.0% · 7d');
    expect(change().className).toContain('kpi__delta--flat');
  });

  it('shows a change of less than a cent as none, and one too little for a decimal of % as "<0.1%"', () => {
    const day = (btc: number): BalanceHistory => ({ ...year, points: [point(DAY, btc)] });
    // $9 999.996 a day ago: "<$0.01" up is none, in grey
    const { unmount } = render(<Dashboard history={day(49_999.96)} />);
    expect(change().textContent).toBe('$0.000.0% · 24h');
    expect(change().className).toContain('kpi__delta--flat');
    fireEvent.click(change());
    expect(item('24 hours').textContent).toBe('24 hours0.0%');
    unmount();
    // $9 997 a day ago: up $3, 0.03%
    render(<Dashboard history={day(49_970)} />);
    expect(change().textContent).toBe('+$3.00▲ <0.1% · 24h');
    expect(change().className).toContain('kpi__delta--up');
  });

  it('keeps the % of a total of cents, whose sum is too little to show: "<$0.01", "▲ 6.1%"', () => {
    const c = { period: '24h' as const, rung: rung('24h'), since: Date.now() - DAY, point: NO_POINT, change: 0.003, pct: 6.1, without: [] };
    render(<TotalChange changes={[c]} shown={c} onChoose={() => undefined} fmt={usdMoney.fmt} />);
    expect(change().textContent).toBe('<$0.01▲ 6.1% · 24h');
    expect(change().className).toContain('kpi__delta--up');
  });

  it('calls MetaMask\'s address MetaMask in its tooltip and in that of the refresh button, as the list does', () => {
    const address = '0x00000000000000000000000000000000000000ab';
    const usdc = Object.assign(new AssetDTO(`metamask USDC Polygon ${address}`, 'BTC', '0.1', `USDC Polygon ${address}`, 8,
      AssetType.crypto, false, false, false, false, null, true), { address });
    // (the history had it before: a point long ago, too old to be counted from)
    const missing: BalanceHistory = { ...year, points: [{ ...point(1000 * DAY, 45_000), sources: ['manual', `address:${address}`] },
      { ...point(DAY, 45_000), complete: false }] };
    const failed = storeOf({ [`address:${address}/${usdc.id}`]: { running: 0, loud: false, lastAttemptAt: Date.now(), lastAttemptManual: true,
      lastSuccessAt: 1, failures: 1, error: { at: Date.now(), message: 'The network did not answer', kind: 'retry' } } });
    render(<Dashboard history={missing} held={[...assets, usdc]} status={failed} />);
    expect(change().title).toMatch(/, without MetaMask \(not loaded then\)/);
    expect(screen.getByRole('button', { name: 'Refresh all' }).title).toMatch(/\nMetaMask · USDC on Polygon failed: The network did not answer/);
  });

  it('tells MetaMask\'s addresses apart in the tooltip of its own button', () => {
    const [a, b] = ['ab', 'cd'].map((end) => '0x' + end.padStart(40, '0'));
    const usdc = [a, b].map((address) => Object.assign(new AssetDTO(`metamask USDC Polygon ${address}`, 'BTC', '0.1', `USDC Polygon ${address}`, 8,
      AssetType.crypto, false, false, false, false, null, true), { address }));
    const failed = { running: 0, loud: false, lastAttemptAt: Date.now(), lastAttemptManual: true, lastSuccessAt: 0, failures: 1,
      error: { at: Date.now(), message: 'The network did not answer', kind: 'retry' } };
    const status = storeOf(Object.fromEntries(usdc.map((x) => [`address:${x.address}/${x.id}`, failed])));
    render(<Dashboard held={[...assets, ...usdc]} status={status} scopesOf={(k) => (k === 'metamask' ? [a, b].map((x) => `address:${x}`) : undefined)} />);
    const lines = screen.getByRole('button', { name: 'Refresh MetaMask' }).title.split('\n');
    expect(lines.filter((l) => l.includes('failed')).map((l) => l.split(' failed')[0]))
      .toEqual(['0x0000…00ab · USDC on Polygon', '0x0000…00cd · USDC on Polygon']);
  });

  it('names, in its tooltip only, a source it leaves out (not loaded then)', () => {
    const c = { period: '24h' as const, rung: rung('24h'), since: Date.now() - DAY, point: NO_POINT, change: 500, pct: 5.3, without: ['binance'] };
    render(<TotalChange changes={[c]} shown={c} onChoose={() => undefined} fmt={usdMoney.fmt} sourceNames={(keys) => keys.map((k) => (k === 'binance' ? 'Binance' : k))} />);
    expect(change().title).toMatch(/, without Binance \(not loaded then\): choose the period$/);
    expect(change().textContent).toBe('+$500.00▲ 5.3% · 24h');
    fireEvent.click(change());
    expect(screen.getByRole('menuitemradio', { checked: true }).title).toMatch(/, without Binance \(not loaded then\)$/);
  });

  it('shortens its sum where it has no room for it in full, and in the menu when it is long', () => {
    const c = { period: '1y' as const, rung: rung('1y'), since: Date.now() - 365 * DAY, point: NO_POINT, change: 19_888_039_740_997, pct: 25.2, without: [] };
    render(<TotalChange short changes={[c]} shown={c} onChoose={() => undefined} fmt={(n) => '₫' + n.toLocaleString('en-US')} />);
    expect(change().textContent).toBe('+₫19.9T▲ 25.2% · 1y');
    expect(change().querySelector('b')?.dataset.full).toBe('+₫19,888,039,740,997');
    expect(change().getAttribute('aria-label')).toContain('₫19,888,039,740,997');
    fireEvent.click(change());
    expect(item('1 year').textContent).toBe('1 year+₫19.9T▲ 25.2%');
  });

  // in MetaMask: 0.01 BTC ($500 now, $450 a day ago), and 1 000 SCAM, worth $300 a day ago
  const mm = [false, false, false, false, null, true] as const;
  const mmBtc = new AssetDTO('mb', 'BTC', '0.01', 'Bitcoin', 8, AssetType.crypto, ...mm);
  const token = new AssetDTO('m', 'SCAM', '1000', 'Scam', 8, AssetType.crypto, ...mm);
  const withToken: BalanceHistory = {
    balances: new Map([...year.balances,
      ['mb', { currency: 'BTC', name: 'Bitcoin', kind: 'crypto', source: 'metamask' }],
      ['m', { currency: 'SCAM', name: 'Scam', kind: 'crypto', source: 'metamask' }]]),
    points: [{ ...point(DAY, 45_000), sources: ['manual', 'metamask'],
      amounts: new Map([['a', 0.1], ['b', 4000], ['mb', 0.01], ['m', 1000]]),
      prices: new Map([['crypto:BTC', 45_000], ['fiat:EUR', 1.25], ['crypto:SCAM', 0.3]]) }],
  };

  it('leaves out a MetaMask token hidden for having no price now, rather than counting it as sold', () => {
    render(<Dashboard held={[...assets, mmBtc, token]} history={withToken} />);
    // $10 500 now against $9 950 (not $10 250, as if the token had been sold)
    expect(change().textContent).toBe('+$550.00▲ 5.5% · 24h');
  });

  it('counts the loss of a MetaMask token worth a fraction of a cent now, hidden as dust', () => {
    // SCAM at $0.000001: $0.001 now
    const crashed = new PriceService({ BTCUSDT: '50000', SCAMUSDT: '0.000001' }, [], {}, {}, { USD: 1, EUR: 1.25 });
    render(<Dashboard held={[...assets, mmBtc, token]} history={withToken} priceService={crashed} />);
    // $10 500 now against $10 250
    expect(change().textContent).toBe('+$250.00▲ 2.4% · 24h');
  });

  it('shortens a long sum in the menu where there is no %, too', () => {
    // (a wallet in debt a year ago: no % of it)
    const c = { period: '1y' as const, rung: rung('1y'), since: Date.now() - 365 * DAY, point: NO_POINT, change: 19_888_039_740_997, pct: null, without: [] };
    render(<TotalChange changes={[c]} shown={c} onChoose={() => undefined} fmt={(n) => '₫' + n.toLocaleString('en-US')} />);
    fireEvent.click(change());
    expect(item('1 year').textContent).toBe('1 year▲ +₫19.9T');
  });

  it('keeps the focus when choosing a period moves the change from beside the total to under it', () => {
    const c = { period: '24h' as const, rung: rung('24h'), since: Date.now() - DAY, point: NO_POINT, change: 500, pct: 5.3, without: [] };
    const one = (line: boolean) => <TotalChange line={line} changes={[c]} shown={c} onChoose={() => undefined} fmt={usdMoney.fmt} />;
    // (two places, as on the dashboard: beside the total and under it)
    const Card = ({ line }: { line: boolean }) => <div><div className="top">{!line && one(false)}</div>{line && one(true)}</div>;
    const { rerender } = render(<Card line={false} />);
    change().focus();
    rerender(<Card line />);
    expect(change().closest('.kpi__delta-box--line')).toBeTruthy();
    expect(document.activeElement).toBe(change());
    // and not one that comes later, with the focus elsewhere
    (document.activeElement as HTMLElement).blur();
    rerender(<Card line={false} />);
    expect(document.activeElement).toBe(document.body);
  });

  it('shows dots for its sum while a source or a price is still loading, and opens nothing then', () => {
    // (a source not in yet would read as all of it spent)
    const { rerender } = render(<Dashboard syncing />);
    expect(change().querySelector('.pending')).toBeTruthy();
    expect(change().textContent).toBe('24h');
    expect(change().getAttribute('aria-label')).toBe('Change in 24 hours: updating');
    change().focus();
    fireEvent.click(change());
    expect(screen.queryByRole('menu')).toBeNull();
    // the same while a source loads for the first time
    rerender(<Dashboard status={loading} />);
    expect(change().querySelector('.pending')).toBeTruthy();
    // all loaded: the change, the focus still on it
    rerender(<Dashboard />);
    expect(change().textContent).toBe('+$500.00▲ 5.3% · 24h');
    expect(document.activeElement).toBe(change());
  });

  it('shows the change as it stands when the first load takes longer than a few seconds, and no dots after it', () => {
    // (a slow price source keeps the sync going for up to a minute)
    vi.useFakeTimers();
    try {
      const { rerender } = render(<Dashboard syncing />);
      act(() => { vi.advanceTimersByTime(CHANGE_WAIT_MS - 1); });
      expect(change().querySelector('.pending')).toBeTruthy();
      act(() => { vi.advanceTimersByTime(1); });
      expect(change().textContent).toBe('+$500.00▲ 5.3% · 24h');
      // all in; later a source loads for the first time (switched on), or a token found waits for its price
      rerender(<Dashboard />);
      rerender(<Dashboard status={loading} />);
      expect(change().textContent).toBe('+$500.00▲ 5.3% · 24h');
    } finally {
      vi.useRealTimers();
    }
  });

  it('no dots after the first load, even one that was over at once', () => {
    const { rerender } = render(<Dashboard />);
    rerender(<Dashboard syncing />);
    expect(change().textContent).toBe('+$500.00▲ 5.3% · 24h');
  });

  it('counts what the list shows once it has waited a few seconds: a source not in it yet as gone', () => {
    // 1 ETH on Binance, $3 000 a day ago, not in the list yet
    const withBinance = (p: HistoryPoint): HistoryPoint => ({
      ...p, sources: ['manual', 'binance'],
      amounts: new Map([...p.amounts, ['c', 1]]), prices: new Map([...p.prices, ['crypto:ETH', 3_000]]),
    });
    const both: BalanceHistory = {
      balances: new Map([...year.balances, ['c', { currency: 'ETH', name: 'Spot', kind: 'crypto', source: 'binance' }]]),
      points: year.points.map(withBinance),
    };
    vi.useFakeTimers();
    try {
      const { rerender } = render(<Dashboard history={both} syncing />);
      act(() => { vi.advanceTimersByTime(CHANGE_WAIT_MS); });
      // $10 000 against $12 500
      expect(change().textContent).toBe('−$2,500.00▼ 20.0% · 24h');
      // its 1 ETH in, at $3 000 as then
      const eth = new AssetDTO('c', 'ETH', '1', 'Spot', 8, AssetType.crypto, true);
      const ethPrices = new PriceService({ BTCUSDT: '50000', ETHUSDT: '3000' }, [], {}, {}, { USD: 1, EUR: 1.25 });
      rerender(<Dashboard history={both} held={[...assets, eth]} priceService={ethPrices} />);
      expect(change().textContent).toBe('+$500.00▲ 4.0% · 24h');
    } finally {
      vi.useRealTimers();
    }
  });

  it('stays while a source that has loaded loads again (every minute): its balances stay on screen', () => {
    render(<Dashboard status={polling} />);
    expect(change().textContent).toBe('+$500.00▲ 5.3% · 24h');
  });

  it('closes its menu when it turns to dots, giving the focus back', () => {
    const c = { period: '24h' as const, rung: rung('24h'), since: Date.now() - DAY, point: NO_POINT, change: 500, pct: 5.3, without: [] };
    const one = (pending: boolean) => <TotalChange changes={[c]} shown={c} pending={pending} onChoose={() => undefined} fmt={usdMoney.fmt} />;
    const { rerender } = render(one(false));
    fireEvent.click(change());
    expect(document.activeElement).toBe(item('24 hours'));
    rerender(one(true));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(change());
  });

  it('keeps its menu open when balances start coming in after the first load', () => {
    const { rerender } = render(<Dashboard />);
    fireEvent.click(change());
    expect(document.activeElement).toBe(item('24 hours'));
    rerender(<Dashboard status={loading} />);
    expect(screen.queryByRole('menu')).toBeTruthy();
    expect(document.activeElement).toBe(item('24 hours'));
  });

  it('shows the nearest period there is history for when the one chosen has none yet', () => {
    render(<Dashboard period="1y" />);
    expect(change().textContent).toContain('· 7d');
  });

  it('says what the change is over where the history is shorter than the period', () => {
    // a wallet first opened 3 days ago, and 12: 7 days stands for 3, 30 days for 2 weeks
    const short: BalanceHistory = { ...year, points: [point(12 * DAY, 60_000, 1.5), point(3 * DAY, 45_000), point(DAY, 45_000)] };
    render(<Dashboard history={short} period="7d" />);
    expect(change().textContent).toBe('+$500.00▲ 5.3% · 3d');
    expect(change().getAttribute('aria-label')).toBe('Up $500.00, 5.3% in 3 days: choose the period');
    fireEvent.click(change());
    expect(within(menu()).getAllByRole('menuitemradio').map((b) => b.textContent)).toEqual([
      '24 hours+$500.00▲ 5.3%', '3 days+$500.00▲ 5.3%', '2 weeks−$2,000.00▼ 16.7%', '3 monthsno history yet', '1 yearno history yet',
    ]);
    expect(item('3 days').getAttribute('aria-checked')).toBe('true');
    fireEvent.click(item('2 weeks'));
    expect(change().textContent).toBe('−$2,000.00▼ 16.7% · 2w');
  });

  it('is hidden with the amounts, and missing without a history: the label is back then', () => {
    const { unmount } = render(<Dashboard hidden />);
    expect(change()).toBeNull();
    unmount();
    render(<Dashboard history={null} />);
    expect(change()).toBeNull();
    expect(screen.getByText('Total balance')).toBeTruthy();
  });
});

describe('the Fiat / Crypto cards', () => {
  it('say what they have to say after their label too, for a screen too short for their legend line', () => {
    // (shown there by the CSS of a phone on its side, see design.css)
    const unpriced = new AssetDTO('x', 'XYZ', '5', 'Unknown coin', 8, AssetType.crypto);
    render(<Dashboard held={[...assets, unpriced]} />);
    const note = document.querySelector('.statcard:nth-child(2) .kpi__lbl-note') as HTMLElement;
    expect(note.textContent).toBe(' · 1 not counted');
    expect(note.title).toBe('1 holding not counted: no price');
    // (measured by its name alone, see useKpiLabels)
    expect((note.parentElement as HTMLElement).dataset.full).toBe('Crypto');
    expect(document.querySelector('.statcard:nth-child(1) .kpi__lbl-note')).toBeNull();
  });
});
