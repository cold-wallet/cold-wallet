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
    expect(chooseLabels(total(374, 185), [], false).total).toBe('full');
    expect(chooseLabels(total(246, 185), [], false).total).toBe('short');
    expect(chooseLabels(total(200, 185), [], false).total).toBe('stack');
  });

  it('puts FIAT / CRYPTO beside their amounts only when both cards have room', () => {
    expect(chooseLabels(null, [card(300, 166), card(300, 151, 50)], false).cards).toBe('inline');
    expect(chooseLabels(null, [card(300, 166), card(200, 151, 50)], false).cards).toBe('stack');
  });

  it('where the three stand together, one card needing its label above takes the others with it', () => {
    // a wide screen at 1024px with sums like $185,017.78: the total fits, the small cards don't
    expect(chooseLabels(total(374, 185), [card(198, 166), card(198, 151, 50)], true)).toEqual({ total: 'stack', cards: 'stack' });
    // a phone: the total card is a row of its own and keeps its label beside the amount
    expect(chooseLabels(total(301, 185), [card(121, 136), card(121, 136, 50)], false)).toEqual({ total: 'full', cards: 'stack' });
    // "Total" beside the amount counts as beside: the cards keep theirs too
    expect(chooseLabels(total(246, 185), [card(300, 166), card(300, 151, 50)], true)).toEqual({ total: 'short', cards: 'inline' });
  });

  it('puts the total\'s change beside it while the total needn\'t shrink below the others\' size, else under it', () => {
    // the change is 100 wide; the total 185 at full size, 150 at the Fiat / Crypto cards' size
    const withChange = (avail: number): Parts => ({ avail, value: 185, full: 0, delta: 100, least: 150 });
    expect(chooseLabels(withChange(301), [card(121, 136), card(121, 136, 50)], false).total).toBe('full');
    expect(chooseLabels(withChange(255), [card(225, 136), card(225, 136, 50)], true)).toEqual({ total: 'below', cards: 'inline' });
    // beside the label above it where the cards together have theirs above
    expect(chooseLabels(withChange(374), [card(198, 166), card(198, 151, 50)], true)).toEqual({ total: 'stack', cards: 'stack' });
  });

  it('with one class there are no Fiat / Crypto cards: the total card keeps its own label', () => {
    expect(chooseLabels(total(374, 185), [null, null], true).total).toBe('full');
  });
});

describe('standTogether', () => {
  it('a row: the same top; a column: the same left and width; a phone upright: neither', () => {
    expect(standTogether([{ top: 74, left: 22, width: 416 }, { top: 74, left: 494, width: 440 }, { top: 74, left: 950, width: 440 }])).toBe(true);
    expect(standTogether([{ top: 108, left: 16, width: 255 }, { top: 260, left: 16, width: 255 }, { top: 412, left: 16, width: 255 }])).toBe(true);
    expect(standTogether([{ top: 108, left: 16, width: 343 }, { top: 240, left: 16, width: 164 }, { top: 240, left: 195, width: 164 }])).toBe(false);
    expect(standTogether([{ top: 74, left: 22, width: 416 }])).toBe(false);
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
    expect(standTogether([{ top: 74, left: 22, width: 416 }, layoutRect(card), layoutRect(card)])).toBe(true);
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
