import React from 'react';
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DonutLabels from './DonutLabels';
import type { ArcSeg } from '../../ui/portfolio';

/** the holdings' ring for these shares */
const ring = (shares: number[]): ArcSeg[] => {
  const total = shares.reduce((a, b) => a + b, 0);
  let acc = 0;
  return shares.map((usd, i) => {
    const a0 = acc;
    acc += (usd / total) * 360;
    return { a0, a1: acc, usd, pct: (usd / total) * 100, color: '#2a5', label: 'C' + i, key: 'hold:' + i, cur: 'C' + i, kind: 'crypto' };
  });
};

/** laid out in a w×h box (34px a label, 7px a character); the donut's sizes given, the last one first */
function labelled(w: number, h: number, sidesOnly: boolean) {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(w);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(h);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(34);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    { font: '', measureText: (t: string) => ({ width: t.length * 7 }) } as unknown as CanvasRenderingContext2D);
  const sizes: (number | undefined)[] = [];
  const { container } = render(
    <DonutLabels leafSegs={ring([40, 25, 15, 10, 6, 4])} hot={null} setHot={vi.fn()} hidden sidesOnly={sidesOnly}>
      {(size) => { sizes.unshift(size); return <div className="donut" />; }}
    </DonutLabels>,
  );
  return {
    labels: container.querySelectorAll('.dlabel:not(.dlabel--probe)').length,
    bare: !!container.querySelector('.dlabels--bare'),
    size: sizes[0],
  };
}

describe("the dashboard's donut labels (sidesOnly)", () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('stand beside the donut where they fit there', () => {
    const at = labelled(898, 420, true);
    expect(at.labels).toBeGreaterThan(0);
    expect(at.bare).toBe(false);
    expect(at.size).toBeGreaterThan(380);
  });

  it('leave the donut as it is without them where they would only fit around it, or not at all', () => {
    // (the expanded view would have them around it there)
    expect(labelled(700, 420, false).labels).toBeGreaterThan(0);
    expect(labelled(700, 420, true)).toEqual({ labels: 0, bare: true, size: undefined });
    expect(labelled(360, 420, true)).toEqual({ labels: 0, bare: true, size: undefined });
  });
});
