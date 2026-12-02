// dashboard/donutLayout.ts — where the expanded donut and its labels go: the donut in the middle, the
// labels of its holdings in a column on each side of it, each with a line from its slice.
import type { ArcSeg } from '../../ui/portfolio';
import { SLICE_GAP } from './DonutChart';

/** A slice gets a label from 0.2% of the total, if enough of it is seen (px, at the donut's edge): a line
 *  to a thinner one would seem to lead to its neighbour. */
export const MIN_LABEL_PCT = 0.2;
const MIN_SEEN = 1.5;

/** from the donut's edge to its labels: the lines' room */
const LEAD = 52;
/** a line leaves its slice straight out to a lane around the donut: the first one, and the widest step to
 *  the next (px). Lines pass over each other's slices in lanes of their own, so they never cross. */
const FIRST_LANE = 8, LANE_STEP = 3, MIN_LANE_STEP = 1.5;
/** the labels' column is no narrower than this, and no wider than it needs or than the second */
const MIN_LABEL_W = 170;
const MAX_LABEL_W = 320;
/** The labels never make the donut smaller than this (about the dashboard's): their numbers are shortened
 *  first, and in a narrow window the donut goes without labels. */
const ROOMY_D = 420;

type Point = [number, number];
export interface DonutLabel {
  seg: ArcSeg;
  /** right or left of the donut */
  side: 1 | -1;
  /** the middle of the label */
  y: number;
  /** the line from the slice to the label */
  line: Point[];
}
export interface DonutLayout {
  /** the donut's diameter, and its middle */
  d: number; cx: number; cy: number;
  /** the left edge of the right column (the left one mirrors it), and the columns' width */
  labelX: number; labelW: number;
  labels: DonutLabel[];
}

/** A labelled slice as its column sees it: `a` is the angle of its middle from the column's side (the
 *  middle of the side is 0, up is negative), so both columns are laid out the same way. */
interface Row { seg: ArcSeg; a: number }

/** The places nearest to `ideal` (in order) that are `step` apart and inside `h`, half a step from its
 *  edges: rows that would overlap share one block, centred on what they want. */
function spread(ideal: number[], step: number, h: number): number[] {
  const blocks: { sum: number; n: number }[] = [];
  ideal.forEach((y, i) => {
    let b = { sum: y - i * step, n: 1 };
    while (blocks.length && blocks[blocks.length - 1].sum / blocks[blocks.length - 1].n > b.sum / b.n) {
      const prev = blocks.pop() as { sum: number; n: number };
      b = { sum: prev.sum + b.sum, n: prev.n + b.n };
    }
    blocks.push(b);
  });
  const last = h - step / 2 - (ideal.length - 1) * step;
  return blocks.flatMap((b) => Array<number>(b.n).fill(Math.max(step / 2, Math.min(last, b.sum / b.n))))
    .map((y, i) => y + i * step);
}

/** The lines of a column, from the donut's middle and with its side to the right; null when there are more
 *  lanes than `room` px beyond the donut's edge take. `x`: where the lines turn to their labels, at `ys`. */
function route(rows: Row[], ys: number[], R: number, x: number, room: number): Point[][] | null {
  const n = rows.length, far = R + room;
  // closer to the donut where there is little room (a low window)
  const first = Math.min(FIRST_LANE, room * 0.45);
  /** The angle at which a line in the lane `r` leaves it for its label: the nearest one from which the
   *  label is seen past the donut (the slice's own, if it is seen from there). */
  const leave = (i: number, r: number) => {
    const to = Math.atan2(ys[i], x), seen = Math.acos(Math.min(1, r / Math.hypot(x, ys[i])));
    return Math.max(to - seen, Math.min(to + seen, rows[i].a));
  };
  /** the angle at which that line is out of all the lanes */
  const out = (i: number, r: number) => {
    const a = leave(i, r), px = r * Math.cos(a), py = r * Math.sin(a), dx = x - px, dy = ys[i] - py;
    const q = dx * dx + dy * dy, m = px * dx + py * dy;
    const t = Math.min(1, (-m + Math.sqrt(Math.max(0, m * m - q * (r * r - far * far)))) / q);
    return Math.atan2(py + t * dy, px + t * dx);
  };
  // A line that goes down over the slices under its own, around the donut or just leaving it, takes a lane
  // beyond theirs, and they leave theirs after it. The lines going up are the same, upside down.
  const lane = rows.map(() => 0);
  const over: [number, number][] = [];
  for (const way of [1, -1]) {
    const order = rows.map((_, i) => (way > 0 ? i : n - 1 - i));
    const end = rows.map((_, i) => way * Math.max(way * out(i, R + first), way * leave(i, far)));
    const passed = order.map((i, k) => order.slice(k + 1).filter((j) => {
      if (way * rows[j].a >= way * end[i]) return false;
      end[j] = way * Math.max(way * end[j], way * leave(i, far));
      return true;
    }));
    for (let k = n - 1; k >= 0; k--) for (const j of passed[k]) lane[order[k]] = Math.max(lane[order[k]], lane[j] + 1);
    order.forEach((i, k) => passed[k].forEach((j) => over.push([i, j])));
  }
  const most = Math.max(0, ...lane);
  const step = most ? Math.min(LANE_STEP, (room - first) / most) : 0;
  if (most && step < MIN_LANE_STEP) return null;
  const r = lane.map((k) => R + first + k * step);
  const to = r.map((radius, i) => leave(i, radius));
  for (const [i, j] of over) to[j] = rows[j].a > rows[i].a ? Math.max(to[j], to[i]) : Math.min(to[j], to[i]);

  const at = (angle: number, radius: number): Point => [radius * Math.cos(angle), radius * Math.sin(angle)];
  return rows.map(({ a }, i) => {
    // around the donut in steps of 2° at most
    const turns = Math.ceil(Math.abs(to[i] - a) / (Math.PI / 90));
    const around = Array.from({ length: turns }, (_, k) => at(a + ((to[i] - a) * (k + 1)) / turns, r[i]));
    return [at(a, R + 2), at(a, r[i]), ...around, [x, ys[i]]];
  });
}

/** Lays out `segs` (the holdings' ring) in `w`×`h` px. `rowH`: a label's height with the space under it;
 *  `need`: the width of the widest label's numbers. */
export function layoutDonut(segs: ArcSeg[], w: number, h: number, rowH: number, need: number): DonutLayout {
  const cx = w / 2, cy = h / 2;
  // room above and below for the lines of the slices there
  const pad = Math.min(28, Math.max(12, h * 0.04));
  const plain = Math.max(0, Math.min(w, h - 2 * pad));
  const roomy = Math.min(plain, ROOMY_D);
  const widest = Math.max(MIN_LABEL_W, (w - roomy) / 2 - LEAD);
  const d = Math.min(plain, w - 2 * (LEAD + Math.min(Math.max(need, MIN_LABEL_W), widest)));
  if (d < roomy) return { d: plain, cx, cy, labelX: w, labelW: 0, labels: [] };

  const R = d / 2;
  const seen = segs.filter((s) => s.pct >= MIN_LABEL_PCT && (s.pct / 100) * Math.PI * d - SLICE_GAP >= MIN_SEEN);
  // the middle of a slice, in degrees from the top; the only one is labelled on the right
  const mid = (s: ArcSeg) => (s.a1 - s.a0 > 359.9 ? 90 : (s.a0 + s.a1) / 2);

  const column = (side: 1 | -1): DonutLabel[] => {
    const rows: Row[] = seen.filter((s) => (mid(s) < 180 ? 1 : -1) === side)
      .map((seg) => ({ seg, a: ((side > 0 ? mid(seg) - 90 : 270 - mid(seg)) * Math.PI) / 180 }))
      .sort((p, q) => p.a - q.a);
    // The biggest ones stay: no more than the column holds (a low window), and no more than have room for
    // their lines around the donut.
    for (;;) {
      const ys = rows.length * rowH <= h ? spread(rows.map((p) => cy + R * Math.sin(p.a)), rowH, h).map((y) => y - cy) : null;
      const x = R + LEAD - 8;
      const lines = ys && route(rows, ys, R, x - 10, pad - 1);
      if (ys && lines) {
        return rows.map(({ seg }, i) => ({
          seg, side, y: cy + ys[i],
          line: [...lines[i], [x, ys[i]] as Point].map(([px, py]): Point => [cx + side * px, cy + py]),
        }));
      }
      rows.splice(rows.reduce((min, p, i) => (p.seg.usd < rows[min].seg.usd ? i : min), 0), 1);
    }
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
