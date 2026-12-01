// components/dashboard/DonutChart.tsx — adaptive concentric donut: Holding → Currency → Type (fiat/crypto).
// Each ring is shown only when it actually merges something the finer ring outside it doesn't —
// i.e. it has ≥2 segments AND fewer than the ring just outside it. The leaf (per-holding) ring is
// always present; with a single holding it's simply one full ring. The portfolio total lives in
// the center (it replaces the old innermost "total" ring).
import React, { useEffect, useRef } from 'react';
import { maskUSD } from '../../ui/format';
import RollingNumber from './RollingNumber';
import { arcPath } from '../../ui/geometry';
import type { ArcSeg } from '../../ui/portfolio';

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
}

/** how long the focus stays after the pointer leaves a slice: enough to cross the gap between rings */
export const LEAVE_MS = 120;

/** the sum's length, so the CSS can shrink a long one to fit the hole (see .donut__c-val) */
const lenStyle = (text: string) => ({ '--len': Math.max(text.length, 6) } as React.CSSProperties);

export default function DonutChart({ typeSegs: allType, curSegs: allCur, leafSegs: allLeaf, total, hot, setHot, count, of, hidden }: DonutChartProps) {
  // The pointer leaving a slice clears the focus, a moment later: crossing the gap between two rings
  // goes on to the next slice without the centre (and the list beside an expanded donut) flashing
  // the total in between.
  // Something else taking the focus meanwhile (the legend beside it) keeps it.
  const leaving = useRef<ReturnType<typeof setTimeout>>();
  const hotNow = useRef(hot);
  hotNow.current = hot;
  const stay = () => clearTimeout(leaving.current);
  useEffect(() => stay, []);
  const enter = (key: string) => { stay(); setHot(key); };
  const leave = (key: string) => {
    stay();
    leaving.current = setTimeout(() => { if (hotNow.current === key) setHot(null); }, LEAVE_MS);
  };

  // segments worth nothing take no room and count for no ring
  const some = (segs: ArcSeg[]) => segs.filter((s) => s.a1 - s.a0 > 0.01);
  const typeSegs = some(allType), curSegs = some(allCur), leafSegs = some(allLeaf);
  const C = 50;
  const sep = 1.0;
  const span = (s: number, e: number) => (e - s >= 359.9 ? s + 359.9 : e);

  // Conditional levels: a ring earns its place only when it groups holdings the ring outside it
  // keeps separate — ≥2 segments AND fewer than the finer ring. Leaf is always shown.
  const nLeaf = leafSegs.length;
  const nCur = curSegs.length;
  const nType = typeSegs.length;
  const showCur = nCur >= 2 && nCur < nLeaf;
  const showType = nType >= 2 && nType < nCur;

  // Visible rings, outer → inner.
  const visible: ArcSeg[][] = [leafSegs];
  if (showCur) visible.push(curSegs);
  if (showType) visible.push(typeSegs);

  // Spread the [rHole .. rOuter] band evenly over however many rings are visible, leaving the
  // center hole for the total text.
  const rOuter = 48, rHole = 17, gap = 2;
  const thickness = (rOuter - rHole - gap * (visible.length - 1)) / visible.length;
  const RINGS = visible.map((segs, i) => {
    const rO = rOuter - i * (thickness + gap);
    return { segs, rO, rI: rO - thickness };
  });

  const allSegs = [...typeSegs, ...curSegs, ...leafSegs];
  const hotInfo = hot ? allSegs.find((s) => s.key === hot) : null;
  const hotSub = hotInfo
    ? (hot!.startsWith('type:') ? 'Type'
      : hot!.startsWith('cur:') ? 'Currency'
        : ((hotInfo.srcLabel as string) || 'Holding'))
    : '';

  return (
    <div className={'donut' + (hot ? ' has-hover' : '')}>
      <svg viewBox="0 0 100 100">
        {RINGS.map((ring) => ring.segs.map((s) => (
          (s.a1 - s.a0) > 0.01 && (
            <path
              key={s.key}
              className={'arc' + (hot === s.key ? ' hot' : '')}
              d={arcPath(C, C, ring.rO, ring.rI, s.a0, span(s.a0, s.a1))}
              fill={s.color}
              stroke="var(--card)"
              strokeWidth={sep}
              strokeLinejoin="round"
              onMouseEnter={() => enter(s.key)}
              onMouseLeave={() => leave(s.key)}
            />
          )
        )))}
      </svg>
      <div className="donut__center">
        {hotInfo ? (
          <>
            <div className="donut__c-label">{hotSub}</div>
            <div className="donut__c-val num" style={lenStyle(maskUSD(hotInfo.usd, hidden, { cents: false }))}><RollingNumber text={maskUSD(hotInfo.usd, hidden, { cents: false })} subject={hot} /></div>
            <div className="donut__c-sub num" style={{ color: hotInfo.color }}>
              {hotInfo.label} · {hotInfo.pct.toFixed(2)}%
            </div>
          </>
        ) : (
          <>
            <div className="donut__c-label">Total</div>
            <div className="donut__c-val num" style={lenStyle(maskUSD(total, hidden, { cents: false }))}><RollingNumber text={maskUSD(total, hidden, { cents: false })} /></div>
            <div className="donut__c-sub">{of !== undefined && of > count ? `${count} of ${of} holdings` : `${count} holding${count === 1 ? '' : 's'}`}</div>
          </>
        )}
      </div>
    </div>
  );
}
