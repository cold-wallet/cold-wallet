import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import DonutChart from './DonutChart';
import { donutRings } from './donutRings';
import { litColor } from '../../ui/palette';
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

const seg = (key: string, a0: number, a1: number): ArcSeg =>
  ({ key, a0, a1, usd: a1 - a0, pct: (a1 - a0) / 3.6, color: '#2a5', label: key });

describe('DonutChart focus', () => {
  it('sets the focus on a slice and clears it on leaving (the owner of the focus delays the clear)', () => {
    const setHot = vi.fn();
    const { container } = render(<DonutChart typeSegs={[]} curSegs={[]} leafSegs={[seg('hold:a', 0, 180), seg('hold:b', 180, 360)]}
                                             total={360} hot={null} setHot={setHot} count={2} hidden={false} />);
    const arc = container.querySelector('path.arc') as Element;
    fireEvent.mouseEnter(arc);
    expect(setHot).toHaveBeenLastCalledWith('hold:a');
    fireEvent.mouseLeave(arc);
    expect(setHot).toHaveBeenLastCalledWith(null);
  });

  it("names the focused slice in the text's own colour, not the slice's, which may be as dark as the card", () => {
    render(<DonutChart typeSegs={[]} curSegs={[]} leafSegs={[{ ...seg('hold:a', 0, 180), color: '#0e4a38' }, seg('hold:b', 180, 360)]}
                       total={360} hot="hold:a" setHot={vi.fn()} count={2} hidden={false} />);
    expect((screen.getByText(/50\.00%/) as HTMLElement).style.color).toBe('');
  });

  it('lightens a dark slice while it is pointed at, and no other', () => {
    const dark = [seg('hold:a', 0, 180), seg('hold:b', 180, 360)].map((s) => ({ ...s, color: '#0e4a38' }));
    const chart = (hot: string | null) => <DonutChart typeSegs={[]} curSegs={[]} leafSegs={dark} total={360} hot={hot} setHot={vi.fn()} count={2} hidden={false} />;
    const { container, rerender } = render(chart('hold:a'));
    const fills = () => [...container.querySelectorAll('path.arc')].map((a) => a.getAttribute('fill'));
    expect(fills()).toEqual([litColor('#0e4a38'), '#0e4a38']);
    rerender(chart(null));
    expect(fills()).toEqual(['#0e4a38', '#0e4a38']);
  });

  const leaf = [seg('hold:a', 0, 180), seg('hold:b', 180, 359.995), seg('hold:tiny', 359.995, 360)];
  it.each([
    ['a holding too small for a slice (its legend row is hovered)', 'hold:tiny'],
    ['a currency whose ring is not drawn', 'cur:USD'],
  ])('stays on the total, nothing dimmed, for %s', (_, hot) => {
    const { container } = render(<DonutChart typeSegs={[]} curSegs={[seg('cur:USD', 0, 180), seg('cur:EUR', 180, 360)]} leafSegs={leaf}
                                             total={360} hot={hot} setHot={vi.fn()} count={3} hidden={false} />);
    expect(container.querySelectorAll('path.arc')).toHaveLength(2);
    expect(container.querySelector('.donut.has-hover')).toBeNull();
    expect(container.querySelector('.donut__c-label')?.textContent).toBe('Total');
  });
});

describe('DonutChart gaps', () => {
  const draw = (leafSegs: ArcSeg[], size?: number) => {
    const { container } = render(<DonutChart typeSegs={[]} curSegs={[]} leafSegs={leafSegs} total={360} hot={null} setHot={vi.fn()}
                                             count={leafSegs.length} hidden={false} size={size} />);
    const box = Number(container.querySelector('svg')?.getAttribute('viewBox')?.split(' ')[2]);
    return { arcs: [...container.querySelectorAll('path.arc')], box };
  };
  it.each([280, 741, 1281])('are 2px between the slices of a donut %ipx wide', (size) => {
    const { arcs, box } = draw([seg('hold:a', 0, 180), seg('hold:b', 180, 360)], size);
    expect(Number(arcs[0].getAttribute('stroke-width')) * (size / box)).toBeCloseTo(2);
  });
  it('leave no seam in a ring of one slice', () => {
    const { arcs } = draw([seg('hold:a', 0, 360)]);
    // two circles, the hole cut out of the ring: no straight edges
    expect(arcs[0].getAttribute('d')).not.toContain('L');
    expect(arcs[0].getAttribute('fill-rule')).toBe('evenodd');
  });
});

describe('donutRings', () => {
  const levels = (...segs: Parameters<typeof donutRings>) => donutRings(...segs).map((r) => r.level);
  const leaf = [seg('hold:a', 0, 100), seg('hold:b', 100, 200), seg('hold:c', 200, 360)];
  it('draws every ring that groups something, inner first', () => {
    // 4 holdings in 3 currencies of 2 types
    expect(levels([seg('type:fiat', 0, 200), seg('type:crypto', 200, 360)],
      [seg('cur:USD', 0, 100), seg('cur:EUR', 100, 200), seg('cur:BTC', 200, 360)],
      [...leaf, seg('hold:d', 300, 360)].map((s) => (s.key === 'hold:c' ? { ...s, a1: 300 } : s))))
      .toEqual(['type', 'cur', 'leaf']);
  });
  it('leaves out a ring that only repeats the one outside it, or has one segment', () => {
    // one currency per holding: no currency ring; one type: no type ring
    expect(levels([seg('type:fiat', 0, 360)], [seg('cur:USD', 0, 100), seg('cur:EUR', 100, 200), seg('cur:GBP', 200, 360)], leaf))
      .toEqual(['leaf']);
    // a segment worth nothing counts for no ring
    expect(levels([], [seg('cur:USD', 0, 360), seg('cur:EUR', 360, 360)], [seg('hold:a', 0, 200), seg('hold:b', 200, 360)]))
      .toEqual(['leaf']);
  });
});
