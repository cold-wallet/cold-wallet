import React from 'react';
import { render } from '@testing-library/react';
import AmountText from '../components/dashboard/AmountText';
import { amountDisplay, amountString } from './format';

// [raw amount, decimals, USD for one unit]
const cases: [string, number, number?][] = [
  ['160000', 2], ['311405.91', 2], ['60692.16123', 2], ['1.051064', 5], ['0.999999', 2], ['9.995', 2],
  ['1234567.5', 0], ['0.0011212', 2, 1], ['0.004', 2, 0.1], ['12345678901234567890', 2], ['-1250', 2],
];

describe('amountString', () => {
  it.each(cases)('reads %s the way AmountText draws it', (raw, scale, unit) => {
    const amt = amountDisplay(raw, scale, unit);
    const { container, unmount } = render(<AmountText amt={amt} code="X" hidden={false} />);
    const drawn = (container.textContent || '').replace(/\sX$/, '');
    unmount();
    expect(amountString(amt)).toBe(drawn);
  });
  it('separates thousands and keeps the decimals', () => {
    expect(amountString(amountDisplay('311405.91', 2))).toBe('311,405.91');
    expect(amountString(amountDisplay('160000', 2))).toBe('160,000');
  });
});
