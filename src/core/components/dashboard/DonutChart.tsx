// components/dashboard/DonutChart.tsx — adaptive concentric donut: Holding → Currency → Type (fiat/crypto).
// Each ring is shown only when it actually merges something the finer ring outside it doesn't —
// i.e. it has ≥2 segments AND fewer than the ring just outside it. The leaf (per-holding) ring is
// always present; with a single holding it's simply one full ring. The portfolio total lives in
// the center (it replaces the old innermost "total" ring).
import React, { useLayoutEffect, useRef, useState } from 'react';
import { useMoney } from './useMoney';
import RollingNumber from './RollingNumber';
import { arcPath } from '../../ui/geometry';
import { litColor } from '../../ui/palette';
import type { ArcSeg } from '../../ui/portfolio';
import { donutRings } from './donutRings';
import { holeWidthAt, insideHole } from './donutLayout';
import { pointAt } from './useLingeringHover';
import { amountDisplay, amountString } from '../../ui/format';

interface DonutChartProps {
  typeSegs: ArcSeg[];
  curSegs: ArcSeg[];
  leafSegs: ArcSeg[];
  total: number;
  hot: string | null;
  setHot: (key: string | null) => void;
  count: number;
  /** the holdings drawn plus those without a price yet: the centre says "31 of 34" while some have
   *  none (holdings worth nothing or less, e.g. a margin debt, aren't drawn and aren't counted here) */
  of?: number;
  hidden: boolean;
  /** the donut's width in px, where it is known (the expanded view): the gaps then keep their own width
   *  instead of growing with the donut, which would hide the same small slices at any size */
  size?: number;
}

/** the gaps of a donut of a known size, px: between slices, and between rings */
export const SLICE_GAP = 2;
const RING_GAP = 8;

/** px: the source's name on top of the centre no narrower when cut to the hole ("CASH…"): narrower still,
 *  a line under it goes instead */
const MIN_LABEL = 32;
/** the sum's length, so the CSS can shrink a long one to fit the hole (see .donut__c-val) */
const lenStyle = (text: string) => ({ '--len': Math.max(text.length, 6) } as React.CSSProperties);

export default function DonutChart({ typeSegs, curSegs, leafSegs, total, hot, setHot, count, of, hidden, size }: DonutChartProps) {
  const money = useMoney();
  const C = 50;
  const rOuter = 48, rHole = 17;
  // One px in the drawing's units: the box is as wide as the outer ring's visible edge (see `edge`).
  const px = size ? (2 * rOuter) / (size + SLICE_GAP) : 0;
  // The separators are drawn over the slices, half of their width on each side; `gap` is what the rings
  // leave between them besides. The dashboard's donut is 240–520px: about 2px between slices, 7 between rings.
  const sep = size ? SLICE_GAP * px : 0.5;
  const gap = size ? (RING_GAP - SLICE_GAP) * px : 1.1;
  /** a slice; the only one of its ring is the whole ring, without a seam */
  const slice = (rO: number, rI: number, s: number, e: number) => (e - s < 359.9 ? arcPath(C, C, rO, rI, s, e)
    : [rO, rI].map((r) => `M${C},${C - r} A${r},${r} 0 1 1 ${C},${C + r} A${r},${r} 0 1 1 ${C},${C - r} Z`).join(' '));

  // Visible rings, outer → inner.
  const visible = donutRings(typeSegs, curSegs, leafSegs).map((r) => r.segs).reverse();

  // Spread the [rHole .. rOuter] band evenly over however many rings are visible, leaving the
  // center hole for the total text.
  // The outer ring's visible edge (half of its separator is drawn over it) touches the chart's box.
  const edge = rOuter - sep / 2;
  const thickness = (rOuter - rHole - gap * (visible.length - 1)) / visible.length;
  const RINGS = visible.map((segs, i) => {
    const rO = rOuter - i * (thickness + gap);
    return { segs, rO, rI: rO - thickness };
  });

  // Only a slice that is drawn takes the focus: not one whose ring went away under the pointer, nor a
  // holding too small for a slice (its legend row is hovered).
  const hotInfo = hot ? visible.flat().find((s) => s.key === hot) : null;
  // a holding by its name, as its row in the list ("Spot · Bitcoin"): on a phone there are no labels around the
  // donut to say which it is; with its source where another is called the same, as the labels have it
  const ownName = (s: ArcSeg) => String(s.fullName || s.label);
  const holdingSrc = (s: ArcSeg) => (leafSegs.filter((l) => ownName(l) === ownName(s)).length > 1 && s.srcLabel ? String(s.srcLabel) : '');
  const isHolding = !!hotInfo && !hot!.startsWith('type:') && !hot!.startsWith('cur:');
  const hotSrc = isHolding ? holdingSrc(hotInfo) : '';
  const hotSub = hotInfo
    ? (hot!.startsWith('type:') ? 'Type'
      : hot!.startsWith('cur:') ? 'Currency'
        : ownName(hotInfo) + (hotSrc ? ' · ' + hotSrc : ''))
    : '';
  // under its sum, how much of its currency that is ("1,214.10 EUR"; a type has none: "Crypto"), its share
  // on a line of its own
  const hotLine = !hotInfo ? ''
    : hotInfo.amount !== undefined && typeof hotInfo.scale === 'number' && !hidden
      ? amountString(amountDisplay(String(hotInfo.amount), hotInfo.scale, hotInfo.unitUsd as number | undefined)) + '\u00A0' + hotInfo.label
      : hotInfo.label;

  // Under the slice's sum: its amount, then its share, each only while it fits in the hole (a small donut,
  // a long amount): the share goes first, then the amount. Never cut: "1,234…" would read as less.
  // What sticks out may be the holding's name on top, where the hole is narrowest ("EARNING FLEXIBLE…"): it
  // is cut to the hole's width there first, rather than let go of the amount for it (the amount says its
  // coin too).
  const root = useRef<HTMLDivElement>(null);
  const centre = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  /** fonts loaded so far: lines measured with another one (a script's part of a font loads when first
   *  used: a Cyrillic name's at its first hover) are measured again */
  const [fonts, setFonts] = useState(0);
  // the hole's radius, in widths of the donut: the separator over the inner ring's edge
  const hole = (RINGS[RINGS.length - 1].rI - sep / 2) / (2 * edge);
  // (what is measured: the slice, every line of the centre, the donut's width, its fonts)
  const subject = hotInfo ? [hot, hotSub, money.mask(hotInfo.usd, hidden, { cents: false }), hotLine, hotInfo.pct.toFixed(2), width, fonts].join('|') : '';
  const [fit, setFit] = useState<{ subject: string; lines: number; label: number | null }>({ subject: '', lines: 2, label: null });
  const { lines, label } = fit.subject === subject ? fit : { lines: 2, label: null };
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const loaded = () => setFonts((n) => n + 1);
    const fontSet = document.fonts;
    fontSet?.addEventListener?.('loadingdone', loaded);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(el);
    return () => { fontSet?.removeEventListener?.('loadingdone', loaded); ro?.disconnect(); };
  }, []);
  // (once for each thing it says: `subject` holds all of it)
  useLayoutEffect(() => {
    const el = root.current, c = centre.current;
    if (!subject || !el || !c) return;
    const box = el.getBoundingClientRect();
    if (!box.width) return;
    const rects = [...c.children].map((e) => e.getBoundingClientRect()), r = box.width * hole - 1;
    if (insideHole(box, rects, r)) return;
    const room = holeWidthAt(box, rects[0], r);
    if (label === null && !insideHole(box, rects.slice(0, 1), r) && room >= MIN_LABEL) setFit({ subject, lines, label: room });
    // (a line less: the lines left stand nearer the middle, where the name may need no cutting)
    else if (lines > 0) setFit({ subject, lines: lines - 1, label: null });
  }, [subject, lines, label, hole]);

  return (
    <div ref={root} className={'donut' + (hotInfo ? ' has-hover' : '')}>
      <svg viewBox={`${C - edge} ${C - edge} ${2 * edge} ${2 * edge}`}>
        {RINGS.map((ring) => ring.segs.map((s) => (
          <path
            key={s.key}
            className={'arc' + (hot === s.key ? ' hot' : '')}
            d={slice(ring.rO, ring.rI, s.a0, s.a1)}
            fillRule="evenodd"
            fill={hot === s.key ? litColor(s.color) : s.color}
            stroke="var(--card)"
            strokeWidth={sep}
            strokeLinejoin="round"
            {...pointAt(setHot, s.key)}
          />
        )))}
      </svg>
      <div ref={centre} className="donut__center">
        {hotInfo ? (
          <>
            <div className={'donut__c-label' + (isHolding ? ' donut__c-label--name' : '')} title={hotSub}
                 style={label === null ? undefined : { maxWidth: label, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {/* (the source that tells two of one name apart stays: the name gives way first, the amount says its coin) */}
              {isHolding ? <><span className="donut__c-name">{ownName(hotInfo)}</span>{hotSrc && <span className="donut__c-src">{'\u00A0· ' + hotSrc}</span>}</> : hotSub}
            </div>
            <div className="donut__c-val num" style={lenStyle(money.mask(hotInfo.usd, hidden, { cents: false }))}><RollingNumber text={money.mask(hotInfo.usd, hidden, { cents: false })} subject={hot} /></div>
            {lines >= 1 && <div className="donut__c-sub donut__c-amt num" style={lenStyle(hotLine)}>{hotLine}</div>}
            {lines >= 2 && <div className="donut__c-sub donut__c-pct num">{hotInfo.pct.toFixed(2)}%</div>}
          </>
        ) : (
          <>
            <div className="donut__c-label">Total</div>
            <div className="donut__c-val num" style={lenStyle(money.mask(total, hidden, { cents: false }))}><RollingNumber text={money.mask(total, hidden, { cents: false })} /></div>
            <div className="donut__c-sub">{of !== undefined && of > count ? `${count} of ${of} holdings` : `${count} holding${count === 1 ? '' : 's'}`}</div>
          </>
        )}
      </div>
    </div>
  );
}
