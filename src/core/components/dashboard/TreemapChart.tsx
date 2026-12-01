// components/dashboard/TreemapChart.tsx — squarified treemap allocation view (Type → Holding), on the
// dashboard and in the expanded view.
//
// Laid out in the treemap's own pixels, so its tiles are as square as its box allows on any screen.
// A tile says its ticker and share when they fit inside it, and the holding's amount as well when
// that fits too, whole: nothing is cut short or abbreviated (see treemapFit). The sizes come from a
// hidden tile, so the fit follows the CSS. Until the box is measured (the first frame, test DOMs) it
// is laid out as 1000×500 and only big tiles are labelled, without amounts.
import React, { useLayoutEffect, useRef, useState } from 'react';
import { squarify, type SquarifyCell } from '../../ui/geometry';
import { amountDisplay, amountString } from '../../ui/format';
import type { ArcSeg, ClassSlice } from '../../ui/portfolio';
import textWidth from './textWidth';
import { tileText, type TileMetrics, type TileText } from './treemapFit';

interface TreemapChartProps {
  classes: ClassSlice[];
  leafSegs: ArcSeg[];
  hot: string | null;
  setHot: (key: string | null) => void;
  /** amounts are hidden (the privacy toggle): tiles show no amount */
  hidden: boolean;
}

interface GroupCell extends SquarifyCell { key: string; label: string; pct: number; }
interface LeafCell extends SquarifyCell, Pick<ArcSeg, 'key' | 'label' | 'color' | 'pct'> {
  srcLabel?: string; amount?: string; scale?: number; unitUsd?: number;
}

/** the layout before the box is measured */
const FALLBACK = { w: 1000, h: 500 };

interface Probe { b: HTMLElement; num: HTMLElement; m: TileMetrics }

/** Sizes of the hidden tile: null while the page doesn't lay it out (test DOMs). */
function readProbe(cell: HTMLElement | null): Probe | null {
  const inner = cell?.firstElementChild as HTMLElement | null;
  const b = inner?.querySelector('b');
  const num = inner?.querySelector('span');
  if (!cell || !inner || !b || !num) return null;
  const labelH = b.getBoundingClientRect().height;
  const numH = num.getBoundingClientRect().height;
  if (!labelH || !numH) return null;
  const ci = getComputedStyle(inner);
  return {
    b, num,
    m: {
      border: parseFloat(getComputedStyle(cell).borderLeftWidth) || 0,
      pad: parseFloat(ci.paddingLeft) || 0,
      gap: parseFloat(ci.rowGap) || 0,
      labelH, numH,
    },
  };
}

export default function TreemapChart({ classes, leafSegs, hot, setHot, hidden }: TreemapChartProps) {
  const root = useRef<HTMLDivElement>(null);
  const probeCell = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [probe, setProbe] = useState<Probe | null>(null);

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth, h = el.clientHeight;
      setSize((s) => (w > 0 && h > 0 ? (s && s.w === w && s.h === h ? s : { w, h }) : null));
    };
    const reprobe = () => setProbe(readProbe(probeCell.current));
    measure();
    reprobe();
    let live = true;
    // a web font that loads later changes the widths
    document.fonts?.ready.then(() => { if (live) reprobe(); });
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(el);
    return () => { live = false; ro?.disconnect(); };
  }, []);

  const { w: W, h: H } = size || FALLBACK;
  const pc = (v: number, t: number) => (v / t) * 100 + '%';

  // a class or holding worth nothing gets no tile: a zero-size one would still draw its label, on top
  // of the others in a corner
  const groups = squarify(
    classes.filter((c) => c.usd > 0).map((c) => ({ key: c.key, label: c.label, value: c.usd, pct: c.pct })),
    0, 0, W, H,
  ) as GroupCell[];

  const cells: LeafCell[] = [];
  groups.forEach((g) => {
    const items = leafSegs.filter((l) => l.kind === g.key && l.usd > 0).map((l) => ({ ...l, value: l.usd }));
    (squarify(items, g.x, g.y, g.w, g.h) as LeafCell[]).forEach((s) => cells.push(s));
  });

  const amountOf = (c: LeafCell) => (c.amount && typeof c.scale === 'number'
    ? amountString(amountDisplay(c.amount, c.scale, c.unitUsd)) : '');

  const say = (c: LeafCell, share: string, amount: string): TileText => {
    if (!size || !probe) return (c.w / W) * 100 > 8 && (c.h / H) * 100 > 13 ? 'label' : 'none';
    return tileText(c.w, c.h, { label: c.label, share, amount: hidden ? undefined : amount }, probe.m,
      (text, font) => textWidth(font === 'label' ? probe.b : probe.num, text));
  };

  return (
    <div ref={root} className={'treemap' + (hot ? ' has-hover' : '')}>
      {/* the hidden tile the fit is measured on */}
      <div ref={probeCell} className="tm-cell tm-probe" aria-hidden="true">
        <div className="tm-cell__in"><b>M</b><span>0</span></div>
      </div>
      {cells.map((c) => {
        const share = c.pct.toFixed(1) + '%';
        const amount = amountOf(c);
        const text = say(c, share, amount);
        // a tile that shows its amount needs no tooltip: it would only repeat it
        const title = text === 'amount' ? undefined : (hidden || !amount ? c.label : amount + ' ' + c.label)
          + (c.srcLabel ? ' · ' + c.srcLabel : '') + ' · ' + c.pct.toFixed(2) + '%';
        return (
          <div
            key={c.key}
            className={'tm-cell' + (hot === c.key ? ' hot' : '')}
            style={{ left: pc(c.x, W), top: pc(c.y, H), width: pc(c.w, W), height: pc(c.h, H), background: c.color }}
            onMouseEnter={() => setHot(c.key)}
            onMouseLeave={() => setHot(null)}
            title={title}
          >
            {text !== 'none' && (
              <div className="tm-cell__in">
                <b>{c.label}</b>
                {text === 'amount' && <span className="tm-cell__amt">{amount}</span>}
                <span>{share}</span>
              </div>
            )}
          </div>
        );
      })}
      {groups.map((g) => (
        <div
          key={'g' + g.key}
          className="tm-group"
          style={{ left: pc(g.x, W), top: pc(g.y, H), width: pc(g.w, W), height: pc(g.h, H) }}
        >
          <span className="tm-group__label">{g.label} · {g.pct.toFixed(1)}%</span>
        </div>
      ))}
    </div>
  );
}
