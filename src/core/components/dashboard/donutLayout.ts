// dashboard/donutLayout.ts — where the expanded donut and its labels go: the donut in the middle, the
// labels of its holdings in a column on each side of it, each with a line from its slice.
import type { ArcSeg } from '../../ui/portfolio';

/** A thinner slice (0.5% of the total) gets no label: it can hardly be seen, so its line would seem to
 *  lead to its neighbour. */
export const MIN_LABEL_PCT = 0.5;

/** from the donut's edge to its labels: the lines' room */
const LEAD = 44;
/** the labels' column is no narrower than this, and no wider than it needs or than the second */
const MIN_LABEL_W = 170;
const MAX_LABEL_W = 320;
/** The labels take no width from a donut of this size: their numbers are shortened instead. */
const ROOMY_D = 420;
/** A donut this small goes without labels instead of shrinking further (a narrow window). */
const SMALL_D = 300;

export interface DonutLabel {
  seg: ArcSeg;
  /** right or left of the donut */
  side: 1 | -1;
  /** the middle of the label */
  y: number;
  /** the line from the slice to the label */
  line: [number, number][];
}
export interface DonutLayout {
  /** the donut's diameter, and its middle */
  d: number; cx: number; cy: number;
  /** the left edge of the right column (the left one mirrors it), and the columns' width */
  labelX: number; labelW: number;
  labels: DonutLabel[];
}

/** Lays out `segs` (the holdings' ring) in `w`×`h` px. `rowH`: a label's height with the space under it;
 *  `need`: the width of the widest label's numbers. */
export function layoutDonut(segs: ArcSeg[], w: number, h: number, rowH: number, need: number): DonutLayout {
  const cx = w / 2, cy = h / 2;
  // room above and below for the lines of the slices there
  const pad = Math.min(28, Math.max(10, h * 0.04));
  const plain = Math.max(0, Math.min(w, h - 2 * pad));
  const widest = Math.max(MIN_LABEL_W, (w - Math.min(plain, ROOMY_D)) / 2 - LEAD);
  const d = Math.min(plain, w - 2 * (LEAD + Math.min(Math.max(need, MIN_LABEL_W), widest)));
  if (d < Math.min(plain, SMALL_D)) return { d: plain, cx, cy, labelX: w, labelW: 0, labels: [] };

  const R = d / 2;
  const at = segs.filter((s) => s.pct >= MIN_LABEL_PCT).map((seg) => {
    const a = (((seg.a0 + seg.a1) / 2 - 90) * Math.PI) / 180;
    return { seg, x: Math.cos(a), y: Math.sin(a) };
  });
  const column = (side: 1 | -1): DonutLabel[] => {
    let rows = at.filter((p) => (p.x >= 0 ? 1 : -1) === side);
    // more than the column holds (a low window): the biggest ones stay
    const fit = Math.max(0, Math.floor(h / rowH));
    if (rows.length > fit) rows = rows.sort((a, b) => b.seg.usd - a.seg.usd).slice(0, fit);
    rows.sort((a, b) => a.y - b.y);
    // each beside its slice, then apart from the one above it, then up from the bottom edge
    const ys = rows.map((p) => cy + p.y * R);
    for (let i = 0; i < ys.length; i++) ys[i] = Math.max(ys[i], i ? ys[i - 1] + rowH : rowH / 2);
    for (let i = ys.length - 1; i >= 0; i--) ys[i] = Math.min(ys[i], i === ys.length - 1 ? h - rowH / 2 : ys[i + 1] - rowH);
    const end = cx + side * (R + LEAD - 8);
    return rows.map((p, i) => ({
      seg: p.seg, side, y: ys[i],
      line: [
        [cx + p.x * (R + 2), cy + p.y * (R + 2)],
        [cx + p.x * (R + pad * 0.6), cy + p.y * (R + pad * 0.6)],
        [end - side * 10, ys[i]],
        [end, ys[i]],
      ],
    }));
  };
  return {
    d, cx, cy, labelX: cx + R + LEAD, labelW: Math.min(MAX_LABEL_W, (w - d) / 2 - LEAD),
    labels: [...column(1), ...column(-1)],
  };
}

/** What a label says under the holding's name: as much as fits whole, an amount is never cut short. */
export function labelNumbers(amount: string, usd: string, share: string, room: number, width: (text: string) => number): string {
  const tries = [[amount, usd, share], [usd, share]].map((t) => t.filter(Boolean).join(' · '));
  // half a pixel for rounding
  return tries.find((t) => width(t) <= room + 0.5) ?? share;
}
