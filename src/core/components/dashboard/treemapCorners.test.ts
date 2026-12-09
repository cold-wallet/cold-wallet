import { describe, expect, it } from 'vitest';
import { outerCorners } from './treemapFit';

// a chart 300×200: only its own corners are round, on the tiles there
describe("the treemap's round corners", () => {
  it('are those of a tile at the chart\'s corners, on the outer side only', () => {
    expect(outerCorners({ x: 0, y: 0, w: 100, h: 50 }, 300, 200)).toEqual({ borderTopLeftRadius: 'var(--tm-r)' });
    expect(outerCorners({ x: 200, y: 150, w: 100, h: 50 }, 300, 200)).toEqual({ borderBottomRightRadius: 'var(--tm-r)' });
  });

  it('are two for a tile as wide as the chart, none for one inside or on an edge only', () => {
    expect(outerCorners({ x: 0, y: 0, w: 300, h: 50 }, 300, 200)).toEqual({ borderTopLeftRadius: 'var(--tm-r)', borderTopRightRadius: 'var(--tm-r)' });
    expect(outerCorners({ x: 100, y: 50, w: 100, h: 50 }, 300, 200)).toEqual({});
    expect(outerCorners({ x: 100, y: 0, w: 100, h: 50 }, 300, 200)).toEqual({});
  });

  it('takes an edge a fraction of a pixel off as the edge (the layout\'s sums)', () => {
    expect(outerCorners({ x: 0.2, y: 0, w: 299.9, h: 200 }, 300, 200)).toEqual({
      borderTopLeftRadius: 'var(--tm-r)', borderTopRightRadius: 'var(--tm-r)',
      borderBottomLeftRadius: 'var(--tm-r)', borderBottomRightRadius: 'var(--tm-r)',
    });
  });
});
