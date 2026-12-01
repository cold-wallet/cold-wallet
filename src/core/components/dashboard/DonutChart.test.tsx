import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import DonutChart, { LEAVE_MS } from './DonutChart';
import type { ArcSeg } from '../../ui/portfolio';

function donut(count: number, of?: number) {
  render(<DonutChart typeSegs={[]} curSegs={[]} leafSegs={[]} total={100} hot={null} setHot={vi.fn()} count={count} of={of} hidden={false} />);
}

describe('DonutChart centre', () => {
  it('counts the holdings in the total', () => {
    donut(31, 31);
    expect(screen.getByText('31 holdings')).toBeTruthy();
  });
  it('says how many of all the holdings are counted while some have no price', () => {
    donut(31, 34);
    expect(screen.getByText('31 of 34 holdings')).toBeTruthy();
  });
});

describe('DonutChart focus', () => {
  const seg = (key: string, a0: number, a1: number): ArcSeg =>
    ({ key, a0, a1, usd: a1 - a0, pct: (a1 - a0) / 3.6, color: '#2a5', label: key });
  const leafSegs = [seg('hold:a', 0, 180), seg('hold:b', 180, 360)];
  const draw = (hot: string | null, setHot: (k: string | null) => void) =>
    <DonutChart typeSegs={[]} curSegs={[]} leafSegs={leafSegs} total={360} hot={hot} setHot={setHot} count={2} hidden={false} />;

  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('clears the focus a moment after the pointer leaves a slice', () => {
    const setHot = vi.fn();
    const { container } = render(draw('hold:a', setHot));
    fireEvent.mouseOut(container.querySelector('path.arc') as Element, { relatedTarget: container.querySelector('svg') });
    expect(setHot).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(LEAVE_MS); });
    expect(setHot).toHaveBeenCalledWith(null);
  });

  it('keeps a focus something else took meanwhile (the legend)', () => {
    const setHot = vi.fn();
    const { container, rerender } = render(draw('hold:a', setHot));
    fireEvent.mouseOut(container.querySelector('path.arc') as Element, { relatedTarget: document.body });
    rerender(draw('hold:b', setHot));
    act(() => { vi.advanceTimersByTime(LEAVE_MS); });
    expect(setHot).not.toHaveBeenCalled();
  });
});
