// components/dashboard/HistoryChart.tsx — Allocation's History view: the wallet's worth over its whole
// history (see historySeries), on the dashboard and in the expanded view. The total as a line over a soft
// area, its axis from about its lowest to its highest, so how it moved shows; or layers that add up to it,
// from zero, each in the color the donut gives it, the first at the bottom.
//
// Pointed at (or touched, and dragged along), a line across it at the nearest point and a tip with when that
// was and the total then; over a layer, that layer too, lit, and its worth and share then. A holding's layer
// lights its row in the list beside it, as the treemap's tiles do, and a row pointed at lights its layer (or
// the layer of its currency or type).
//
// It stands where the treemap does (.treemap: the same size in every layout), drawn in its own pixels.
// Until the box is measured (the first frame, test DOMs) it is drawn as 600×300.
import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { HistoryKind, HistorySeries } from '../../history/historySeries';
import { drawnPoints, pointTime, timeTicks, valueTicks } from './historyAxis';
import { AMOUNT_MASK } from '../../ui/format';
import { shades } from './historyShades';

/** px: room above the chart, under it for the dates, and left of it */
const PAD_TOP = 8, PAD_BOTTOM = 22, PAD_LEFT = 2;
/** px: how far a date's notch reaches under the chart */
const NOTCH = 4;
/** px: between the chart and the sums at its right, and about one character of them (10.5px mono) */
const AXIS_GAP = 8, CHAR = 6.4;
/** px: the dates about this far apart at most */
const DATE_ROOM = 64;
/** px: a chart narrower than this has its tip across it (beside the line it would run off it): at its top,
 *  or at its bottom where the line is in its upper half there */
const WIDE_TIP = 440;
/** px: between the tip and the line across the chart */
const TIP_GAP = 12;
interface HistoryChartProps {
  series: HistorySeries;
  kind: HistoryKind;
  /** a layer's color, by its key */
  colorOf: (key: string) => string;
  /** a layer's name in the tip: "BTC", "Cold · BTC" */
  nameOf: (key: string) => string;
  /** a sum in the currency the series is in, as the dashboard says it; `short`: rounded, "$47K" */
  fmt: (value: number, short?: boolean) => string;
  hidden: boolean;
  hot: string | null;
  setHot: (key: string | null) => void;
  /** the layer a holding is in (`hot` from its row in the list), for the kinds that group them */
  layerOf?: (holdingKey: string) => string | undefined;
  /** what is shown: the time of the last point (now) */
  now: number;
}

export default function HistoryChart({ series, kind, colorOf, nameOf, fmt, hidden, hot, setHot, layerOf, now }: HistoryChartProps) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 600, h: 300 });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) setSize((s) => (s.w === Math.round(r.width) && s.h === Math.round(r.height) ? s : { w: Math.round(r.width), h: Math.round(r.height) }));
    };
    measure();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);
  const gradient = useId();
  const [pointer, setPointer] = useState<{ i: number; layer: string | null } | null>(null);
  // the tip's width, to keep it within the chart (measured as it is drawn, before it is seen)
  const tipRef = useRef<HTMLDivElement>(null);
  const [tipW, setTipW] = useState(0);
  useLayoutEffect(() => {
    const w = tipRef.current?.offsetWidth ?? 0;
    if (w && w !== tipW) setTipW(w);
  }, [pointer, hidden, size.w, tipW]);
  // A finger lifted leaves the tip where it was (to read it), till a tap elsewhere; a mouse leaving takes it.
  const touched = useRef(false);
  useEffect(() => {
    if (!pointer || !touched.current) return;
    const away = (e: PointerEvent) => {
      if (box.current?.contains(e.target as Node)) return;
      touched.current = false;
      setPointer(null);
      setHot(null);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [pointer, setHot]);

  const { times, totals, layers } = series;
  const stacked = kind !== 'total' && layers.length > 0;
  const draw = useMemo(() => {
    const n = times.length;
    if (n < 2) return null;
    const tops = stacked ? times.map((_, i) => layers.reduce((s, l) => s + l.values[i], 0)) : totals;
    const lo = stacked ? 0 : Math.min(...totals), hi = Math.max(...tops);
    const ticks = valueTicks(lo, hi, size.h < 220 ? 3 : 4);
    const min = ticks[0], max = ticks[ticks.length - 1];
    const labels = ticks.map((v) => (hidden ? '' : fmt(v, true)));
    const right = hidden ? 0 : AXIS_GAP + Math.max(...labels.map((l) => l.length)) * CHAR;
    const x0 = PAD_LEFT, x1 = Math.max(x0 + 40, size.w - right), y0 = PAD_TOP, y1 = Math.max(y0 + 40, size.h - PAD_BOTTOM);
    const start = times[0], end = times[n - 1];
    const X = (t: number) => x0 + (x1 - x0) * (t - start) / (end - start || 1);
    const Y = (v: number) => y1 - (y1 - y0) * (v - min) / (max - min || 1);
    const kept = drawnPoints(times, x1 - x0);
    const line = (vals: number[]) => kept.map((i, k) => (k ? 'L' : 'M') + X(times[i]).toFixed(1) + ' ' + Y(vals[i]).toFixed(1)).join(' ');
    let bottoms = times.map(() => 0);
    const bands = stacked ? layers.map((l) => {
      const top = bottoms.map((b, i) => b + l.values[i]);
      const back = [...kept].reverse().map((i) => 'L' + X(times[i]).toFixed(1) + ' ' + Y(bottoms[i]).toFixed(1)).join(' ');
      const band = { key: l.key, d: line(top) + ' ' + back + ' Z', bottom: bottoms, top };
      bottoms = top;
      return band;
    }) : [];
    const dates = timeTicks(start, end, Math.max(1, Math.floor((x1 - x0) / DATE_ROOM)));
    // (a layer seen: a pixel thick somewhere)
    const shade = shades(bands.map((b) => ({ key: b.key, seen: b.top.some((v, i) => Y(b.bottom[i]) - Y(v) >= 1) })), colorOf);
    return { X, Y, x0, x1, y0, y1, ticks, labels, line, bands, dates, tops, shade };
  }, [times, totals, layers, stacked, size, hidden, fmt, colorOf]);

  if (!draw) {
    return (
      <div className="treemap histchart histchart--empty" ref={box} role="status">
        <span>The history starts now: a point is kept every 15 minutes while the wallet is open.</span>
      </div>
    );
  }
  const { X, Y, x0, x1, y0, y1, ticks, labels, line, bands, dates, tops, shade } = draw;

  // the layer lit: pointed at here, or a row of the list (its own layer, or the one it is in)
  const lit = pointer?.layer ?? (hot && stacked ? (bands.some((b) => b.key === hot) ? hot : layerOf?.(hot)) ?? null : null);

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    touched.current = e.pointerType !== 'mouse';
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    // the nearest point in time
    const t = times[0] + (times[times.length - 1] - times[0]) * Math.min(1, Math.max(0, (x - x0) / (x1 - x0)));
    let lo = 0, hi = times.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (times[mid] <= t) lo = mid; else hi = mid; }
    const i = t - times[lo] <= times[hi] - t ? lo : hi;
    // the layer under it
    const v = (y1 - y) / (y1 - y0) * (ticks[ticks.length - 1] - ticks[0]) + ticks[0];
    const band = stacked && y >= y0 && y <= y1 ? bands.find((b) => v >= b.bottom[i] && v < b.top[i] && b.top[i] > b.bottom[i]) : undefined;
    setPointer({ i, layer: band?.key ?? null });
    if (band?.key.startsWith('hold:')) setHot(band.key); else if (hot !== null) setHot(null);
  };
  const onLeave = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse' && e.type !== 'pointercancel') return;
    setPointer(null);
    setHot(null);
  };

  const tip = pointer && (() => {
    const i = pointer.i;
    const band = pointer.layer ? bands.find((b) => b.key === pointer.layer) : undefined;
    const worth = band ? band.top[i] - band.bottom[i] : 0;
    const x = X(times[i]);
    // Across a narrow chart: at its top, or at its bottom where the line is high there (not over it). Beside
    // the line elsewhere: at its right where it fits there, else at its left, else as far as it fits.
    const wide = size.w < WIDE_TIP;
    const high = Y(stacked ? tops[i] : totals[i]) < (y0 + y1) / 2;
    const left = x + TIP_GAP + tipW <= size.w ? x + TIP_GAP : x - TIP_GAP - tipW >= 0 ? x - TIP_GAP - tipW
      : Math.max(0, Math.min(size.w - tipW, x - tipW / 2));
    const place: React.CSSProperties = wide
      ? (high ? { bottom: size.h - y1 + 4 } : { top: y0 })
      : { left, top: y0, maxWidth: size.w };
    return (
      <div ref={tipRef} className={'hc-tip' + (wide ? ' hc-tip--wide' : '')} style={place} role="status">
        <div className="hc-tip__when">{pointTime(times[i], now)}</div>
        <div className="hc-tip__row"><span>Total</span><b className="num">{hidden ? AMOUNT_MASK : fmt(totals[i])}</b></div>
        {band && (
          <div className="hc-tip__row">
            <span><i className="dot" style={{ background: colorOf(band.key) }} /><span className="hc-tip__name">{nameOf(band.key)}</span></span>
            <b className="num">{hidden ? AMOUNT_MASK : fmt(worth)}{tops[i] > 0 && <small> · {(worth / tops[i] * 100).toFixed(1)}%</small>}</b>
          </div>
        )}
      </div>
    );
  })();

  const first = totals[0], last = totals[totals.length - 1];
  const label = `${kind === 'total' ? 'The total' : 'The total by ' + kind} from ${pointTime(times[0], now)} to now`
    + (hidden ? '' : `: from ${fmt(first)} to ${fmt(last)}`);
  return (
    <div className={'treemap histchart' + (lit ? ' has-hover' : '')} ref={box}>
      <svg width={size.w} height={size.h} viewBox={`0 0 ${size.w} ${size.h}`} role="img" aria-label={label}
           onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={onLeave} onPointerCancel={onLeave}>
        <defs>
          <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--accent)" stopOpacity=".32" />
            <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {stacked
          ? bands.map((b) => <path key={b.key} className={'hc-band' + (shade.has(b.key) ? ' hc-band--' + shade.get(b.key) : '') + (lit === b.key ? ' hot' : '')} d={b.d} fill={colorOf(b.key)} />)
          : <>
              <path d={`${line(totals)} L${x1} ${y1} L${x0} ${y1} Z`} fill={`url(#${gradient})`} />
              <path className="hc-line" d={line(totals)} />
              <circle className="hc-end" cx={X(times[times.length - 1])} cy={Y(last)} r={3.5} />
            </>}
        {ticks.map((v, k) => (
          <g key={v}>
            <line className="hc-grid" x1={x0} x2={x1} y1={Y(v)} y2={Y(v)} />
            {labels[k] && <text className="hc-axis" x={x1 + AXIS_GAP} y={Y(v) + 3.5}>{labels[k]}</text>}
          </g>
        ))}
        {dates.map((d) => {
          const x = X(d.at);
          // (none cut off at an edge)
          const anchor = x - x0 < 24 ? 'start' : x1 - x < 24 ? 'end' : 'middle';
          // (a notch under the chart where the date is: the label beside it at an edge)
          return (
            <g key={d.at}>
              <line className="hc-notch" x1={x} x2={x} y1={y1} y2={y1 + NOTCH} />
              <text className="hc-axis" x={x} y={size.h - 6} textAnchor={anchor}>{d.label}</text>
            </g>
          );
        })}
        {pointer && (
          <g className="hc-cursor">
            <line x1={X(times[pointer.i])} x2={X(times[pointer.i])} y1={y0} y2={y1} />
            <circle cx={X(times[pointer.i])} cy={Y(stacked ? tops[pointer.i] : totals[pointer.i])} r={3.5} />
          </g>
        )}
      </svg>
      {tip}
    </div>
  );
}
