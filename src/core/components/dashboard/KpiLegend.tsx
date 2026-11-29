// dashboard/KpiLegend.tsx — the line under a Fiat / Crypto card's bar: its biggest currencies with
// their share of the card, as many as fit, the rest as "+N" (each item's full list is in the tooltip).
import React, { useLayoutEffect, useRef, useState } from 'react';
import { shareText } from '../../ui/format';

export interface LegendItem { key: string; label: string; share: number; color: string }

const GAP = 12;

export default function KpiLegend({ items }: { items: LegendItem[] }) {
  const box = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(items.length);

  // how many fit: measured from a hidden copy holding every item and the widest "+N"
  useLayoutEffect(() => {
    const fit = () => {
      const row = box.current;
      const m = measure.current;
      if (!row || !m) return;
      const room = row.clientWidth;
      const widths = Array.from(m.children).map((c) => (c as HTMLElement).getBoundingClientRect().width);
      const more = widths.pop() || 0;
      let used = 0;
      let n = 0;
      for (let i = 0; i < widths.length; i++) {
        const next = used + (i ? GAP : 0) + widths[i];
        const rest = widths.length - (i + 1);
        if (next + (rest ? GAP + more : 0) > room) break;
        used = next;
        n = i + 1;
      }
      // always at least one, cut short by its own ellipsis if it must be
      setShown(Math.max(1, n));
    };
    fit();
    if (typeof ResizeObserver === 'undefined' || !box.current) return;
    const ro = new ResizeObserver(fit);
    ro.observe(box.current);
    return () => ro.disconnect();
  }, [items]);

  const item = (it: LegendItem) => (
    <span key={it.key} className="kpi__item">
      <i className="dot" style={{ background: it.color }} />{it.label} <b>{shareText(it.share)}</b>
    </span>
  );
  const rest = items.length - shown;
  return (
    <div className="kpi__leg" ref={box} title={items.map((it) => `${it.label} ${shareText(it.share)}`).join(' · ')}>
      {items.slice(0, shown).map(item)}
      {rest > 0 && <span className="kpi__more">+{rest}</span>}
      <div className="kpi__measure" ref={measure} aria-hidden="true">
        {items.map(item)}
        <span className="kpi__more">+{items.length}</span>
      </div>
    </div>
  );
}
