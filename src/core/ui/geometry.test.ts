import { describe, expect, it } from 'vitest';
import { squarify, squarifyMin } from './geometry';

const area = (cells: { w: number; h: number }[]) => cells.reduce((s, c) => s + c.w * c.h, 0);

describe('squarifyMin', () => {
  it('lays a holding worth a tiny share out at least min px across, still filling the box', () => {
    // a $1 holding beside $12,000 ones: squarify makes it a sliver
    const items = [{ key: 'a', value: 6_000 }, { key: 'b', value: 6_000 }, { key: 'c', value: 1 }];
    const plain = squarify(items, 0, 0, 300, 400);
    expect(Math.min(plain[2].w, plain[2].h)).toBeLessThan(1);
    const cells = squarifyMin(items, 0, 0, 300, 400, 8);
    expect(Math.min(cells[2].w, cells[2].h)).toBeGreaterThanOrEqual(7.99);
    expect(area(cells)).toBeCloseTo(300 * 400, 3);
    // (the cells keep their own values)
    expect(cells.map((c) => c.value)).toEqual([6_000, 6_000, 1]);
  });

  it('lays several tiny ones out wide enough too', () => {
    const items = [{ key: 'a', value: 10_000 }, ...[1, 2, 3, 0.5].map((value, i) => ({ key: 't' + i, value }))];
    const cells = squarifyMin(items, 0, 0, 500, 300, 8);
    cells.slice(1).forEach((c) => expect(Math.min(c.w, c.h)).toBeGreaterThanOrEqual(7.99));
  });

  it('is squarify where every cell is wide enough already', () => {
    const items = [{ key: 'a', value: 3 }, { key: 'b', value: 2 }, { key: 'c', value: 1 }];
    expect(squarifyMin(items, 0, 0, 300, 200, 8)).toEqual(squarify(items, 0, 0, 300, 200));
  });
});
