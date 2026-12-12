// components/dashboard/historyAxis.ts — the History view's axes: where the dates and the sums go along
// them and what they say, and which of the points are drawn (no more than the chart has pixels for).

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

/** A step of the time axis: hours and days by their length, months and years by the calendar's. */
interface TimeStep { unit: 'hour' | 'day' | 'month' | 'year'; n: number; ms: number }
const STEPS: TimeStep[] = [
  ...[1, 2, 3, 6, 12].map((n): TimeStep => ({unit: 'hour', n, ms: n * HOUR})),
  ...[1, 2, 7, 14].map((n): TimeStep => ({unit: 'day', n, ms: n * DAY})),
  ...[1, 2, 3, 6].map((n): TimeStep => ({unit: 'month', n, ms: n * 30.4 * DAY})),
  ...[1, 2, 5, 10].map((n): TimeStep => ({unit: 'year', n, ms: n * 365 * DAY})),
];

const dayMonth = new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'short'});
const monthOnly = new Intl.DateTimeFormat('en-GB', {month: 'short'});
const time = new Intl.DateTimeFormat('en-GB', {hour: '2-digit', minute: '2-digit', hour12: false});
const fullDate = new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'short', year: 'numeric'});

export interface Tick { at: number; label: string }

/** The first tick at or after `t` for `step`, in the device's time: on the hour, at midnight, on a Monday
 *  (weeks), on the 1st (months), on the 1st of January (years), at a multiple of the step. */
function firstTick(t: number, step: TimeStep): Date {
  const d = new Date(t);
  if (step.unit === 'hour') {
    d.setMinutes(0, 0, 0);
    while (d.getTime() < t || d.getHours() % step.n) d.setHours(d.getHours() + 1);
  } else if (step.unit === 'day') {
    d.setHours(0, 0, 0, 0);
    const fits = (x: Date) => (step.n === 7 || step.n === 14 ? x.getDay() === 1 : (x.getDate() - 1) % step.n === 0);
    while (d.getTime() < t || !fits(d)) d.setDate(d.getDate() + 1);
  } else if (step.unit === 'month') {
    d.setHours(0, 0, 0, 0);
    d.setDate(1);
    while (d.getTime() < t || d.getMonth() % step.n) d.setMonth(d.getMonth() + 1);
  } else {
    d.setHours(0, 0, 0, 0);
    d.setMonth(0, 1);
    while (d.getTime() < t || d.getFullYear() % step.n) d.setFullYear(d.getFullYear() + 1);
  }
  return d;
}

function next(d: Date, step: TimeStep): Date {
  const n = new Date(d);
  if (step.unit === 'hour') n.setHours(n.getHours() + step.n);
  else if (step.unit === 'day') n.setDate(n.getDate() + step.n);
  else if (step.unit === 'month') n.setMonth(n.getMonth() + step.n);
  else n.setFullYear(n.getFullYear() + step.n);
  return n;
}

function tickLabel(d: Date, step: TimeStep): string {
  if (step.unit === 'hour') return d.getHours() === 0 ? dayMonth.format(d) : time.format(d);
  if (step.unit === 'day') return dayMonth.format(d);
  // (January says the year: where one ends and the next begins)
  if (step.unit === 'month') return d.getMonth() === 0 ? String(d.getFullYear()) : monthOnly.format(d);
  return String(d.getFullYear());
}

/** The dates along the time axis from `start` to `end`: as many as `most` at most, the step the shortest
 *  that keeps to it. */
export function timeTicks(start: number, end: number, most: number): Tick[] {
  if (!(end > start) || most < 1) return [];
  const step = STEPS.find((s) => (end - start) / s.ms <= most) ?? STEPS[STEPS.length - 1];
  const ticks: Tick[] = [];
  for (let d = firstTick(start, step); d.getTime() <= end && ticks.length <= most; d = next(d, step)) {
    ticks.push({at: d.getTime(), label: tickLabel(d, step)});
  }
  return ticks;
}

/** When a point was, as its tip says it: with its time where the history keeps points an hour apart or
 *  closer (its last month), the day alone before that. */
export function pointTime(at: number, now: number): string {
  const d = new Date(at);
  return now - at < 31 * DAY ? fullDate.format(d) + ', ' + time.format(d) : fullDate.format(d);
}

/** The sums along the value axis: about `count` round ones from `min` to `max` or a little past them
 *  (steps of 1, 2, 2.5 or 5 times a power of ten), none finer than `least`, the smallest step a sum is shown
 *  in (a cent: not $500.0614, $500.0616… all said "$500.06"), and each a whole number of it. */
export function valueTicks(min: number, max: number, count = 4, least = 0): number[] {
  if (!(isFinite(min) && isFinite(max))) return [];
  let lo = min, hi = max;
  if (hi <= lo) {
    const pad = Math.abs(hi) * 0.01 || 1;
    lo -= pad;
    hi += pad;
  }
  const raw = Math.max((hi - lo) / Math.max(1, count), least);
  const pow = 10 ** Math.floor(Math.log10(raw));
  const whole = (s: number) => !least || Math.abs(s / least - Math.round(s / least)) < 1e-6;
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw && whole(s)) as number;
  const first = Math.floor(lo / step) * step;
  const ticks: number[] = [];
  for (let v = first; v < hi + step * 0.999; v += step) ticks.push(Math.round(v / step) * step);
  return ticks;
}

/** The smallest step a sum is shown in, as `label` (a sum in full) says it: "$500.06" 0.01, "¥66,796" 1. */
export function leastShown(label: string): number {
  const decimals = /\.(\d+)\D*$/.exec(label)?.[1].length ?? 0;
  return 10 ** -decimals;
}

const COMPACT: Record<string, number> = {K: 1e3, M: 1e6, B: 1e9, T: 1e12};
/** The sum a label says, "$66.8K" 66 800 (its sign aside); NaN where it says none. */
function said(label: string): number {
  const m = /([\d,]+(?:\.\d+)?)\s*([KMBT])?/.exec(label);
  return m ? Number(m[1].replace(/,/g, '')) * (m[2] ? COMPACT[m[2]] : 1) : NaN;
}

/** The labels of `ticks` on the value axis: shortened ("$66.8K") where each says its sum as it is; else (a
 *  step of 250 would be "$66.3K", one of a few dollars "$66.8K" on every line) the sums in full, without
 *  decimals that are 0 in each ("$66,250", "$66,797.50" where the steps need them). */
export function axisLabels(ticks: number[], fmt: (value: number, short?: boolean) => string): string[] {
  const short = ticks.map((v) => fmt(v, true));
  const exact = (l: string, i: number) => Math.abs(said(l) - Math.abs(ticks[i])) <= Math.abs(ticks[i]) * 1e-9;
  if (short.every(exact)) return short;
  const full = ticks.map((v) => fmt(v));
  const zeros = /\.0+(?=\D*$)/;
  return full.every((l) => zeros.test(l)) ? full.map((l) => l.replace(zeros, '')) : full;
}

/** Which points to draw, for times from `times[0]` to the last: of each stretch of `px` pixels of `width` the
 *  first, the last, and those where `values` (the line's) is lowest and highest; the first and the last of all
 *  always. So the line goes as high and as low as the points do, and one left out is still on it: a point
 *  pointed at is never beside the line. */
export function drawnPoints(times: number[], values: number[], width: number, px = 2): number[] {
  const n = times.length;
  if (n <= 2) return times.map((_, i) => i);
  const start = times[0], span = times[n - 1] - start || 1;
  const buckets = Math.max(1, Math.floor(width / px));
  const bucketOf = (i: number) => Math.floor((times[i] - start) / span * buckets);
  const kept: number[] = [0];
  for (let from = 1; from < n - 1;) {
    const bucket = bucketOf(from);
    let low = from, high = from, to = from;
    for (; to < n - 1 && bucketOf(to) === bucket; to++) {
      if (values[to] < values[low]) low = to;
      if (values[to] > values[high]) high = to;
    }
    kept.push(...[...new Set([from, low, high, to - 1])].sort((a, b) => a - b));
    from = to;
  }
  kept.push(n - 1);
  return kept;
}
