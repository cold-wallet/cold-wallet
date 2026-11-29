import React from 'react';
import { render } from '@testing-library/react';
import { chooseLabels, type Parts } from './useKpiLabels';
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

  it('with one class there are no Fiat / Crypto cards: the total card keeps its own label', () => {
    expect(chooseLabels(total(374, 185), [null, null], true).total).toBe('full');
  });
});

describe('the Fiat / Crypto legend', () => {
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
