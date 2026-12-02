// components/dashboard/donutRings.ts — which rings and slices the donut draws (DonutChart, and the
// expanded view: its subtitle names the rings, its list follows only a slice that is drawn).
import type { ArcSeg } from '../../ui/portfolio';

export type RingLevel = 'type' | 'cur' | 'leaf';
export interface DonutRing { level: RingLevel; segs: ArcSeg[] }

/** a segment worth something: one worth nothing takes no room and counts for no ring */
const drawn = (s: ArcSeg) => s.a1 - s.a0 > 0.01;

/** The rings drawn, inner → outer, with the slices drawn in each. A ring earns its place only when it
 *  groups holdings the ring outside it keeps separate: ≥2 segments AND fewer than the finer ring.
 *  The holdings' ring is always drawn. */
export function donutRings(typeSegs: ArcSeg[], curSegs: ArcSeg[], leafSegs: ArcSeg[]): DonutRing[] {
  const type = typeSegs.filter(drawn), cur = curSegs.filter(drawn), leaf = leafSegs.filter(drawn);
  const rings: DonutRing[] = [];
  if (type.length >= 2 && type.length < cur.length) rings.push({ level: 'type', segs: type });
  if (cur.length >= 2 && cur.length < leaf.length) rings.push({ level: 'cur', segs: cur });
  rings.push({ level: 'leaf', segs: leaf });
  return rings;
}
