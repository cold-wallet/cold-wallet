// components/dashboard/donutRings.ts — which rings the donut draws (DonutChart, and the expanded
// view's subtitle that names them).
import type { ArcSeg } from '../../ui/portfolio';

export type RingLevel = 'type' | 'cur' | 'leaf';

/** a segment worth something: one worth nothing takes no room and counts for no ring */
export const drawn = (s: ArcSeg) => s.a1 - s.a0 > 0.01;

/** The rings drawn, inner → outer. A ring earns its place only when it groups holdings the ring
 *  outside it keeps separate: ≥2 segments AND fewer than the finer ring. The holdings' ring is
 *  always drawn. */
export function ringLevels(typeSegs: ArcSeg[], curSegs: ArcSeg[], leafSegs: ArcSeg[]): RingLevel[] {
  const n = (segs: ArcSeg[]) => segs.filter(drawn).length;
  const nLeaf = n(leafSegs), nCur = n(curSegs), nType = n(typeSegs);
  return [
    ...(nType >= 2 && nType < nCur ? ['type' as const] : []),
    ...(nCur >= 2 && nCur < nLeaf ? ['cur' as const] : []),
    'leaf',
  ];
}
