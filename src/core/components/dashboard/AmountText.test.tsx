import React from 'react';
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import AmountText from './AmountText';

const code = (c: string) =>
  render(<AmountText amt={{ value: '0.8', decimalScale: 2 }} code={c} hidden={false} />).container.querySelector('.amt-code') as HTMLElement;

describe('the ticker beside an amount', () => {
  it('has no tooltip where it always fits: it would only say it again', () => {
    expect(code('USDT').title).toBe('');
    expect(code('ABCDEF').title).toBe('');
  });
  it('keeps the whole ticker in its tooltip where it may end in "…"', () => {
    expect(code('ABCDEFG').title).toBe('ABCDEFG');
    expect(code('SUPERLONGTOKENNAME').title).toBe('SUPERLONGTOKENNAME');
  });
});
