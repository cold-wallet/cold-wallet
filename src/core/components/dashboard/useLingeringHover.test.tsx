import React, { useState } from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import DonutChart from './DonutChart';
import TreemapChart from './TreemapChart';
import useLingeringHover, { LEAVE_MS } from './useLingeringHover';
import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import { assetSlices, chartData, classSlices, totalUsd, type Valued } from '../../ui/portfolio';

const holding = (id: string, code: string, usd: number): Valued => ({
  asset: new AssetDTO(id, code, String(usd), `${code} ${id}`, 2, AssetType.fiat),
  id, code, kind: 'fiat', usd, manual: false, color: '#2a5', sym: '$', scale: 2, unitUsd: 1,
  priced: true, approx: false, pending: false,
  source: { key: 'cash', label: 'Cash', mark: '', tint: '', icon: null } as unknown as Valued['source'],
});
const valued = [holding('a', 'USD', 700), holding('b', 'EUR', 300)];
const total = totalUsd(valued);
const classes = classSlices(valued, total);
const data = chartData(valued, assetSlices(valued, total), classes, total);

/** the dashboard's wiring: one focus for the chart and its legend */
function Board({ view }: { view: 'donut' | 'tree' }) {
  const [hot, setHotNow] = useState<string | null>(null);
  const setHot = useLingeringHover(setHotNow);
  return (
    <>
      {view === 'donut'
        ? <DonutChart typeSegs={data.typeSegs} curSegs={data.curSegs} leafSegs={data.leafSegs} total={total}
                      hot={hot} setHot={setHot} count={2} hidden={false} />
        : <TreemapChart classes={classes} leafSegs={data.leafSegs} hot={hot} setHot={setHot} hidden={false} />}
      <div data-testid="legend-a" className={hot === 'hold:a' ? 'hot' : ''}
           onMouseEnter={() => setHot('hold:a')} onMouseLeave={() => setHot(null)} />
    </>
  );
}
const arcOf = (container: HTMLElement) => container.querySelector('path.arc') as Element; // hold:a, outer ring first

describe('useLingeringHover', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('clears the focus a moment after the pointer leaves; a slice entered meanwhile keeps it', () => {
    const { container } = render(<Board view="donut" />);
    const [a, b] = [...container.querySelectorAll('path.arc')];
    fireEvent.mouseEnter(a);
    fireEvent.mouseOut(a, { relatedTarget: container });
    act(() => { vi.advanceTimersByTime(LEAVE_MS / 2); });
    expect(a.getAttribute('class')).toContain('hot');
    fireEvent.mouseOut(container, { relatedTarget: b });
    act(() => { vi.advanceTimersByTime(LEAVE_MS); });
    expect(b.getAttribute('class')).toContain('hot');
    fireEvent.mouseOut(b, { relatedTarget: container });
    act(() => { vi.advanceTimersByTime(LEAVE_MS); });
    expect(container.querySelector('.donut.has-hover')).toBeNull();
  });

  it('clears the focus of a donut that went away meanwhile (a tap on Treemap)', () => {
    const { container, rerender } = render(<Board view="donut" />);
    fireEvent.mouseEnter(arcOf(container));
    fireEvent.mouseOut(arcOf(container), { relatedTarget: container });
    rerender(<Board view="tree" />);
    act(() => { vi.advanceTimersByTime(LEAVE_MS); });
    expect(container.querySelector('.treemap.has-hover')).toBeNull();
    expect(container.querySelector('.tm-cell.hot')).toBeNull();
  });

  it('keeps the focus the legend row of the same holding takes', () => {
    const { container, getByTestId } = render(<Board view="donut" />);
    const legend = getByTestId('legend-a');
    fireEvent.mouseEnter(arcOf(container));
    fireEvent.mouseOut(arcOf(container), { relatedTarget: legend });
    act(() => { vi.advanceTimersByTime(LEAVE_MS); });
    expect(legend.className).toBe('hot');
    expect(arcOf(container).getAttribute('class')).toContain('hot');
  });
});
