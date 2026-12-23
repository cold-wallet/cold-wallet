// components/dashboard/DonutLabels.tsx — the expanded donut with its holdings' names, amounts and shares
// around it (see donutLayout). The worth is in the middle and in the head, once a label or a slice is
// pointed at. A label and its slice focus each other; a hovered currency or type keeps
// the labels of its holdings lit. Until the box is measured (test DOMs) there is the donut alone. Also the
// dashboard's, in the card, where they fit beside it (sidesOnly).
import React, { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { amountDisplay, amountString } from '../../ui/format';
import type { ArcSeg } from '../../ui/portfolio';
import { labelNumbers, layoutDonut, leastWidth, MIN_LABEL_PCT, type DonutLayout } from './donutLayout';
import textWidth from './textWidth';
import { pointAt } from './useLingeringHover';

interface DonutLabelsProps {
  leafSegs: ArcSeg[];
  hot: string | null;
  setHot: (key: string | null) => void;
  /** amounts are hidden (the privacy toggle): labels show the shares alone */
  hidden: boolean;
  /** the donut, given its width in px once it is known */
  children: (size?: number) => ReactNode;
  /** Only in a column on each side (the dashboard's card, where nothing else stands beside the donut): where
   *  they don't fit there, the donut alone, as it is without them (bare). */
  sidesOnly?: boolean;
}


interface Box { w: number; h: number; rowH: number }

export default function DonutLabels({ leafSegs, hot, setHot, hidden, children, sidesOnly = false }: DonutLabelsProps) {
  const root = useRef<HTMLDivElement>(null);
  // a hidden label, for the height and the font the CSS gives them
  const probe = useRef<HTMLDivElement>(null);
  const names = useRef<HTMLElement>(null);
  const nums = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [fonts, setFonts] = useState(0);
  // the layout so far, and for what: the donut keeps its size while only the prices change
  const was = useRef<{ at?: DonutLayout; of: string }>({ of: '' });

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

  // Each one's name; with its source where another is called the same (the same token on two addresses, "Spot ·
  // Bitcoin" on two exchanges): what tells them apart, so where the label is too narrow, the name gives way first.
  const partsOf = useMemo(() => {
    const own = (s: ArcSeg) => String(s.fullName || s.label);
    const called = new Map<string, number>();
    leafSegs.forEach((s) => called.set(own(s), (called.get(own(s)) ?? 0) + 1));
    return (s: ArcSeg) => ({ name: own(s), src: (called.get(own(s)) ?? 0) > 1 && s.srcLabel ? String(s.srcLabel) : '' });
  }, [leafSegs]);
  const nameOf = useCallback((s: ArcSeg) => { const { name, src } = partsOf(s); return src ? name + ' · ' + src : name; }, [partsOf]);

  const layout = useMemo(() => {
    const font = nums.current, nameFont = names.current;
    if (!box || !font || !nameFont) return null;
    const widths = new Map<string, number>();
    const width = (t: string) => {
      let v = widths.get(t);
      if (v === undefined) widths.set(t, v = textWidth(font, t));
      return v;
    };
    const texts = leafSegs.map((s) => ({
      amount: hidden ? '' : amountString(amountDisplay(String(s.amount), Number(s.scale), s.unitUsd as number | undefined)) + '\u00A0' + s.label,
      share: s.pct.toFixed(1) + '%',
    }));
    const numbers = texts.map((t) => width([t.amount, t.share].filter(Boolean).join(' · ')));
    // The widest label's numbers, the labels of slices too thin for one aside. Every share as wide as 10.0%: one
    // that comes to 10% or falls below it doesn't change the donut's size.
    const need = Math.max(0, ...texts.filter((_, i) => leafSegs[i].pct >= MIN_LABEL_PCT)
      .map((t) => width([t.amount, t.share.padStart(5, '0')].filter(Boolean).join(' · '))));
    const least = new Map(leafSegs.map((s, i) => [s, Math.ceil(leastWidth(textWidth(nameFont, nameOf(s)), numbers[i])) + 1]));
    const of = [box.w, box.h, box.rowH, fonts, hidden, ...leafSegs.map((s) => s.key).sort()].join('|');
    const at = layoutDonut(leafSegs, box.w, box.h, box.rowH, Math.ceil(need), (s) => least.get(s) ?? 0,
      was.current.of === of ? was.current.at : undefined);
    was.current = { at, of };
    return {
      ...at,
      labels: at.labels.map((l) => {
        const t = texts[leafSegs.indexOf(l.seg)];
        return { ...l, numbers: labelNumbers(t.amount, t.share, l.w, width) };
      }),
    };
  }, [leafSegs, nameOf, hidden, box, fonts]);

  const lit = (s: ArcSeg) => hot === s.key || hot === 'cur:' + s.cur || hot === 'type:' + s.kind;
  const shown = layout && (!sidesOnly || (layout.how === 'sides' && layout.labels.length > 0)) ? layout : null;
  const bare = sidesOnly && !shown;

  return (
    <div ref={root} className={'dlabels' + (bare ? ' dlabels--bare' : '') + (hot ? ' has-hover' : '')}>
      <div ref={probe} className="dlabel dlabel--probe" aria-hidden="true"><b ref={names}>M</b><span ref={nums} className="num">0</span></div>
      <div className="dlabels__donut" style={shown ? { width: shown.d, height: shown.d, left: shown.cx - shown.d / 2, top: shown.cy - shown.d / 2 } : undefined}>
        {children(shown?.d)}
      </div>
      {shown && shown.labels.length > 0 && (
        <svg className="dlabels__lines" aria-hidden="true">
          {shown.labels.map((l) => (
            <polyline key={l.seg.key} className={lit(l.seg) ? 'hot' : undefined} points={l.line.map((p) => p.join(',')).join(' ')} />
          ))}
        </svg>
      )}
      {shown?.labels.map((l) => (
        <div
          key={l.seg.key}
          className={'dlabel' + (l.right ? ' dlabel--left' : '') + (lit(l.seg) ? ' hot' : '')}
          style={{ left: l.x, top: l.y, width: l.w }}
          {...pointAt(setHot, l.seg.key)}
        >
          <b title={nameOf(l.seg)}>
            <span className="dlabel__name">{partsOf(l.seg).name}</span>
            {partsOf(l.seg).src && <span className="dlabel__src">{'\u00A0· ' + partsOf(l.seg).src}</span>}
          </b>
          <span className="num">{l.numbers}</span>
        </div>
      ))}
    </div>
  );
}
