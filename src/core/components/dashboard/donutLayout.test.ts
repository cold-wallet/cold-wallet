import { labelNumbers, layoutDonut, type DonutLabel } from './donutLayout';
import type { ArcSeg } from '../../ui/portfolio';

/** the holdings' ring for these shares, in this order */
const ring = (shares: number[]): ArcSeg[] => {
  const total = shares.reduce((a, b) => a + b, 0);
  let acc = 0;
  return shares.map((usd, i) => {
    const a0 = acc;
    acc += (usd / total) * 360;
    return { a0, a1: acc, usd, pct: (usd / total) * 100, color: '#2a5', label: 'C' + i, key: 'hold:' + i };
  });
};
const keys = (labels: DonutLabel[]) => labels.map((l) => l.seg.key);
const column = (labels: DonutLabel[], side: 1 | -1) => labels.filter((l) => l.side === side);

describe('layoutDonut', () => {
  it('puts the donut in the middle and each label on the side of its slice', () => {
    const at = layoutDonut(ring([50, 25, 25]), 1400, 800, 40, 200);
    expect([at.cx, at.cy]).toEqual([700, 400]);
    expect(at.d).toBe(800 - 2 * 28);
    expect(keys(column(at.labels, 1))).toEqual(['hold:0']);
    // the upper left quarter comes first in the left column
    expect(keys(column(at.labels, -1))).toEqual(['hold:2', 'hold:1']);
    // the labels start past the donut and stay inside the box
    expect(at.labelX).toBeGreaterThan(at.cx + at.d / 2);
    expect(at.labelX + at.labelW).toBeLessThanOrEqual(1400);
  });

  it('keeps labels apart and inside the box, where slices crowd together', () => {
    const at = layoutDonut(ring([60, ...Array(15).fill(2)]), 1400, 700, 40, 200);
    expect(at.labels).toHaveLength(16);
    for (const side of [1, -1] as const) {
      const ys = column(at.labels, side).map((l) => l.y);
      ys.slice(1).forEach((y, i) => expect(y - ys[i]).toBeGreaterThanOrEqual(40 - 1e-6));
      expect(Math.min(...ys)).toBeGreaterThanOrEqual(20 - 1e-6);
      expect(Math.max(...ys)).toBeLessThanOrEqual(680 + 1e-6);
    }
  });

  it('gives no label to a slice too thin to see', () => {
    expect(keys(layoutDonut(ring([900, 95.5, 4.5]), 1400, 800, 40, 200).labels)).toEqual(['hold:0', 'hold:1']);
  });

  it('keeps the biggest labels when a low window has no room for all', () => {
    const at = layoutDonut(ring([50, 10, 9, 8, 7, 6, 5, 5]), 1200, 200, 40, 200);
    const left = column(at.labels, -1);
    expect(left).toHaveLength(5);
    expect(keys(left).sort()).toEqual(['hold:1', 'hold:2', 'hold:3', 'hold:4', 'hold:5']);
  });

  it('does not shrink the donut below 420px for long numbers', () => {
    expect(layoutDonut(ring([50, 50]), 950, 600, 40, 900).d).toBe(420);
  });

  it('leaves the labels out rather than a tiny donut in a narrow window', () => {
    const at = layoutDonut(ring([50, 50]), 600, 800, 40, 200);
    expect(at.labels).toEqual([]);
    expect(at.d).toBe(600);
  });
});

describe('labelNumbers', () => {
  const width = (t: string) => t.length * 7;
  it('says as much as fits whole, never an amount cut short', () => {
    expect(labelNumbers('0.5 BTC', '$30,000', '12.0%', 200, width)).toBe('0.5 BTC · $30,000 · 12.0%');
    expect(labelNumbers('0.5 BTC', '$30,000', '12.0%', 174, width)).toBe('$30,000 · 12.0%');
    expect(labelNumbers('0.5 BTC', '$30,000', '12.0%', 100, width)).toBe('12.0%');
  });
  it('says the share alone while amounts are hidden', () => {
    expect(labelNumbers('', '', '12.0%', 200, width)).toBe('12.0%');
  });
});
