// dashboard/donutLayout.ts — where the expanded donut and its labels go. In a wide window the labels of its
// holdings stand in a column on each side of the donut; in an upright one they stand above and below it; in
// one about as wide as high they stand around it, in the window's corners. Whichever leaves the donut more
// room. Each label has a line from its slice.
import type { ArcSeg } from '../../ui/portfolio';
import type { Rect } from '../../utils/cssPixels';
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
/** a column of labels: no narrower than this, as wide as most names need where there is room (the numbers
 *  are shorter), and no wider than the last */
const MIN_LABEL_W = 170;
const NAME_W = 182;
const MAX_LABEL_W = 320;
/** The labels never make the donut smaller than this (about the dashboard's): their numbers are shortened
 *  first, and in a narrow window the donut goes without labels. */
const ROOMY_D = 420;

type Point = [number, number];
export interface DonutLabel {
  seg: ArcSeg;
  /** its box: as high as a row */
  x: number; y: number; w: number;
  /** the text stands at the box's right edge (the column left of the donut) */
  right?: boolean;
  /** the line from the slice to the label */
  line: Point[];
}
export interface DonutLayout {
  /** the donut's diameter, and its middle */
  d: number; cx: number; cy: number;
  labels: DonutLabel[];
  /** where the labels stand (none: there is room for the donut alone) */
  how?: 'sides' | 'rows' | 'corners';
}

/** The prices change the slices a little all the time, and the donut shouldn't grow, shrink or have its labels
 *  moved with them: what it has is kept until something else is better by this share of it. */
const STAY = 0.06;

/** A labelled slice as its side sees it: `a` is the angle of its middle from the middle of the side (right,
 *  left, above or below), so that every side is laid out the same way. */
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

/** The lines of a side, from the donut's middle and with the side turned to the right; null when there are
 *  more lanes than `room` px beyond the donut's edge take. `xs`: where the lines turn to their labels, at `ys`. */
function route(rows: Row[], ys: number[], R: number, xs: number[], room: number): Point[][] | null {
  const n = rows.length, far = R + room;
  // closer to the donut where there is little room (a low window)
  const first = Math.min(FIRST_LANE, room * 0.45);
  /** The angle at which a line in the lane `r` leaves it for its label: the nearest one from which the
   *  label is seen past the donut (the slice's own, if it is seen from there). */
  const leave = (i: number, r: number) => {
    const to = Math.atan2(ys[i], xs[i]), seen = Math.acos(Math.min(1, r / Math.hypot(xs[i], ys[i])));
    return Math.max(to - seen, Math.min(to + seen, rows[i].a));
  };
  /** the angle at which that line is out of all the lanes */
  const out = (i: number, r: number) => {
    const a = leave(i, r), px = r * Math.cos(a), py = r * Math.sin(a), dx = xs[i] - px, dy = ys[i] - py;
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
    return [at(a, R + 2), at(a, r[i]), ...around, [xs[i], ys[i]]];
  });
}

const degrees = (d: number) => (d * Math.PI) / 180;
/** the middle of a slice, in degrees from the top; the only one is labelled at `alone` */
const mid = (s: ArcSeg, alone: number) => (s.a1 - s.a0 > 359.9 ? alone : (s.a0 + s.a1) / 2);
// (by the slice as drawn: a tiny one is drawn wider than its share, see sliceDegrees)
const seenOn = (segs: ArcSeg[], d: number) =>
  segs.filter((s) => s.pct >= MIN_LABEL_PCT && ((s.a1 - s.a0) / 360) * Math.PI * d - SLICE_GAP >= MIN_SEEN);
/** drops the smallest of `rows` */
const dropSmallest = (rows: Row[]) => {
  rows.splice(rows.reduce((min, p, i) => (p.seg.usd < rows[min].seg.usd ? i : min), 0), 1);
};

/** The labels in a column on each side; null when they leave the donut too little room. `was`: the donut's
 *  width so far, if its labels stood here (the same in the other two). */
function beside(segs: ArcSeg[], w: number, h: number, rowH: number, need: number, pad: number, was?: number): DonutLayout | null {
  const cx = w / 2, cy = h / 2;
  const plain = Math.min(w, h - 2 * pad);
  const roomy = Math.min(plain, ROOMY_D);
  const widest = Math.max(MIN_LABEL_W, (w - roomy) / 2 - LEAD);
  const best = Math.min(plain, w - 2 * (LEAD + Math.min(Math.max(need, NAME_W), widest)));
  // (a pixel less is as good: the dashboard's card at 912px wide, a Surface Pro upright, falls short by less)
  if (best < roomy - 1) return null;
  const d = was && was >= roomy && was <= plain && Math.abs(was - best) <= best * STAY ? was : best;

  const R = d / 2;
  const labelW = Math.min(MAX_LABEL_W, (w - d) / 2 - LEAD);
  const column = (side: 1 | -1): DonutLabel[] => {
    const rows: Row[] = seenOn(segs, d).filter((s) => (mid(s, 90) < 180 ? 1 : -1) === side)
      .map((seg) => ({ seg, a: degrees(side > 0 ? mid(seg, 90) - 90 : 270 - mid(seg, 90)) }))
      .sort((p, q) => p.a - q.a);
    // The biggest ones stay: no more than the column holds (a low window), and no more than have room for
    // their lines around the donut.
    for (;;) {
      const ys = rows.length * rowH <= h ? spread(rows.map((p) => cy + R * Math.sin(p.a)), rowH, h).map((y) => y - cy) : null;
      const x = R + LEAD - 8;
      const lines = ys && route(rows, ys, R, ys.map(() => x - 10), pad - 1);
      if (ys && lines) {
        return rows.map(({ seg }, i) => ({
          seg, y: cy + ys[i] - rowH / 2, w: labelW, right: side < 0,
          x: side > 0 ? cx + R + LEAD : cx - R - LEAD - labelW,
          line: [...lines[i], [x, ys[i]] as Point].map(([px, py]): Point => [cx + side * px, cy + py]),
        }));
      }
      dropSmallest(rows);
    }
  };
  return { d, cx, cy, labels: [...column(1), ...column(-1)], how: 'sides' };
}

/** from the donut's edge to the labels above and below it */
const RISE = 46;
/** a label's line runs up its left side: the text's distance from it, the step from one label's line to
 *  that of the label under it, and the space between columns */
const FLAG = 8, STAIR = 12, COL_GAP = 18;
/** The rows may take this share of the donut's width, no more: the smallest labels go first. */
const ROWS_TAKE = 0.12;
/** To keep the donut's size, this share of the labels may go as well, the smallest ones (2 where there are few). */
const STAY_LABELS = 0.25;

/** The labels in rows above and below; null when they leave the donut too little room. */
function aboveAndBelow(segs: ArcSeg[], w: number, h: number, rowH: number, need: number, was?: number): DonutLayout | null {
  // room beside the donut for the lines of the slices there
  const pad = Math.min(28, Math.max(12, w * 0.03));
  const full = Math.min(w - 2 * pad, h - 2 * (RISE + rowH));
  const least = full * (1 - ROWS_TAKE);
  if (least < Math.min(w, h, ROOMY_D) * 0.8) return null;
  // above: from the left, over the top, to the right; below: the same under the donut
  const all = ([1, -1] as const).map((up) => seenOn(segs, least)
    .map((seg) => { const m = mid(seg, 0); return { seg, a: up > 0 ? (m > 180 ? m - 360 : m) : 180 - m }; })
    .filter(({ a }) => (up > 0 ? a >= -90 && a < 90 : a > -90 && a <= 90))
    .map(({ seg, a }): Row => ({ seg, a: degrees(a) }))
    .sort((p, q) => p.a - q.a));
  const wide = Math.max(need, NAME_W);
  const columns = (rows: number) => Math.max(2, Math.floor((w + COL_GAP) / (wide + FLAG + STAIR * (rows - 1) + COL_GAP)));
  const height = (n: number, rows: number) => (n ? RISE + Math.ceil(n / columns(rows)) * rowH : pad);
  const size = (rows: number) => {
    const [a, b] = all.map((half) => height(Math.min(half.length, rows * columns(rows)), rows));
    return Math.min(w - 2 * pad, h - a - b);
  };
  /** as many rows as leave the donut `min` px, and the labels that fit in them */
  const fit = (min: number) => {
    let rows = 1;
    while (all.some((half) => half.length > rows * columns(rows)) && size(rows + 1) >= min) rows++;
    const cols = columns(rows);
    const halves = all.map((half) => {
      const fits = [...half];
      while (fits.length > rows * cols) dropSmallest(fits);
      return fits;
    });
    return { rows, cols, halves, d: size(rows), count: halves[0].length + halves[1].length };
  };
  let best = fit(least);
  if (was && was !== best.d && was >= best.d * (1 - ROWS_TAKE)) {
    const same = fit(was - 1e-6);
    if (same.d >= was - 1e-6 && same.count >= best.count - Math.max(2, best.count * STAY_LABELS)) best = { ...same, d: was };
  }
  const { rows, cols, halves, d } = best, R = d / 2, cx = w / 2;
  const [top, bottom] = halves.map((half) => height(half.length, rows));
  const cy = (h - top - d - bottom) / 2 + top + R;
  const colW = Math.min(w / cols, MAX_LABEL_W + COL_GAP);

  const side = (half: Row[], up: 1 | -1): DonutLabel[] => {
    for (;;) {
      if (!half.length) return [];
      const deep = Math.ceil(half.length / cols);
      const used = Math.ceil(half.length / deep);
      // the labels in the order of their slices, a column after another, as even as they go
      const groups = Array.from({ length: used }, (_, c) =>
        half.slice(Math.round((c * half.length) / used), Math.round(((c + 1) * half.length) / used)));
      const mids = spread(groups.map((g) => cx + g.reduce((sum, p) => sum + R * Math.sin(p.a), 0) / g.length), colW, w);
      const put = groups.flatMap((g, c) => g.map((p, i) => ({
        seg: p.seg,
        // its line on the left, and the farther from the donut the further left, so that it passes the others
        x: mids[c] - colW / 2 + 1 + i * STAIR,
        row: g.length - 1 - i,
        w: colW - COL_GAP - FLAG - i * STAIR,
      })));
      const xs = put.map((p) => p.x - cx);
      const lines = route(half, xs, R, xs.map(() => R + RISE - 10), pad - 1);
      if (lines) {
        return put.map((p, i) => {
          const near = R + RISE + p.row * rowH;
          return {
            seg: p.seg, x: p.x + FLAG, w: p.w, y: up > 0 ? cy - near - rowH : cy + near,
            line: [...lines[i], [R + RISE - 10, xs[i]] as Point, [near + rowH - 5, xs[i]] as Point]
              .map(([px, py]): Point => [cx + py, cy - up * px]),
          };
        });
      }
      dropSmallest(half);
    }
  };
  return { d, cx, cy, labels: [...side(halves[0], 1), ...side(halves[1], -1)], how: 'rows' };
}

/** The labels around the donut stand this far from its edge; their lines stay nearer, but for the last bit to
 *  the text. */
const AROUND = 26, TICK = 8;
/** a label there: its name may be cut to this, its numbers to this */
const SHORT_NAME_W = 130, SHORT_NUMBERS_W = 170;
/** The room a label around the donut has at least, for a name and numbers this wide. */
export const leastWidth = (name: number, numbers: number) =>
  Math.max(Math.min(name, SHORT_NAME_W), Math.min(numbers, SHORT_NUMBERS_W));
/** The donut may be smaller by this share than it could, to have more labels and shorter lines. What they weigh
 *  against its size: all the labels, and lines that lead their labels a radius away (a few such lines weigh
 *  little, also where there are few labels). */
const AROUND_TAKE = 0.2, ALL_LABELS = 0.6, FAR_LABELS = 1, FEW = 12;
/** The size it has is kept until another weighs less by this: a label more or less, where there are few. */
const STAY_COST = 0.15;

/** The labels along the circle, most of them in the corners; null when there is no room for any. */
function around(segs: ArcSeg[], w: number, h: number, rowH: number, least: (s: ArcSeg) => number, pad: number,
                was?: number): DonutLayout | null {
  const cx = w / 2, cy = h / 2;
  const plain = Math.min(w, h) - 2 * pad;
  const gap = Math.min(AROUND, pad + 4);

  const ofSize = (d: number) => {
    const R = d / 2, G = R + gap;
    // Every line stays inside the circle `G` until it is level with its label, and every label outside it: a
    // line never passes over another's label. A row begins where its corner next to the circle is out of it.
    const begin = (y: number) => Math.sqrt(Math.max(0, G * G - Math.max(0, Math.abs(y) - rowH / 2) ** 2)) + TICK;
    // the farthest row: inside the window, and still beside the circle
    const top = Math.min(h / 2 - rowH / 2, G * 0.99);
    /** how far from the middle a label has enough room */
    const from = (s: ArcSeg) => {
      const x = w / 2 - least(s) - TICK;
      return x < 0 ? Infinity : rowH / 2 + Math.sqrt(Math.max(0, G * G - x * x));
    };
    const shown = seenOn(segs, d);
    let off = 0, count = 0;

    /** The rows above the middle (`ys` < 0), from the top: where they want to be, or farther from the
     *  middle where a label needs the room. Null: not all fit. */
    const above = (rows: Row[]): number[] | null => {
      const ys = spread(rows.map((p) => G * Math.sin(p.a) + top + rowH / 2), rowH, top + rowH / 2).map((y) => y - top - rowH / 2);
      for (let i = rows.length - 1; i >= 0; i--) ys[i] = Math.min(ys[i], -from(rows[i].seg), i < rows.length - 1 ? ys[i + 1] - rowH : 0);
      return rows.length && ys[0] < -top - 1e-6 ? null : ys;
    };
    const below = (rows: Row[]) => above(rows.map((p) => ({ seg: p.seg, a: -p.a })).reverse())?.map((y) => -y).reverse();

    const side = (dir: 1 | -1): DonutLabel[] => {
      const rows: Row[] = shown.filter((s) => (mid(s, 45) < 180 ? 1 : -1) === dir)
        .map((seg) => ({ seg, a: degrees(dir > 0 ? mid(seg, 45) - 90 : 270 - mid(seg, 45)) }))
        .sort((p, q) => p.a - q.a);
      // no more than fit above and below the middle, whatever their widths
      const most = 2 * (Math.floor((top - rowH / 2) / rowH) + 1);
      while (rows.length > most) dropSmallest(rows);
      while (rows.length) {
        // how many of them go above the middle: as near to their slices as they get
        let ys: number[] | null = null, away = Infinity;
        for (let k = 0; k <= rows.length; k++) {
          const up = above(rows.slice(0, k)), down = up && below(rows.slice(k));
          if (!up || !down) continue;
          const all = [...up, ...down];
          const sum = all.reduce((acc, y, i) => acc + (y - G * Math.sin(rows[i].a)) ** 2, 0);
          if (sum < away) { ys = all; away = sum; }
        }
        const turn = ys?.map((y) => Math.sqrt(G * G - y * y));
        const lines = ys && turn && route(rows, ys, R, turn, Math.min(gap - 6, pad - 1));
        if (ys && lines) {
          const at = ys;
          count += rows.length;
          off += at.reduce((acc, y, i) => acc + Math.abs(y - G * Math.sin(rows[i].a)) / R, 0);
          return rows.map(({ seg }, i) => {
            const x = begin(at[i]), width = Math.min(MAX_LABEL_W, w / 2 - x);
            return {
              seg, y: cy + at[i] - rowH / 2, w: width, right: dir < 0, x: dir > 0 ? cx + x : cx - x - width,
              line: [...lines[i], [x - 4, at[i]] as Point].map(([px, py]): Point => [cx + dir * px, cy + py]),
            };
          });
        }
        dropSmallest(rows);
      }
      return [];
    };
    const labels = [...side(1), ...side(-1)];
    const n = Math.max(1, shown.length);
    return { d, cx, cy, labels, cost: 1 - d / plain + ALL_LABELS * (1 - count / n) + FAR_LABELS * (off / Math.max(FEW, n)) };
  };

  let best: ReturnType<typeof ofSize> | null = null;
  for (let take = 0; take <= AROUND_TAKE + 1e-9; take += 0.02) {
    // a smaller one can't weigh less than its size
    if (best && take >= best.cost) break;
    const at = ofSize(plain * (1 - take));
    if (at.labels.length && (!best || at.cost < best.cost)) best = at;
  }
  if (was && was !== best?.d && was <= plain && was >= plain * (1 - AROUND_TAKE) - 1e-6) {
    const same = ofSize(was);
    // also where its last label has just gone: it may be back with the next prices
    if (!best || (same.labels.length && same.cost <= best.cost + STAY_COST)) best = same;
  }
  return best && { d: best.d, cx, cy, labels: best.labels, how: 'corners' };
}

/** The labels go around the donut only where that makes it bigger by this much. */
const WORTH = 1.04;

/** Lays out `segs` (the holdings' ring) in `w`×`h` px. `rowH`: a label's height with the space under it;
 *  `need`: the width of the widest label's numbers; `least`: the least width of a label (leastWidth); `was`:
 *  the layout so far, of the same holdings in the same room. */
export function layoutDonut(segs: ArcSeg[], w: number, h: number, rowH: number, need: number,
                            least: (s: ArcSeg) => number = () => SHORT_NAME_W, was?: Pick<DonutLayout, 'd' | 'how'>): DonutLayout {
  // room above and below for the lines of the slices there
  const pad = Math.min(28, Math.max(12, h * 0.04));
  const its = (how: DonutLayout['how']) => (was?.how === how ? was?.d : undefined);
  // what the labels' place is worth: the one they have, a bit more
  const worth = (l: DonutLayout) => l.d * (was?.how === l.how ? 1 + STAY : 1);
  const sides = beside(segs, w, h, rowH, need, pad, its('sides'));
  const rows = h > w ? aboveAndBelow(segs, w, h, rowH, need, its('rows')) : null;
  const straight = sides && rows ? (worth(rows) > worth(sides) ? rows : sides) : sides ?? rows;
  // the biggest donut there is
  const most = Math.min(w, h) - 2 * pad;
  if (h <= w && (!straight || most * (1 + STAY) > worth(straight) * WORTH)) {
    const corners = around(segs, w, h, rowH, least, pad, its('corners'));
    if (corners && (!straight || worth(corners) > worth(straight) * WORTH)) return corners;
  }
  return straight ?? { d: Math.max(0, Math.min(w, h - 2 * pad)), cx: w / 2, cy: h / 2, labels: [] };
}

/** What a label says under the holding's name: as much as fits whole, an amount is never cut short. */
export function labelNumbers(amount: string, share: string, room: number, width: (text: string) => number): string {
  const tries = amount ? [amount + ' · ' + share, amount] : [];
  // `room` is computed: a hair under the width it was meant for is still that width
  return tries.find((t) => width(t) <= room + 0.01) ?? share;
}

/** Whether every line of the centre is inside the hole, of radius `r` px around the donut's centre. */
export function insideHole(donut: Rect, lines: Rect[], r: number): boolean {
  const cx = donut.left + donut.width / 2, cy = donut.top + donut.height / 2;
  return lines.every((l) => [l.left, l.right].every((x) => [l.top, l.bottom].every((y) => Math.hypot(x - cx, y - cy) <= r)));
}

/** How wide the hole is, of radius `r` px around the donut's centre, all along the height of `line`: at its
 *  edge farther from the centre (0 where that is out of the hole). */
export function holeWidthAt(donut: Rect, line: Rect, r: number): number {
  const cy = donut.top + donut.height / 2;
  const dy = Math.max(Math.abs(line.top - cy), Math.abs(line.bottom - cy));
  return dy >= r ? 0 : 2 * Math.sqrt(r * r - dy * dy);
}

/** A holding's name on two lines, where it is too long for one: its name over its source ("Futures USD-M" /
 *  "Binance"); one with no source, or only that, by its words parted nearest the middle ("Earning Flexible" /
 *  "1.366%"); null where that is one word. */
export function nameLines(name: string, src: string): [string, string] | null {
  if (name && src) return [name, src];
  const text = name || src;
  const spaces = [...text.matchAll(/ /g)].map((m) => m.index as number);
  if (!spaces.length) return null;
  const mid = spaces.reduce((a, b) => (Math.abs(b - text.length / 2) < Math.abs(a - text.length / 2) ? b : a));
  return [text.slice(0, mid), text.slice(mid + 1)];
}
