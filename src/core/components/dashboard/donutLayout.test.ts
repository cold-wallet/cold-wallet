import { labelNumbers, layoutDonut, leastWidth, type DonutLabel, type DonutLayout } from './donutLayout';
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
/** the labels right (1) or left (-1) of the donut */
const column = (labels: DonutLabel[], side: 1 | -1) => labels.filter((l) => !l.right === side > 0);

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
    const [right] = column(at.labels, 1), [left] = column(at.labels, -1);
    expect(right.x).toBeGreaterThan(at.cx + at.d / 2);
    expect(right.x + right.w).toBeLessThanOrEqual(1400);
    expect(left.x).toBeGreaterThanOrEqual(0);
    expect(left.x + left.w).toBeLessThan(at.cx - at.d / 2);
  });

  it('keeps labels apart and inside the box, where slices crowd together', () => {
    const at = layoutDonut(ring([60, ...Array(15).fill(2)]), 1400, 700, 40, 200);
    expect(at.labels).toHaveLength(16);
    for (const side of [1, -1] as const) {
      const ys = column(at.labels, side).map((l) => l.y);
      ys.slice(1).forEach((y, i) => expect(y - ys[i]).toBeGreaterThanOrEqual(40 - 1e-6));
      expect(Math.min(...ys)).toBeGreaterThanOrEqual(-1e-6);
      expect(Math.max(...ys)).toBeLessThanOrEqual(660 + 1e-6);
    }
  });

  it('gives no label to a slice too thin to see', () => {
    expect(keys(layoutDonut(ring([900, 98.5, 1.5]), 1400, 800, 40, 200).labels)).toEqual(['hold:0', 'hold:1']);
    // 0.3% is seen on a big donut, not on a small one
    expect(layoutDonut(ring([900, 97, 3]), 1400, 800, 40, 200).labels).toHaveLength(3);
    expect(layoutDonut(ring([900, 97, 3]), 1400, 320, 40, 200).labels).toHaveLength(2);
  });

  it('judges a slice by how wide it is drawn: a tiny one drawn wider than its share gets its label', () => {
    // 0.3% on a small donut, too thin as its share; drawn 3° wide (its neighbour giving it the room), it is seen
    const segs = ring([900, 97, 3]);
    segs[1] = { ...segs[1], a1: segs[1].a1 - 3 + segs[2].a1 - segs[2].a0 };
    segs[2] = { ...segs[2], a0: segs[1].a1 };
    expect(layoutDonut(segs, 1400, 320, 40, 200).labels).toHaveLength(3);
  });

  it.each([
    ['small ones last', [20, 18, 12, 9, 7, 6, 5, 4, 3, 3, 2, 2, 1, 1, 1, 1, 1, 0.8, 0.7, 0.6, 0.5, 0.4]],
    ['small ones on both sides', [40, ...Array(12).fill(1.2), 40, ...Array(12).fill(1.4)]],
    ['a big one, then small ones', [70, ...Array(30).fill(1)]],
    ['equal ones', Array(60).fill(1)],
  ])('never crosses the lines, nor leads them over the donut: %s', (_, shares) => {
    for (const [w, h] of [[950, 300], [1230, 600], [1390, 800], [1870, 980], [730, 900], [980, 1280], [1030, 1830]]) {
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
    expect(Math.abs(mean(small.map((l) => l.y + 20)) - mean(wanted))).toBeLessThan(2);
  });

  it('labels the only holding on the right', () => {
    const [only] = layoutDonut(ring([1]), 1400, 800, 40, 200).labels;
    expect([only.right, only.y]).toEqual([false, 380]);
  });

  it('keeps the biggest labels when a low window has no room for all', () => {
    const at = layoutDonut(ring([50, 10, 9, 8, 7, 6, 5, 5]), 1200, 200, 40, 200);
    const left = column(at.labels, -1);
    expect(left).toHaveLength(5);
    expect(keys(left).sort()).toEqual(['hold:1', 'hold:2', 'hold:3', 'hold:4', 'hold:5']);
  });

  it('does not let long numbers make the donut smaller, where the labels have room around it', () => {
    expect(layoutDonut(ring([50, 50]), 950, 600, 40, 900).d).toBe(600 - 2 * 24);
  });

  it("puts the labels beside the dashboard's donut from 912px wide (its chart 830×420), a pixel short of their room", () => {
    expect(layoutDonut(ring([50, 25, 25]), 830, 420, 34, 150).how).toBe('sides');
  });

  it('leaves the labels out where there is no room for any', () => {
    const at = layoutDonut(ring([50, 50]), 300, 300, 40, 200, () => 170);
    expect(at.labels).toEqual([]);
    expect(at.d).toBe(300 - 2 * 12);
  });

  describe('in a window about as wide as high', () => {
    const many = [22, 13, 9, 7, 6, 5, 4, 3, 2, 2, 1, 1, 1];
    const boxes = [[690, 310], [852, 798], [952, 598], [952, 698], [952, 897], [1052, 897], [1230, 920], [1390, 1100]];

    it('puts the labels around the donut, which takes the height', () => {
      const at = layoutDonut(ring(many), 952, 698, 38, 200);
      expect(at.d).toBeGreaterThan((698 - 2 * 28) * 0.95);
      expect(at.labels).toHaveLength(13);
    });

    it.each([
      ['a few', [50, 30, 20]],
      ['many', many],
      ['equal ones', Array(60).fill(1)],
      ['small ones beside the donut', [20, ...Array(14).fill(1), 40, ...Array(14).fill(1), 20]],
      ['small ones above', [...Array(12).fill(1), 120, ...Array(12).fill(1)]],
    ])('keeps the labels in the window, off the donut, the lines and each other: %s', (_, shares) => {
      for (const [w, h] of boxes) {
        const { labels, d, cx, cy } = layoutDonut(ring(shares), w, h, 38, 200, () => 130);
        expect(labels.length).toBeGreaterThanOrEqual(Math.min(shares.length, 6));
        labels.forEach((l) => {
          expect(Math.min(l.x, l.y, w - l.x - l.w, h - l.y - 38)).toBeGreaterThanOrEqual(-1e-6);
          expect(l.w).toBeGreaterThanOrEqual(130 - 1e-6);
          const dx = Math.max(l.x - cx, 0, cx - l.x - l.w), dy = Math.max(l.y - cy, 0, cy - l.y - 38);
          expect(Math.hypot(dx, dy)).toBeGreaterThan(d / 2 + 10);
          expect(nearest(l, cx, cy)).toBeGreaterThanOrEqual(d / 2);
          const others = labels.filter((m) => m !== l);
          expect(others.filter((m) => cross(l, m))).toEqual([]);
          expect(others.filter((m) => l.x < m.x + m.w && m.x < l.x + l.w && l.y < m.y + 37.9 && m.y < l.y + 37.9)).toEqual([]);
          // another's line on the label
          expect(others.filter((m) => m.line.slice(1).some(([x1, y1], k) => Array.from({ length: 21 }, (__, t) => t / 20).some((t) => {
            const x = m.line[k][0] + (x1 - m.line[k][0]) * t, y = m.line[k][1] + (y1 - m.line[k][1]) * t;
            return x > l.x + 0.5 && x < l.x + l.w - 0.5 && y > l.y + 0.5 && y < l.y + 37.5;
          })))).toEqual([]);
        });
      }
    });

    it('gives a label beside the donut the least width it asks for', () => {
      // the one slice at the side has no room for 300px there: its label goes farther up or down
      const wide = layoutDonut(ring([50, 50]), 952, 698, 38, 400, () => 300).labels[0];
      const short = layoutDonut(ring([50, 50]), 952, 698, 38, 400, () => 100).labels[0];
      expect(wide.w).toBeGreaterThanOrEqual(300 - 1e-6);
      expect(Math.abs(wide.y + 19 - 349)).toBeGreaterThan(Math.abs(short.y + 19 - 349));
    });

    it('takes another size than it has where that is much better', () => {
      // the biggest donut leaves room for one label, a smaller one for two
      const segs = ring([60, 30, 20, 15, 12, 10, 9, 8]), least = () => 130;
      const best = layoutDonut(segs, 472, 451, 38, 200, least);
      expect(best.labels.length).toBeGreaterThan(1);
      expect(layoutDonut(segs, 472, 451, 38, 200, least, { d: 451 - 2 * 18.04, how: 'corners' }).d).toBeCloseTo(best.d, 6);
      // one from another window is no size for this one
      expect(layoutDonut(segs, 472, 451, 38, 200, least, { d: 2000, how: 'corners' }).d).toBeCloseTo(best.d, 6);
    });

    it('leaves a wide window its columns, and an upright one its rows', () => {
      const wide = layoutDonut(ring(many), 1390, 800, 38, 200);
      expect(new Set(column(wide.labels, 1).map((l) => l.x)).size).toBe(1);
      const upright = layoutDonut(ring(many), 952, 997, 38, 200);
      upright.labels.forEach((l) => expect(l.y + 38 <= upright.cy - upright.d / 2 || l.y >= upright.cy + upright.d / 2).toBe(true));
    });
  });

  describe('in an upright window', () => {
    const many = [22, 13, 9, 7, 6, 5, 4, 3, 2, 2, 1, 1, 1];

    it('puts the labels above and below, and the donut takes the width', () => {
      const at = layoutDonut(ring([30, 20, 30, 20]), 980, 1280, 38, 200);
      expect(at.d).toBe(980 - 2 * 28);
      const above = at.labels.filter((l) => l.y + 38 <= at.cy - at.d / 2);
      const below = at.labels.filter((l) => l.y >= at.cy + at.d / 2);
      // the slices of the upper half from the left, over the top, to the right; the lower half's likewise
      expect(keys(above)).toEqual(['hold:3', 'hold:0']);
      expect(keys(below)).toEqual(['hold:2', 'hold:1']);
    });

    it('keeps every label inside the window, apart from the others and from their lines', () => {
      for (const [w, h] of [[360, 740], [730, 900], [980, 1280], [1030, 1830]]) {
        const { labels } = layoutDonut(ring(many), w, h, 38, 200);
        expect(labels.length).toBeGreaterThanOrEqual(8);
        labels.forEach((l, i) => {
          expect(Math.min(l.x, l.y, w - l.x - l.w, h - l.y - 38)).toBeGreaterThanOrEqual(-1e-6);
          labels.forEach((m, j) => {
            if (i === j) return;
            expect(l.x < m.x + m.w && m.x < l.x + l.w && l.y < m.y + 37 && m.y < l.y + 37).toBe(false);
            // the last stretch of a line runs upright, past the labels nearer to the donut
            const [[x, y0], [, y1]] = m.line.slice(-2);
            expect(x > l.x && x < l.x + l.w && Math.min(y0, y1) < l.y + 37 && Math.max(y0, y1) > l.y + 1).toBe(false);
          });
        });
      }
    });

    it('drops the smallest labels rather than make the donut much smaller', () => {
      const at = layoutDonut(ring([...many, ...Array(60).fill(0.8)]), 980, 1280, 38, 200);
      expect(at.d).toBeGreaterThanOrEqual((980 - 2 * 28) * 0.88);
      expect(at.labels.length).toBeLessThan(73);
      expect(keys(at.labels)).toEqual(expect.arrayContaining(many.map((_, i) => 'hold:' + i)));
    });

    it('labels the only holding above', () => {
      const at = layoutDonut(ring([1]), 980, 1280, 38, 200);
      expect(at.labels).toHaveLength(1);
      expect(at.labels[0].y + 38).toBeLessThan(at.cy - at.d / 2);
    });
  });
});

describe('while the prices change', () => {
  /** the donut's sizes while every worth changes by up to `by`, 40 times over */
  const sizes = (shares: number[], w: number, h: number, by: number, keep: boolean) => {
    const least = (s: ArcSeg) => 120 + (Number(s.key.slice(5)) * 37) % 60;
    let was: DonutLayout | undefined, seed = 1, now = shares;
    const seen = new Set<number>();
    for (let step = 0; step < 40; step++) {
      const segs = ring(now);
      // numbers get a digit more or less as well
      was = layoutDonut(segs, w, h, 38, 200 + 7 * (step % 3), least, keep ? was : undefined);
      seen.add(Math.round(was.d));
      now = now.map((v) => v * (1 - by + 2 * by * ((seed = (seed * 16807) % 2147483647) / 2147483647)));
    }
    return seen.size;
  };
  const falling = (n: number, power: number) => Array.from({ length: n }, (_, i) => 60000 / Math.pow(i + 1, power));

  it.each([
    ['around it', falling(34, 1.2), 1400, 1200],
    ['in the columns beside it', falling(13, 1), 1244, 800],
    // a slice at the side comes to be above and below the middle in turn
    ['in the rows above and below it', Array(8).fill(1), 900, 1000],
  ])('keeps the size it has, the labels %s', (_, shares, w, h) => {
    expect(sizes(shares, w, h, 0.004, false)).toBeGreaterThan(1);
    expect(sizes(shares, w, h, 0.004, true)).toBe(1);
  });

  it('keeps the labels where they are until another place is clearly better', () => {
    const segs = ring(falling(13, 1));
    for (const [w, h] of [[1100, 800], [1000, 800], [980, 1280]]) {
      const at = layoutDonut(segs, w, h, 38, 200);
      expect(layoutDonut(segs, w, h, 38, 200, undefined, at)).toEqual(at);
    }
  });
});

describe('leastWidth', () => {
  it('is what the label says, a long name or number cut', () => {
    expect(leastWidth(80, 100)).toBe(100);
    expect(leastWidth(300, 100)).toBe(130);
    expect(leastWidth(300, 250)).toBe(170);
  });
});

describe('labelNumbers', () => {
  const width = (t: string) => t.length * 7;
  it('says as much as fits whole, never an amount cut short', () => {
    expect(labelNumbers('0.5 BTC', '12.0%', 200, width)).toBe('0.5 BTC · 12.0%');
    expect(labelNumbers('0.5 BTC', '12.0%', 104, width)).toBe('0.5 BTC');
    expect(labelNumbers('0.5 BTC', '12.0%', 48, width)).toBe('12.0%');
    // not even by a part of a pixel: the share would end in an ellipsis
    expect(labelNumbers('0.5 BTC', '12.0%', 104.7, width)).toBe('0.5 BTC');
  });
  it('says the share alone while amounts are hidden', () => {
    expect(labelNumbers('', '12.0%', 200, width)).toBe('12.0%');
  });
});
