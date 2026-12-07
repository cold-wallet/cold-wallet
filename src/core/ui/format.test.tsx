import React from 'react';
import { render } from '@testing-library/react';
import AmountText from '../components/dashboard/AmountText';
import { amountDisplay, amountString } from './format';

// [raw amount, decimals, USD for one unit]
const cases: [string, number, number?][] = [
  ['160000', 2], ['311405.91', 2], ['60692.16123', 2], ['1.051064', 5], ['0.999999', 2], ['9.995', 2],
  ['1234567.5', 0], ['0.0011212', 2, 1], ['0.004', 2, 0.1], ['12345678901234567890', 2], ['-1250', 2],
  ['0.6', 0, 0.05], ['1.5', 0, 0.05], ['123456789.5', 0], ['-1234567890123', 2],
];

describe('amountString', () => {
  it.each(cases)('reads %s the way AmountText draws it', (raw, scale, unit) => {
    const amt = amountDisplay(raw, scale, unit);
    const { container, unmount } = render(<AmountText amt={amt} code="X" hidden={false} />);
    // where room is short (a phone; the charts read amountString): the shortened form of a huge one
    const short = container.querySelector('.amt-short');
    const drawn = short ? short.textContent : (container.textContent || '').replace(/\sX$/, '');
    unmount();
    expect(amountString(amt)).toBe(drawn);
  });
  it('separates thousands and keeps the decimals', () => {
    expect(amountString(amountDisplay('311405.91', 2))).toBe('311,405.91');
    expect(amountString(amountDisplay('160000', 2))).toBe('160,000');
  });
});

describe('amountDisplay below one step', () => {
  it("doesn't round a part of a coin up to a whole one: it shows its first digit", () => {
    expect(amountString(amountDisplay('0.6', 0, 0.05))).toBe('0.6');
    expect(amountString(amountDisplay('0.006', 2, 1))).toBe('0.006');
  });
  it('rounds an amount of a step or more as before', () => {
    expect(amountString(amountDisplay('1.5', 0, 0.05))).toBe('2');
    expect(amountString(amountDisplay('12.3456', 2, 1))).toBe('12.35');
  });
});

describe('huge amounts', () => {
  it('are shortened from 9 integer digits, cut and never rounded up, so a phone never cuts them', () => {
    expect(amountString(amountDisplay('99999999.99', 2))).toBe('99,999,999.99');
    expect(amountString(amountDisplay('123456789.5', 0))).toBe('123.45M');
    expect(amountString(amountDisplay('100000000', 0))).toBe('100M');
    expect(amountString(amountDisplay('1239999999', 0))).toBe('1.23B');
    expect(amountString(amountDisplay('-1234567890123', 2))).toBe('-1.23T');
    expect(amountString(amountDisplay('12345678901234567890', 2))).toBe('1.23e19');
  });
  it('keep the exact value in a tooltip', () => {
    const { getByTitle } = render(<AmountText amt={amountDisplay('123456789.5', 0)} code="X" hidden={false} />);
    expect(getByTitle('123456789.5').textContent).toBe('123.45M');
  });
});

describe('a huge amount in the list', () => {
  it('is written out for a wide screen and shortened for a phone, the CSS showing one of them', () => {
    const { container } = render(<AmountText amt={amountDisplay('123456789.5', 2)} code="X" hidden={false} />);
    expect(container.querySelector('.amt-full')?.textContent).toBe('123,456,789.5');
    expect(container.querySelector('.amt-short')?.textContent).toBe('123.45M');
  });
  it('is never shortened below 9 integer digits', () => {
    const { container } = render(<AmountText amt={amountDisplay('99999999.99', 2)} code="X" hidden={false} />);
    expect(container.querySelector('.amt-full')).toBeNull();
    expect(container.querySelector('.amt-short')).toBeNull();
    expect(container.textContent).toBe('99,999,999.99\u00a0X');
  });
  it('past 15 integer digits is scientific everywhere', () => {
    const { container } = render(<AmountText amt={amountDisplay('12345678901234567890', 2)} code="X" hidden={false} />);
    expect(container.querySelector('.amt-full')).toBeNull();
    expect(container.textContent).toBe('1.23e19\u00a0X');
  });
});
