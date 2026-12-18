import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import DonutChart from './DonutChart';
import { holeWidthAt, insideHole, nameLines } from './donutLayout';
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
  afterEach(() => { vi.restoreAllMocks(); });
  it('takes the focus at a phone\'s first tap after the lock screen went away from under the finger, and at a tap', () => {
    const setHot = vi.fn();
    const { container } = render(<DonutChart typeSegs={[]} curSegs={[]} leafSegs={[seg('hold:a', 0, 180), seg('hold:b', 180, 360)]}
                                             total={360} hot={null} setHot={setHot} count={2} hidden={false} />);
    const arc = container.querySelectorAll('path.arc')[1];
    // a mouseover "from" the page under what is gone, with no mouseout at it: React's mouseenter never comes
    arc.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: container.querySelector('.donut') }));
    expect(setHot).toHaveBeenLastCalledWith('hold:b');
    setHot.mockClear();
    fireEvent.click(arc);
    expect(setHot).toHaveBeenLastCalledWith('hold:b');
  });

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

  it('names the focused holding as the legend does: as its row in the list, then its source', () => {
    const spot = (key: string, a0: number, a1: number, srcLabel: string) => ({ ...seg(key, a0, a1), label: 'BTC', fullName: 'Spot · Bitcoin', srcLabel });
    const leafs = [spot('hold:a', 0, 120, 'Binance'), spot('hold:b', 120, 240, 'OKX'), { ...seg('hold:c', 240, 360), fullName: 'cold', srcLabel: 'Cash / Manual' }];
    const chart = (hot: string) => <DonutChart typeSegs={[]} curSegs={[]} leafSegs={leafs} total={360} hot={hot} setHot={vi.fn()} count={3} hidden={false} />;
    const { container, rerender } = render(chart('hold:b'));
    const label = () => container.querySelector('.donut__c-label')?.textContent?.replace(/\u00A0/g, ' ');
    expect(label()).toBe('Spot · Bitcoin · OKX');
    rerender(chart('hold:c'));
    expect(label()).toBe('cold · Cash / Manual');
  });

  it('leaves its coin\'s name out first where it doesn\'t fit: the amount under its sum says its ticker', () => {
    const rect = (left: number, top: number, width: number, height: number) =>
      ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
    // a 300 px donut, its hole about 100 px round; 5 px a letter
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.classList.contains('donut')) return rect(0, 0, 300, 300);
      const w = (this.textContent ?? '').length * 5;
      if (this.classList.contains('donut__c-row')) return rect(150 - w / 2, this.previousElementSibling ? 122 : 112, w, 10);
      if (this.classList.contains('donut__c-label')) return rect(150 - w / 2, 125, w, 10);
      return rect(140, 145, 20, 10);
    });
    const leafs = [
      { ...seg('hold:a', 0, 90), label: 'USDT', fullName: 'Futures USD-M · Tether USD', own: 'Futures USD-M', srcLabel: 'Binance' },
      { ...seg('hold:b', 90, 180), label: 'USDT', fullName: 'Tether USD', own: '', srcLabel: 'MetaMask' },
      { ...seg('hold:c', 180, 360), label: 'BTC', fullName: 'Bitcoin', own: '', srcLabel: 'Cash / Manual' },
    ];
    const chart = (hot: string) => <DonutChart typeSegs={[]} curSegs={[]} leafSegs={leafs} total={360} hot={hot} setHot={vi.fn()} count={3} hidden={false} />;
    const { container, rerender } = render(chart('hold:a'));
    const said = () => {
      const rows = [...container.querySelectorAll('.donut__c-row')].map((e) => e.textContent);
      return rows.length ? rows : [container.querySelector('.donut__c-label')?.textContent?.replace(/\u00A0/g, ' ')];
    };
    expect(said()).toEqual(['Futures USD-M', 'Binance']);
    // (on two lines, with its coin's name, where those fit)
    rerender(chart('hold:b'));
    expect(said()).toEqual(['Tether USD', 'MetaMask']);
    rerender(chart('hold:c'));
    expect(said()).toEqual(['Bitcoin', 'Cash / Manual']);
    // (and all of it where it is pointed at)
    expect((container.querySelector('.donut__c-label') as HTMLElement).title).toBe('Bitcoin · Cash / Manual');
    vi.restoreAllMocks();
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

describe('DonutChart centre of a slice', () => {
  afterEach(() => { vi.restoreAllMocks(); });
  const rect = (left: number, top: number, width: number, height: number) =>
    ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

  it('tells whether every line is inside the hole', () => {
    const box = rect(0, 0, 300, 300);
    expect(insideHole(box, [rect(120, 140, 60, 20)], 50)).toBe(true);
    // a corner 57 px from the centre
    expect(insideHole(box, [rect(120, 140, 60, 20), rect(110, 175, 80, 10)], 50)).toBe(false);
  });

  const cur = { ...seg('cur:EUR', 0, 90), label: 'EUR', amount: '5981.79', scale: 2, usd: 6507, pct: 20.99 };
  const centre = (hidden = false) => {
    const { container } = render(<DonutChart typeSegs={[]} curSegs={[cur, seg('cur:USD', 90, 360)]}
      leafSegs={[{ ...seg('hold:a', 0, 90), cur: 'EUR' }, { ...seg('hold:b', 90, 200), cur: 'USD' }, { ...seg('hold:c', 200, 360), cur: 'USD' }]}
      total={360} hot="cur:EUR" setHot={vi.fn()} count={3} hidden={hidden} />);
    return [...container.querySelectorAll('.donut__center > *')].map((e) => e.textContent);
  };
  // a 300 px donut; the lines named stick out of its hole, the others are in its middle
  const lay = (out: string[]) => vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.classList.contains('donut')) return rect(0, 0, 300, 300);
    return out.some((c) => this.classList.contains(c)) ? rect(0, 0, 300, 20) : rect(140, 145, 20, 10);
  });

  it('says its sum, how much of its currency that is, then its share', () => {
    lay([]);
    expect(centre()).toEqual(['Currency', '$6,507', '5,981.79\u00A0EUR', '20.99%']);
    vi.restoreAllMocks();
    lay([]);
    expect(centre(true)).toEqual(['Currency', '*****', 'EUR', '20.99%']);
  });
  it('leaves out the share where the lines don\'t fit in the hole, then the amount: never cut', () => {
    lay(['donut__c-pct']);
    expect(centre()).toEqual(['Currency', '$6,507', '5,981.79\u00A0EUR']);
    vi.restoreAllMocks();
    lay(['donut__c-amt']);
    expect(centre()).toEqual(['Currency', '$6,507']);
  });
  it('cuts the name on top to the hole\'s width there, where it is what sticks out, rather than leave out a line', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.classList.contains('donut')) return rect(0, 0, 300, 300);
      // ("CASH / MANUAL": its corners out of the hole until it is cut)
      if (this.classList.contains('donut__c-label')) return (this as HTMLElement).style.maxWidth ? rect(130, 125, 40, 10) : rect(90, 125, 120, 10);
      return rect(140, 145, 20, 10);
    });
    const { container } = render(<DonutChart typeSegs={[]} curSegs={[cur, seg('cur:USD', 90, 360)]}
      leafSegs={[{ ...seg('hold:a', 0, 90), cur: 'EUR' }, { ...seg('hold:b', 90, 200), cur: 'USD' }, { ...seg('hold:c', 200, 360), cur: 'USD' }]}
      total={360} hot="cur:EUR" setHot={vi.fn()} count={3} hidden={false} />);
    expect([...container.querySelectorAll('.donut__center > *')].map((e) => e.textContent)).toEqual(['Currency', '$6,507', '5,981.79\u00A0EUR', '20.99%']);
    const label = container.querySelector('.donut__c-label') as HTMLElement;
    expect(parseFloat(label.style.maxWidth)).toBeGreaterThan(32);
    expect(label.style.textOverflow).toBe('ellipsis');
  });
  it('leaves out the lines under the name where even cut it wouldn\'t fit', () => {
    lay(['donut__c-label']);
    expect(centre()).toEqual(['Currency', '$6,507']);
  });
  describe('a holding\'s name too long for the top of the hole', () => {
    const futures = { ...seg('hold:a', 0, 90), label: 'USDT', fullName: 'Futures USD-M · Tether USD', own: 'Futures USD-M', srcLabel: 'Binance', amount: '4081.93', scale: 2 };
    const chart = () => render(<DonutChart typeSegs={[]} curSegs={[]} leafSegs={[futures, seg('hold:b', 90, 360)]}
      total={360} hot="hold:a" setHot={vi.fn()} count={2} hidden={false} />).container;
    const lines = (c: HTMLElement) => [...c.querySelectorAll('.donut__center > *')].map((e) => e.textContent);
    const rows = (c: HTMLElement) => [...c.querySelectorAll('.donut__c-row')].map((e) => e.textContent);
    // a 300 px donut: its hole is about 100 px round, its lines under the name in its middle
    const lay = (name: (e: HTMLElement) => DOMRect) => vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.classList.contains('donut')) return rect(0, 0, 300, 300);
      if (this.classList.contains('donut__c-label') || this.classList.contains('donut__c-row')) return name(this as HTMLElement);
      return rect(140, 145, 20, 10);
    });
    let style: HTMLStyleElement;
    beforeEach(() => { style = document.head.appendChild(document.createElement('style')); style.textContent = '.donut__c-label { font-size: 10px; }'; });
    afterEach(() => { style.remove(); });

    it('goes on two lines, its name over its source, keeping every line under it', () => {
      // one line sticks out of the hole's top; two, each shorter, are inside it
      lay((e) => (e.classList.contains('donut__c-row') ? rect(125, 120, 50, 10) : rect(90, 125, 120, 10)));
      const c = chart();
      expect(rows(c)).toEqual(['Futures USD-M · Tether USD', 'Binance']);
      expect(lines(c).slice(1)).toEqual(['$90', '4,081.93\u00A0USDT', '25.00%']);
      expect((c.querySelector('.donut__c-label') as HTMLElement).style.fontSize).toBe('');
    });
    it('leaves its coin\'s name out, then is made smaller, where its two lines still stick out', () => {
      lay((e) => (!e.classList.contains('donut__c-row') ? rect(90, 125, 120, 10)
        : (e.parentElement as HTMLElement).style.fontSize ? rect(125, 120, 50, 10) : rect(110, 112, 80, 10)));
      const c = chart();
      expect(rows(c)).toEqual(['Futures USD-M', 'Binance']);
      const px = parseFloat((c.querySelector('.donut__c-label') as HTMLElement).style.fontSize);
      // no smaller than 8 px of its 10
      expect(px).toBeGreaterThanOrEqual(8);
      expect(px).toBeLessThan(10);
      expect(c.querySelectorAll('.donut__c-row[style*="max-width"]')).toHaveLength(0);
      expect(lines(c)).toHaveLength(4);
    });
    it('is not made smaller than 7 px, which is still read: it is cut instead', () => {
      style.textContent = '.donut__c-label { font-size: 7px; }';
      lay((e) => (!e.classList.contains('donut__c-row') ? rect(90, 125, 120, 10)
        : e.style.maxWidth ? rect(150 - parseFloat(e.style.maxWidth) / 2, 112, parseFloat(e.style.maxWidth), 10) : rect(110, 112, 80, 10)));
      const c = chart();
      expect((c.querySelector('.donut__c-label') as HTMLElement).style.fontSize).toBe('');
      expect(c.querySelectorAll('.donut__c-row[style*="max-width"]')).toHaveLength(2);
      expect(lines(c)).toHaveLength(4);
    });
    it('is cut, to whole px, where even smaller its lines stick out', () => {
      lay((e) => (!e.classList.contains('donut__c-row') ? rect(90, 125, 120, 10)
        : e.style.maxWidth ? rect(150 - parseFloat(e.style.maxWidth) / 2, 112, parseFloat(e.style.maxWidth), 10) : rect(110, 112, 80, 10)));
      const c = chart();
      const cut = [...c.querySelectorAll('.donut__c-row')].map((e) => parseFloat((e as HTMLElement).style.maxWidth));
      // whole px, under the hole's width there (80 px stick out), and not so narrow as to say nothing
      cut.forEach((w) => { expect(Number.isInteger(w)).toBe(true); expect(w).toBeGreaterThan(32); expect(w).toBeLessThan(80); });
      expect(lines(c)).toHaveLength(4);
    });
    it('goes on one line, cut, where on two the lines under it would not fit', () => {
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        if (this.classList.contains('donut')) return rect(0, 0, 300, 300);
        const two = !!document.querySelector('.donut__c-row');
        if (this.classList.contains('donut__c-row')) return rect(125, 120, 50, 10);
        if (this.classList.contains('donut__c-label')) return (this as HTMLElement).style.maxWidth ? rect(120, 125, 60, 10) : rect(90, 125, 120, 10);
        // the share, pushed down by a second line of the name
        return two && this.classList.contains('donut__c-pct') ? rect(110, 190, 80, 10) : rect(140, 145, 20, 10);
      });
      const c = chart();
      expect(rows(c)).toEqual([]);
      expect(parseFloat((c.querySelector('.donut__c-label') as HTMLElement).style.maxWidth)).toBeGreaterThan(32);
      expect(lines(c)).toHaveLength(4);
    });
  });

  it('parts a name in two: its name and source, else its words nearest the middle', () => {
    expect(nameLines('Futures USD-M · Tether USD', 'Binance')).toEqual(['Futures USD-M · Tether USD', 'Binance']);
    expect(nameLines('', 'Savings wallet')).toEqual(['Savings', 'wallet']);
    expect(nameLines('My emergency fund', '')).toEqual(['My emergency', 'fund']);
    expect(nameLines('Ledger', '')).toBeNull();
  });
  it('tells how wide the hole is along a line', () => {
    const box = rect(0, 0, 300, 300);
    // its farther edge 40 px over the centre of a hole 50 px round: 2 × 30
    expect(holeWidthAt(box, rect(0, 110, 300, 10), 50)).toBeCloseTo(60);
    expect(holeWidthAt(box, rect(0, 90, 300, 10), 50)).toBe(0);
  });
  it('measures the lines again once a font has loaded (a Cyrillic name\'s, at its first hover)', () => {
    const fonts = new EventTarget();
    Object.defineProperty(document, 'fonts', { value: fonts, configurable: true });
    try {
      lay(['donut__c-pct']);
      const { container } = render(<DonutChart typeSegs={[]} curSegs={[cur, seg('cur:USD', 90, 360)]}
        leafSegs={[{ ...seg('hold:a', 0, 90), cur: 'EUR' }, { ...seg('hold:b', 90, 200), cur: 'USD' }, { ...seg('hold:c', 200, 360), cur: 'USD' }]}
        total={360} hot="cur:EUR" setHot={vi.fn()} count={3} hidden={false} />);
      const lines = () => [...container.querySelectorAll('.donut__center > *')].map((e) => e.textContent);
      expect(lines()).toEqual(['Currency', '$6,507', '5,981.79\u00A0EUR']);
      // the font that came is narrower: the share fits now
      vi.restoreAllMocks();
      lay([]);
      act(() => { fonts.dispatchEvent(new Event('loadingdone')); });
      expect(lines()).toEqual(['Currency', '$6,507', '5,981.79\u00A0EUR', '20.99%']);
    } finally {
      Reflect.deleteProperty(document, 'fonts');
    }
  });
});
