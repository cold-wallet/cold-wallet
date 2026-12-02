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

/** whether two lines cross each other, or one of them the donut */
const cross = (a: DonutLabel, b: DonutLabel) => {
  const turn = (p: number[], q: number[], r: number[]) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const meet = (p: number[], q: number[], r: number[], s: number[]) =>
    turn(p, q, r) * turn(p, q, s) < -1e-6 && turn(r, s, p) * turn(r, s, q) < -1e-6;
  return a.line.slice(1).some((q, i) => b.line.slice(1).some((s, j) => meet(a.line[i], q, b.line[j], s)));
};
const nearest = (l: DonutLabel, cx: number, cy: number) => Math.min(...l.line.slice(1).flatMap((q, i) =>
  Array.from({ length: 21 }, (_, t) => Math.hypot(l.line[i][0] + ((q[0] - l.line[i][0]) * t) / 20 - cx, l.line[i][1] + ((q[1] - l.line[i][1]) * t) / 20 - cy))));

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
    expect(keys(layoutDonut(ring([900, 98.5, 1.5]), 1400, 800, 40, 200).labels)).toEqual(['hold:0', 'hold:1']);
    // 0.3% is seen on a big donut, not on a small one
    expect(layoutDonut(ring([900, 97, 3]), 1400, 800, 40, 200).labels).toHaveLength(3);
    expect(layoutDonut(ring([900, 97, 3]), 1400, 320, 40, 200).labels).toHaveLength(2);
  });

  it.each([
    ['small ones last', [20, 18, 12, 9, 7, 6, 5, 4, 3, 3, 2, 2, 1, 1, 1, 1, 1, 0.8, 0.7, 0.6, 0.5, 0.4]],
    ['small ones on both sides', [40, ...Array(12).fill(1.2), 40, ...Array(12).fill(1.4)]],
    ['a big one, then small ones', [70, ...Array(30).fill(1)]],
    ['equal ones', Array(60).fill(1)],
  ])('never crosses the lines, nor leads them over the donut: %s', (_, shares) => {
    for (const [w, h] of [[950, 300], [1230, 600], [1390, 800], [1870, 980], [980, 1280]]) {
      const { labels, d, cx, cy } = layoutDonut(ring(shares), w, h, 38, 200);
      expect(labels.length).toBeGreaterThan(5);
      labels.forEach((l, i) => {
        expect(nearest(l, cx, cy)).toBeGreaterThanOrEqual(d / 2);
        labels.slice(i + 1).forEach((m) => expect(cross(l, m)).toBe(false));
      });
    }
  });

  it('puts crowded labels around their slices, not only below them', () => {
    // small slices around the right end of the circle, in a box with room above and below
    const at = layoutDonut(ring([20, 1, 1, 1, 1, 1, 75]), 1400, 800, 40, 200);
    const small = column(at.labels, 1).filter((l) => l.seg.usd === 1);
    const wanted = small.map((l) => l.line[0][1]);
    const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
    expect(Math.abs(mean(small.map((l) => l.y)) - mean(wanted))).toBeLessThan(2);
  });

  it('labels the only holding on the right', () => {
    const [only] = layoutDonut(ring([1]), 1400, 800, 40, 200).labels;
    expect([only.side, only.y]).toEqual([1, 400]);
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

  it('leaves the labels out rather than a small donut in a narrow window', () => {
    const at = layoutDonut(ring([50, 50]), 780, 1100, 40, 200);
    expect(at.labels).toEqual([]);
    expect(at.d).toBe(780);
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
