import React, { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import AssetsDashboard from './index';
import type Props from '../Props';
import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import UserData from '../../domain/UserData';
import PriceService from '../../services/PriceService';
import type { CurrencyPick } from '../../domain/currencyKind';
import type { BalanceHistory, HistoryPoint } from '../../history/balanceHistory';
import { USD } from '../../ui/money';

const DAY = 24 * 60 * 60_000;

// $10 000 now: 0.1 BTC ($5 000) and 4 000 EUR ($5 000 at $1.25)
const assets = [
  new AssetDTO('a', 'BTC', '0.1', 'Bitcoin', 8, AssetType.crypto),
  new AssetDTO('b', 'EUR', '4000', 'Savings', 2, AssetType.fiat),
];
const store = (() => { const status = {}; return { current: () => status, subscribe: () => () => undefined }; })();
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

function Dashboard({ history = year, hidden = false, currency = USD, period = '24h', onChoose }: {
  history?: BalanceHistory | null; hidden?: boolean; currency?: CurrencyPick; period?: string; onChoose?: (p: string) => void;
}) {
  const [chosen, setChosen] = useState(period);
  return <AssetsDashboard props={{
    loaded: true, allAssets: assets, anyAssetExist: true, userData: new UserData(), userDataHolder: {},
    firstPageChartView: 'pie', hideAmounts: hidden, enabledCcxtIntegrations: new Set(),
    priceService: prices, pricePending: () => false,
    refresh: { store, assetScope: () => null, metaMaskScan: null },
    totalCurrency: currency, setTotalCurrency: () => undefined,
    totalHistory: history, changePeriod: chosen,
    setChangePeriod: (p: string) => { setChosen(p); onChoose?.(p); },
  } as unknown as Props} />;
}
beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() { /* never resized here */ } unobserve() { /* */ } disconnect() { /* */ } });
});
afterAll(() => { vi.unstubAllGlobals(); });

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
      '24 hours▲ 5.3%', '7 days▼ 16.7%', '30 daysno history yet', '3 monthsno history yet', '1 yearno history yet',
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

  it('shows the nearest period there is history for when the one chosen has none yet', () => {
    render(<Dashboard period="1y" />);
    expect(change().textContent).toContain('· 7d');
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
