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
import { holeWidthAt, insideHole, nameLines } from './donutLayout';
import { pointAt } from './useLingeringHover';
import { amountDisplay, amountString } from '../../ui/format';
import { cssRect, type Rect } from '../../utils/cssPixels';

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
/** a line of the name cut to `width` px, with "…" (none: as long as it is) */
const cutTo = (width: number | null | undefined): React.CSSProperties | undefined =>
  (width === undefined || width === null ? undefined : { maxWidth: width, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' });
/** the name at `px` (none: its own size) */
const sized = (px: number | null): React.CSSProperties | undefined => (px === null ? undefined : { fontSize: px });
/** how much smaller the name may be made on one line, rather than go on two */
const ONE_SMALLER = 0.9;
/** how much smaller its lines may be made at most, and px, how small */
const SMALLEST = 0.8;
const MIN_FONT = 7;

/** how the centre fits: the lines kept under the sum; whether the name is without its coin's; how it is
 *  laid out (on one line or two, as it is, smaller, cut); its font's size, px, where smaller; the widths its
 *  lines are cut to, px; the width its one line would be cut to, as measured at first */
type Fit = { lines: number; bare: boolean; step: 'one' | 'oneSmall' | 'two' | 'twoSmall' | 'twoCut' | 'oneCut';
  font: number | null; rooms: (number | null)[] | null; oneCut: number | null };
const START: Fit = { lines: 2, bare: false, step: 'one', font: null, rooms: null, oneCut: null };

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
  // A holding as the legend and its tip name it: as its row in the list, then its source ("Futures USD-M ·
  // Tether USD · Binance", "United States dollar · Cash / Manual"): on a phone there are no labels around the
  // donut to say which it is. Where that doesn't fit, its coin's name goes first: the amount under its sum
  // says its ticker ("Futures USD-M · Binance" over "4,081.9 USDT"; "MetaMask" for an address's).
  const hotKey = hot ?? '';
  const isHolding = !!hotInfo && !hotKey.startsWith('type:') && !hotKey.startsWith('cur:');
  const withCoin = isHolding ? String(hotInfo.fullName || hotInfo.label) : '';
  const noCoin = isHolding && typeof hotInfo.own === 'string' ? hotInfo.own : withCoin;
  const hotSrc = isHolding ? String(hotInfo.srcLabel || '') : '';
  const hotSub = hotInfo
    ? (hotKey.startsWith('type:') ? 'Type'
      : hotKey.startsWith('cur:') ? 'Currency'
        : [withCoin, hotSrc].filter(Boolean).join(' · '))
    : '';
  // under its sum, how much of its currency that is ("1,214.10 EUR"; a type has none: "Crypto"), its share
  // on a line of its own
  const hotLine = !hotInfo ? ''
    : hotInfo.amount !== undefined && typeof hotInfo.scale === 'number' && !hidden
      ? amountString(amountDisplay(String(hotInfo.amount), hotInfo.scale, hotInfo.unitUsd as number | undefined)) + '\u00A0' + hotInfo.label
      : hotInfo.label;

  // Under the slice's sum: its amount, then its share, each only while it fits in the hole (a small donut,
  // a long amount): the share goes first, then the amount. Never cut: "1,234…" would read as less.
  // What sticks out may be the holding's name on top, where the hole is narrowest. Rather than let go of
  // a line for it, it is made a little smaller, else it goes on two lines, its name over its source; else
  // its coin's name is left out, and the same is tried again, the lines made smaller still where needed,
  // and cut where even then they don't fit; else it is on one line cut to the hole's width there
  // ("Earning Fl… · Binance": the source stays whole while it can).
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
  const [fit, setFit] = useState<Fit & { subject: string }>({ subject: '', ...START });
  const { lines, step, font, rooms, oneCut, ...was } = fit.subject === subject ? fit : START;
  // (where its name has no coin's to leave out, it is as without it from the first)
  const bare = was.bare || noCoin === withCoin;
  const hotName = bare ? noCoin : withCoin;
  // its name over its source, on two lines ("Futures USD-M" / "Binance"); one without a source by its words
  const split = isHolding ? nameLines(hotName, hotSrc) : null;
  const [line1, line2] = split ?? ['', ''];
  const canSplit = !!split;
  const two = canSplit && step.startsWith('two');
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
    const box = cssRect(el);
    if (!box.width) return;
    const [top, ...under] = [...c.children];
    const named = (two ? [...top.children] : [top]).map((e) => cssRect(e));
    const rest = under.map((e) => cssRect(e)), r = box.width * hole - 1;
    if (insideHole(box, [...named, ...rest], r)) return;
    const restIn = insideHole(box, rest, r);
    // (a px under the hole's width: cut to the width itself, its corners would be on the edge, and out of
    // it by a rounding of the layout's on some screens)
    const room = (l: Rect) => Math.floor(holeWidthAt(box, l, r)) - 1;
    // how much smaller the name's lines would have to be to fit where they stand
    const scale = Math.min(1, ...named.map((l) => room(l) / l.width));
    // (its size as drawn: none where nothing is, and then it isn't made smaller)
    const fs = parseFloat(getComputedStyle(top).fontSize) || 0;
    // (made smaller to `px`, where it is that much smaller and still to be read)
    const smaller = (px: number) => (fs && px < fs && px >= MIN_FONT ? px : null);
    const next = (f: Partial<Fit>) => setFit({ subject, lines, bare, step, font, rooms, oneCut, ...f });
    // (a line less: the lines left stand nearer the middle, where the name may need nothing done)
    const fewer = () => { if (lines > 0) setFit({ subject, ...START, lines: lines - 1 }); };
    const cutOne = (w: number | null) => (w !== null && w >= MIN_LABEL ? next({ step: 'oneCut', font: null, rooms: [w], oneCut: w }) : fewer());
    // (the same name without its coin's, from its first try)
    const leaveCoin = () => next({ ...START, lines, bare: true });
    if (!bare) {
      // its whole name: on one line, a little smaller, on two, a little smaller
      if (step === 'one' && !restIn) fewer();
      else if (step === 'one' && scale >= ONE_SMALLER && smaller(fs * scale)) next({ step: 'oneSmall', font: fs * scale });
      else if ((step === 'one' || step === 'oneSmall') && canSplit) next({ step: 'two', font: null });
      else if (step === 'two' && restIn && scale >= ONE_SMALLER && smaller(fs * scale)) next({ step: 'twoSmall', font: fs * scale });
      else leaveCoin();
    } else if (step === 'one') {
      // (what stands under the name doesn't fit with it on one line already: two would only push it out)
      if (!restIn) fewer();
      else if (scale >= ONE_SMALLER && smaller(fs * scale)) next({ step: 'oneSmall', font: fs * scale, oneCut: room(named[0]) });
      else if (canSplit) next({ step: 'two', oneCut: room(named[0]) });
      else cutOne(room(named[0]));
    } else if (step === 'oneSmall') {
      if (canSplit) next({ step: 'two', font: null });
      else cutOne(oneCut);
    } else if (step === 'two') {
      if (restIn) next({ step: 'twoSmall', font: smaller(Math.max(fs * scale, fs * SMALLEST, MIN_FONT)) });
      else cutOne(oneCut);
    } else if (step === 'twoSmall') {
      // (only a line that sticks out)
      const cuts = named.map((l) => (insideHole(box, [l], r) ? null : room(l)));
      if (restIn && cuts.every((w) => w === null || w >= MIN_LABEL)) next({ step: 'twoCut', rooms: cuts });
      else cutOne(oneCut);
    } else if (step === 'twoCut') cutOne(oneCut);
    else fewer();
  }, [subject, lines, bare, step, font, rooms, oneCut, hole, canSplit, two]);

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
            {two ? (
              <div className="donut__c-label donut__c-label--name donut__c-label--two" title={hotSub} style={sized(font)}>
                <div className="donut__c-row" style={cutTo(rooms?.[0])}><span className="donut__c-name">{line1}</span></div>
                <div className="donut__c-row" style={cutTo(rooms?.[1])}>
                  <span className={hotName && hotSrc ? 'donut__c-src' : 'donut__c-name'}>{line2}</span>
                </div>
              </div>
            ) : (
              <div className={'donut__c-label' + (isHolding ? ' donut__c-label--name' : '')} title={hotSub} style={{ ...sized(font), ...cutTo(rooms?.[0]) }}>
                {/* (its source stays whole while it can: its name gives way first) */}
                {isHolding ? <>{hotName && <span className="donut__c-name">{hotName}</span>}
                  {hotSrc && <span className="donut__c-src">{(hotName ? '\u00A0· ' : '') + hotSrc}</span>}</> : hotSub}
              </div>
            )}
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
