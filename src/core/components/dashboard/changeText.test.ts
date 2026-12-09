import { describe, expect, it } from 'vitest';
import { changeTexts } from './changeText';

const change = { fmt: (c: number) => '$' + Math.abs(c).toFixed(2), over: '24 hours' };

describe('a tile of the change view', () => {
  it('says the sum and the % of its change', () => {
    expect(changeTexts({ change: 500, pct: 11.1, isNew: false, then: 4_500 }, change, false))
      .toEqual({ sum: '+$500.00', share: '+11.1%', about: '+$500.00 · +11.1% over 24 hours' });
  });

  it('says a change too small for its % without a sign: the color says which way', () => {
    expect(changeTexts({ change: 3, pct: 0.03, isNew: false, then: 10_000 }, change, false).share).toBe('<0.1%');
    expect(changeTexts({ change: -3, pct: -0.03, isNew: false, then: 10_000 }, change, true).share).toBe('<0.1%');
  });
});
