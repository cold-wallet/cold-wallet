// components/dashboard/DonutLabels.tsx — the expanded donut with its holdings' names, amounts and shares
// around it (see donutLayout). A label and its slice focus each other; a hovered currency or type keeps
// the labels of its holdings lit. Until the box is measured (test DOMs) there is the donut alone.
import React, { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { amountDisplay, amountString, maskUSD } from '../../ui/format';
import type { ArcSeg } from '../../ui/portfolio';
import { labelNumbers, layoutDonut, MIN_LABEL_PCT } from './donutLayout';
import textWidth from './textWidth';

interface DonutLabelsProps {
  leafSegs: ArcSeg[];
  hot: string | null;
  setHot: (key: string | null) => void;
  /** amounts are hidden (the privacy toggle): labels show the shares alone */
  hidden: boolean;
  /** the donut, given its width in px once it is known */
  children: (size?: number) => ReactNode;
}

interface Box { w: number; h: number; rowH: number }

export default function DonutLabels({ leafSegs, hot, setHot, hidden, children }: DonutLabelsProps) {
  const root = useRef<HTMLDivElement>(null);
  // a hidden label, for the height and the font the CSS gives them
  const probe = useRef<HTMLDivElement>(null);
  const nums = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [fonts, setFonts] = useState(0);

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth, h = el.clientHeight, rowH = probe.current?.offsetHeight || 0;
      setBox((b) => (!w || !h || !rowH ? null : b && b.w === w && b.h === h && b.rowH === rowH ? b : { w, h, rowH }));
    };
    measure();
    // a web font that loads later changes the widths
    const loaded = () => { measure(); setFonts((n) => n + 1); };
    const set = document.fonts;
    set?.addEventListener?.('loadingdone', loaded);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(el);
    return () => { set?.removeEventListener?.('loadingdone', loaded); ro?.disconnect(); };
  }, []);

  const layout = useMemo(() => {
    const font = nums.current;
    if (!box || !font) return null;
    const widths = new Map<string, number>();
    const width = (t: string) => {
      let v = widths.get(t);
      if (v === undefined) widths.set(t, v = textWidth(font, t));
      return v;
    };
    const texts = leafSegs.map((s) => (hidden ? { amount: '', usd: '', share: s.pct.toFixed(1) + '%' } : {
      amount: amountString(amountDisplay(String(s.amount), Number(s.scale), s.unitUsd as number | undefined)) + '\u00A0' + s.label,
      usd: maskUSD(s.usd, false, { cents: false }),
      share: s.pct.toFixed(1) + '%',
    }));
    // the widest label's numbers, the labels of slices too thin for one aside
    const need = Math.max(0, ...texts.filter((_, i) => leafSegs[i].pct >= MIN_LABEL_PCT)
      .map((t) => width([t.amount, t.usd, t.share].filter(Boolean).join(' · '))));
    const at = layoutDonut(leafSegs, box.w, box.h, box.rowH, Math.ceil(need));
    return {
      ...at,
      rowH: box.rowH,
      labels: at.labels.map((l) => {
        const t = texts[leafSegs.indexOf(l.seg)];
        return { ...l, numbers: labelNumbers(t.amount, t.usd, t.share, at.labelW, width) };
      }),
    };
    // `fonts`: measured again once a font has loaded
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leafSegs, hidden, box, fonts]);

  const lit = (s: ArcSeg) => hot === s.key || hot === 'cur:' + s.code || hot === 'type:' + s.kind;

  return (
    <div ref={root} className={'dlabels' + (hot ? ' has-hover' : '')}>
      <div ref={probe} className="dlabel dlabel--probe" aria-hidden="true"><b>M</b><span ref={nums} className="num">0</span></div>
      <div className="dlabels__donut" style={layout ? { width: layout.d, height: layout.d, left: layout.cx - layout.d / 2, top: layout.cy - layout.d / 2 } : undefined}>
        {children(layout?.d)}
      </div>
      {layout && layout.labels.length > 0 && (
        <svg className="dlabels__lines" aria-hidden="true">
          {layout.labels.map((l) => (
            <polyline key={l.seg.key} className={lit(l.seg) ? 'hot' : undefined} points={l.line.map((p) => p.join(',')).join(' ')} />
          ))}
        </svg>
      )}
      {layout?.labels.map((l) => (
        <div
          key={l.seg.key}
          className={'dlabel' + (l.side < 0 ? ' dlabel--left' : '') + (lit(l.seg) ? ' hot' : '')}
          style={{ top: l.y - layout.rowH / 2, width: layout.labelW, [l.side > 0 ? 'left' : 'right']: layout.labelX }}
          onMouseEnter={() => setHot(l.seg.key)}
          onMouseLeave={() => setHot(null)}
        >
          <b title={String(l.seg.fullName || l.seg.label)}>{String(l.seg.fullName || l.seg.label)}</b>
          <span className="num">{l.numbers}</span>
        </div>
      ))}
    </div>
  );
}
