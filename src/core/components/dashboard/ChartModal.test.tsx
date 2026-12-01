import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import ChartModal from './ChartModal';
import { LEAVE_MS } from './useLingeringHover';
import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import { assetSlices, chartData, classSlices, totalUsd, type Valued } from '../../ui/portfolio';

const holding = (id: string, code: string, amount: string, usd: number, source: string,
                 kind: 'fiat' | 'crypto' = 'fiat'): Valued => ({
  asset: new AssetDTO(id, code, amount, `${code} ${source}`, 2, kind === 'fiat' ? AssetType.fiat : AssetType.crypto),
  id, code, kind, usd, manual: false, color: '#2a5', sym: '$', scale: 2, unitUsd: usd / Number(amount),
  priced: true, pending: false,
  source: { key: source.toLowerCase(), label: source, mark: '', tint: '', icon: null } as unknown as Valued['source'],
});

const open = (valued: Valued[], chart: 'donut' | 'tree') => {
  const total = totalUsd(valued);
  const classes = classSlices(valued, total);
  const data = chartData(valued, assetSlices(valued, total), classes, total);
  return render(
    <ChartModal valued={valued} total={total} colorMap={{}} classes={classes} typeSegs={data.typeSegs}
                curSegs={data.curSegs} leafSegs={data.leafSegs} chart={chart} hidden={false} onClose={vi.fn()} />,
  );
};
const listTitle = (container: HTMLElement) => container.querySelector('.fs-d-name')?.textContent;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('ChartModal treemap', () => {
  // two holdings of one currency: the treemap draws each as its own tile
  const valued = [holding('a', 'USD', '700', 700, 'Cash'), holding('b', 'USD', '300', 300, 'Bank')];

  it('draws a tile per holding, not per currency', () => {
    const { container } = open(valued, 'tree');
    expect(container.querySelectorAll('.fs-tm .tm-cell:not(.tm-probe)')).toHaveLength(2);
  });

  it('lists the hovered holding, and the whole portfolio again once the pointer leaves the treemap', () => {
    const { container } = open(valued, 'tree');
    expect(screen.getByText('Total portfolio')).toBeTruthy();
    const bank = container.querySelector('.fs-tm [title*="Bank"]') as HTMLElement;
    fireEvent.mouseEnter(bank);
    expect(screen.queryByText('Total portfolio')).toBeNull();
    // the panel is titled with the holding, and lists only it
    expect(listTitle(container)).toBe('USD Bank');
    expect(container.querySelectorAll('.fs-d-row')).toHaveLength(1);
    expect(screen.queryByText('USD Cash')).toBeNull();
    // the pointer moving on to the next tile lists that one, never the whole portfolio in between
    const cash = container.querySelector('.fs-tm [title*="Cash"]') as HTMLElement;
    fireEvent.mouseOut(bank, { relatedTarget: cash });
    expect(listTitle(container)).toBe('USD Cash');
    // leaving the treemap lists the whole portfolio again, a moment later
    fireEvent.mouseOut(cash, { relatedTarget: document.body });
    act(() => { vi.advanceTimersByTime(LEAVE_MS); });
    expect(listTitle(container)).toBe('Total portfolio');
  });
});

describe('ChartModal donut', () => {
  // fiat first, currencies by value, holdings by value: USD Cash, USD Bank, EUR Bank, then BTC
  const valued = [
    holding('b', 'USD', '300', 300, 'Bank'), holding('btc', 'BTC', '0.01', 1000, 'Binance', 'crypto'),
    holding('a', 'USD', '700', 700, 'Cash'), holding('e', 'EUR', '200', 200, 'Bank'),
  ];
  const arcs = (container: HTMLElement) => [...container.querySelectorAll('.fs__chart path.arc')] as HTMLElement[];

  it("is the dashboard's donut: the same rings, in the dashboard's order", () => {
    const { container } = open(valued, 'donut');
    expect(container.querySelector('.fs__sub')?.textContent).toBe('Type → Currency → Holding — hover any slice for detail');
    // holdings (4), currencies (3), types (2); outer ring first
    expect(arcs(container)).toHaveLength(9);
    expect(container.querySelector('.fs__chart .donut__c-sub')?.textContent).toBe('4 holdings');
    fireEvent.mouseEnter(arcs(container)[0]);
    expect(listTitle(container)).toBe('USD Cash');
  });

  it('names only the rings the donut draws', () => {
    // two holdings of one currency: the holdings' ring alone
    const { container } = open([holding('a', 'USD', '700', 700, 'Cash'), holding('b', 'USD', '300', 300, 'Bank')], 'donut');
    expect(container.querySelector('.fs__sub')?.textContent).toBe('Holding — hover any slice for detail');
  });

  it('lists what the hovered slice holds, and the whole portfolio once the pointer leaves the slice', () => {
    const { container } = open(valued, 'donut');
    const svg = container.querySelector('.fs__chart svg') as Element;
    const [, bank, , , usd, , , fiat] = arcs(container);
    fireEvent.mouseEnter(bank);
    expect(listTitle(container)).toBe('USD Bank');
    expect(container.querySelectorAll('.fs-d-row')).toHaveLength(1);
    // across the gap between two rings the list goes on to the next slice, not the total in between
    fireEvent.mouseOut(bank, { relatedTarget: svg });
    act(() => { vi.advanceTimersByTime(LEAVE_MS / 2); });
    expect(listTitle(container)).toBe('USD Bank');
    fireEvent.mouseOut(svg, { relatedTarget: usd });
    act(() => { vi.advanceTimersByTime(LEAVE_MS); });
    expect(listTitle(container)).toBe('USD');
    expect(container.querySelectorAll('.fs-d-row')).toHaveLength(2);
    fireEvent.mouseOut(usd, { relatedTarget: fiat });
    expect(listTitle(container)).toBe('Fiat');
    expect(container.querySelectorAll('.fs-d-row')).toHaveLength(3);
    // the centre says what the pointer is on
    expect(container.querySelector('.fs__chart .donut__c-label')?.textContent).toBe('Type');
    // leaving the slice, even for the hole or the corners of the chart, goes back to the total
    fireEvent.mouseOut(fiat, { relatedTarget: svg });
    act(() => { vi.advanceTimersByTime(LEAVE_MS); });
    expect(listTitle(container)).toBe('Total portfolio');
    expect(container.querySelector('.fs__chart .donut__c-label')?.textContent).toBe('Total');
  });
});
