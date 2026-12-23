// dashboard/KpiLegend.tsx — the line under a card's bar: its biggest currencies with their share of
// the card, as many as fit, the rest as "+N" (the full list is in the tooltip). A note (such as
// "2 not counted") keeps its place at the end.
import React, { useLayoutEffect, useRef, useState } from 'react';
import { shareText } from '../../ui/format';
import { cssRect } from '../../utils/cssPixels';

export interface LegendItem { key: string; label: string; share: number; color: string }

const GAP = 12;

export default function KpiLegend({ items, note, noteTitle }: { items: LegendItem[]; note?: string; noteTitle?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(items.length);
  // what is drawn, as text: the fit is worked out again only when this changes (or the row resizes),
  // not on every render of the dashboard
  const sig = items.map((it) => `${it.key}:${shareText(it.share)}`).join('|') + '|' + (note || '');

  // how many fit: measured from a hidden copy holding every item, the widest "+N" and the note
  useLayoutEffect(() => {
    const fit = () => {
      const row = box.current;
      const m = measure.current;
      if (!row || !m) return;
      const widths = Array.from(m.children).map((c) => cssRect(c).width);
      const noteW = note ? widths.pop() || 0 : 0;
      const more = widths.pop() || 0;
      const room = row.clientWidth - (note ? GAP + noteW : 0);
      let used = 0;
      let n = 0;
      for (let i = 0; i < widths.length; i++) {
        const next = used + (i ? GAP : 0) + widths[i];
        const rest = widths.length - (i + 1);
        if (next + (rest ? GAP + more : 0) > room) break;
        used = next;
        n = i + 1;
      }
      // always at least one, cut short by its ellipsis if it must be
      setShown(Math.max(1, n));
    };
    fit();
    if (typeof ResizeObserver === 'undefined' || !box.current) return;
    const ro = new ResizeObserver(fit);
    ro.observe(box.current);
    return () => ro.disconnect();
    // `sig` stands for items and note
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  const item = (it: LegendItem) => (
    <span key={it.key} className="kpi__item">
      <i className="dot" style={{ background: it.color }} /><span className="kpi__name">{it.label}</span> <b>{shareText(it.share)}</b>
    </span>
  );
  const rest = items.length - shown;
  return (
    <div className="kpi__leg" ref={box} title={items.map((it) => `${it.label} ${shareText(it.share)}`).join(' · ')}>
      {items.slice(0, shown).map(item)}
      {rest > 0 && <span className="kpi__more">+{rest}</span>}
      {note && <span className="kpi__note" title={noteTitle}>{note}</span>}
      <div className="kpi__measure" ref={measure} aria-hidden="true">
        {items.map(item)}
        <span className="kpi__more">+{items.length}</span>
        {note && <span className="kpi__note">{note}</span>}
      </div>
    </div>
  );
}
