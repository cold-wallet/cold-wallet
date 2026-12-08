import React from 'react';
import { render } from '@testing-library/react';
import { chooseLabels, layoutRect, standTogether, useKpiLabels, type Parts } from './useKpiLabels';
import KpiLegend from './KpiLegend';
import { shareText } from '../../ui/format';

// widths in px, as measured: room inside the card, the amount at full size, the label(s)
const total = (avail: number, value: number): Parts => ({ avail, value, full: 102, short: 39 });
const card = (avail: number, value: number, full = 40): Parts => ({ avail, value, full });

describe('chooseLabels', () => {
  it('puts "Total balance" beside the amount when both fit, then "Total", then above it', () => {
    expect(chooseLabels(total(374, 185), [], null).total).toBe('full');
    expect(chooseLabels(total(246, 185), [], null).total).toBe('short');
    expect(chooseLabels(total(200, 185), [], null).total).toBe('stack');
  });

  it('puts FIAT / CRYPTO beside their amounts only when both cards have room', () => {
    expect(chooseLabels(null, [card(300, 166), card(300, 151, 50)], null).cards).toBe('inline');
    expect(chooseLabels(null, [card(300, 166), card(200, 151, 50)], null).cards).toBe('stack');
  });

  it('where the three stand together, one card needing its label above takes the others with it', () => {
    // a wide screen at 1024px with sums like $185,017.78: the total fits, the small cards don't
    expect(chooseLabels(total(374, 185), [card(198, 166), card(198, 151, 50)], 'row')).toEqual({ total: 'stack', cards: 'stack', change: 'beside' });
    // a phone: the total card is a row of its own and keeps its label beside the amount
    expect(chooseLabels(total(301, 185), [card(121, 136), card(121, 136, 50)], null)).toEqual({ total: 'full', cards: 'stack', change: 'beside' });
    // "Total" beside the amount counts as beside: the cards keep theirs too
    expect(chooseLabels(total(246, 185), [card(300, 166), card(300, 151, 50)], 'row')).toEqual({ total: 'short', cards: 'inline', change: 'beside' });
  });

  it('puts the total\'s change beside it while the total needn\'t shrink below the others\' size, else under it', () => {
    // the change is 100 wide; the total 185 at full size, 150 at the Fiat / Crypto cards' size; its label 102
    const withChange = (avail: number): Parts => ({ ...total(avail, 185), delta: 100, least: 150 });
    // beside it, in the label's place: the label needn't fit as well
    expect(chooseLabels(withChange(262), [card(121, 136), card(121, 136, 50)], null)).toEqual({ total: 'full', cards: 'stack', change: 'beside' });
    // under it, the label beside the amount again
    expect(chooseLabels(withChange(320), [card(300, 136), card(300, 136, 50)], 'column')).toEqual({ total: 'full', cards: 'inline', change: 'beside' });
    expect(chooseLabels(withChange(255), [card(225, 136), card(225, 136, 50)], 'column')).toEqual({ total: 'short', cards: 'inline', change: 'below' });
    // beside, with the label above it, where the cards together have theirs above
    expect(chooseLabels(withChange(374), [card(198, 166), card(198, 151, 50)], 'row')).toEqual({ total: 'stack', cards: 'stack', change: 'beside' });
  });

  it('puts the total\'s change under it apart from where its label goes: the total keeps its size in a column', () => {
    // a phone on its side in hryvnias: the cards have their labels above, so the total does too, with the
    // change under it (not beside it, at half the cards' size)
    const withChange: Parts = { ...total(255, 230), delta: 100, least: 190 };
    expect(chooseLabels(withChange, [card(225, 236), card(225, 236, 50)], 'column')).toEqual({ total: 'stack', cards: 'stack', change: 'below' });
  });

  it('keeps the total\'s change beside it in a row, its sum shortened: a line under it would put its bar out of line', () => {
    const withChange: Parts = { ...total(255, 230), delta: 100, least: 190 };
    expect(chooseLabels(withChange, [card(225, 136), card(225, 136, 50)], 'row').change).toBe('short');
    // in full where it has room
    expect(chooseLabels({ ...withChange, avail: 302 }, [card(225, 136), card(225, 136, 50)], 'row').change).toBe('beside');
  });

  it('puts FIAT / CRYPTO beside their amounts when asked to, however small that makes them; the total as alone', () => {
    // (a very short screen: a line above each would be more than it has)
    expect(chooseLabels(total(200, 185), [card(172, 166), card(172, 151, 50)], 'column', true)).toEqual({ total: 'stack', cards: 'inline', change: 'beside' });
    expect(chooseLabels(total(374, 185), [card(172, 166), card(172, 151, 50)], 'column', true)).toEqual({ total: 'full', cards: 'inline', change: 'beside' });
  });

  it('with one class there are no Fiat / Crypto cards: the total card keeps its own label', () => {
    expect(chooseLabels(total(374, 185), [null, null], 'row').total).toBe('full');
  });
});

describe('standTogether', () => {
  it('a row: the same top; a column: the same left and width; a phone upright: neither', () => {
    expect(standTogether([{ top: 74, left: 22, width: 416 }, { top: 74, left: 494, width: 440 }, { top: 74, left: 950, width: 440 }])).toBe('row');
    expect(standTogether([{ top: 108, left: 16, width: 255 }, { top: 260, left: 16, width: 255 }, { top: 412, left: 16, width: 255 }])).toBe('column');
    expect(standTogether([{ top: 108, left: 16, width: 343 }, { top: 240, left: 16, width: 164 }, { top: 240, left: 195, width: 164 }])).toBeNull();
    expect(standTogether([{ top: 74, left: 22, width: 416 }])).toBeNull();
  });
});

describe('layoutRect', () => {
  it('adds back the scroll around a card, so a scrolled overview still stands in one row with the sidebar', () => {
    const main = document.createElement('div');
    const card = document.createElement('div');
    main.appendChild(card);
    document.body.appendChild(main);
    Object.defineProperty(main, 'scrollTop', { value: 60, configurable: true });
    card.getBoundingClientRect = () => ({ top: 14, left: 494, width: 240 } as DOMRect);
    expect(layoutRect(card)).toEqual({ top: 74, left: 494, width: 240 });
    expect(standTogether([{ top: 74, left: 22, width: 416 }, layoutRect(card), layoutRect(card)])).toBe('row');
    main.remove();
  });
});

describe('useKpiLabels', () => {
  it('still watches the cards for resizes after a remount (StrictMode does one in development)', () => {
    const live = new Set<object>();
    class FakeObserver {
      observe() { live.add(this); }
      unobserve() { live.delete(this); }
      disconnect() { live.delete(this); }
    }
    const real = window.ResizeObserver;
    window.ResizeObserver = FakeObserver as unknown as typeof ResizeObserver;
    function Cards() {
      const total = React.useRef<HTMLDivElement>(null);
      useKpiLabels(total, []);
      return <div ref={total} className="kpi"><div className="kpi__val">$1</div><span className="kpi__lbl" data-full="Total balance">Total balance</span></div>;
    }
    const { unmount } = render(<React.StrictMode><Cards /></React.StrictMode>);
    expect(live.size).toBe(1);
    unmount();
    expect(live.size).toBe(0);
    window.ResizeObserver = real;
  });
});

describe('useKpiLabels, measuring again', () => {
  it('measures again when only the total\'s change is another (another period), the amounts the same', () => {
    let measured = 0;
    const real = Element.prototype.getBoundingClientRect;
    // (the change's % line is measured each time the labels are)
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.tagName === 'SPAN' && this.parentElement?.classList.contains('kpi__delta')) measured++;
      return real.call(this);
    });
    function Card({ sum, pct }: { sum: string; pct: string }) {
      const total = React.useRef<HTMLDivElement>(null);
      useKpiLabels(total, []);
      return <div ref={total} className="kpi"><div className="kpi__val">$1</div><span className="kpi__lbl" data-full="Total balance">Total balance</span>
        <div className="kpi__delta-box"><button className="kpi__delta"><b data-full={sum}>{sum}</b><span>{pct}</span></button></div></div>;
    }
    const { rerender } = render(<Card sum="+$1.00" pct="▲ 0.1% · 24h" />);
    expect(measured).toBe(1);
    rerender(<Card sum="+$123,456,789.00" pct="▲ 20.0% · 1y" />);
    expect(measured).toBe(2);
    // (the same again: nothing to measure)
    rerender(<Card sum="+$123,456,789.00" pct="▲ 20.0% · 1y" />);
    expect(measured).toBe(2);
    spy.mockRestore();
  });
});

describe('the Fiat / Crypto legend', () => {
  it('keeps a note at its end', () => {
    const { container } = render(<KpiLegend items={[{ key: 'USD', label: 'USD', share: 100, color: '#111' }]} note="2 not counted" noteTitle="2 holdings not counted: price loading" />);
    const note = container.querySelector('.kpi__leg > .kpi__note') as HTMLElement;
    expect(note.textContent).toBe('2 not counted');
    expect(note.getAttribute('title')).toBe('2 holdings not counted: price loading');
  });

  it('writes a sliver as <1%', () => {
    expect(shareText(0.4)).toBe('<1%');
    expect(shareText(0)).toBe('0%');
    expect(shareText(49.6)).toBe('50%');
  });

  it('lists the currencies with their share of the card, and all of them in its tooltip', () => {
    const items = [
      { key: 'EUR', label: 'EUR', share: 50.2, color: '#111' },
      { key: 'USD', label: 'USD', share: 43.1, color: '#222' },
      { key: 'PLN', label: 'PLN', share: 0.3, color: '#333' },
    ];
    const { container } = render(<KpiLegend items={items} />);
    const leg = container.querySelector('.kpi__leg') as HTMLElement;
    expect(leg.getAttribute('title')).toBe('EUR 50% · USD 43% · PLN <1%');
    // the shown items (outside the hidden measuring copy)
    const shown = Array.from(leg.children).filter((c) => !c.classList.contains('kpi__measure'));
    expect(shown[0].textContent).toBe('EUR 50%');
  });
});
