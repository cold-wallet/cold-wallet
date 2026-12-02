// components/dashboard/ChartModal.tsx — full-screen portfolio breakdown (Expand): the dashboard's donut
// (Holding → Currency → Type) or its treemap (Type → Holding), bigger, with a live list of what the
// pointer is on.
import React, { useEffect, useState } from 'react';
import { maskUSD, amountDisplay } from '../../ui/format';
import AmountText from './AmountText';
import RollingNumber from './RollingNumber';
import { holdingName, shortenAddresses } from '../../ui/visual';
import { CoinChip } from './AssetIcon';
import DonutChart from './DonutChart';
import { donutRings } from './donutRings';
import useLingeringHover from './useLingeringHover';
import TreemapChart from './TreemapChart';
import type { ArcSeg, ClassSlice, Valued } from '../../ui/portfolio';

interface ChartModalProps {
  valued: Valued[];
  total: number;
  colorMap: Record<string, string>;
  /** the dashboard's chart data: its classes and its rings (the treemap's tiles are the holdings) */
  classes: ClassSlice[];
  typeSegs: ArcSeg[];
  curSegs: ArcSeg[];
  leafSegs: ArcSeg[];
  /** the holdings drawn plus those without a price yet (DonutChart's centre) */
  of?: number;
  chart: ViewMode;
  hidden: boolean;
  onClose: () => void;
}

type ViewMode = 'donut' | 'tree';
interface FocusInfo { label: string; sub: string; usd: number; items: Valued[]; _k?: string; }

const VIEWS = [['donut', 'Donut'], ['tree', 'Treemap']] as const;
const RING_NAMES = { type: 'Type', cur: 'Currency', leaf: 'Holding' } as const;

export default function ChartModal({ valued, total, colorMap, classes, typeSegs, curSegs, leafSegs, of, chart, hidden, onClose }: ChartModalProps) {
  const [hotKey, setHotKey] = useState<string | null>(null);
  const [view, setView] = useState<ViewMode>(chart);

  const rings = donutRings(typeSegs, curSegs, leafSegs);

  // A slice or tile lists its holdings; the pointer leaving it lists the whole portfolio again (a
  // moment later, see useLingeringHover), as the dashboard's chart goes back to the total. Only the
  // key is kept: what it lists is read from the current data, so the list follows a price update as
  // the donut's centre does, and a slice that went away (it or its whole ring is no longer drawn)
  // lists the whole portfolio. The treemap draws every holding, also one too small for a slice.
  const focusOf = (key: string | null): FocusInfo | null => {
    const segs = view === 'donut' ? rings.flatMap((r) => r.segs) : leafSegs;
    const seg = segs.find((s) => s.key === key);
    if (!seg) return null;
    if (seg.key.startsWith('hold:')) {
      const h = valued.find((v) => v.id === seg.id);
      return h ? { label: holdingName(h.asset.name, h.code), sub: h.source.label, usd: h.usd, items: [h], _k: seg.key } : null;
    }
    if (seg.key.startsWith('cur:')) {
      return { label: seg.label, sub: 'Currency', usd: seg.usd, items: valued.filter((v) => v.code === seg.label), _k: seg.key };
    }
    const kind = seg.key.slice('type:'.length);
    return { label: seg.label, sub: 'Type', usd: seg.usd, items: valued.filter((v) => v.kind === kind), _k: seg.key };
  };
  const focus = focusOf(hotKey);
  // a slice that went away under the pointer sends it no leave: forget its key, so it doesn't come back
  // with the slice (a price that is loading again) while the pointer is elsewhere
  const gone = hotKey !== null && !focus;
  useEffect(() => { if (gone) setHotKey(null); }, [gone]);

  const setHot = useLingeringHover(setHotKey);

  const info: FocusInfo = focus || { label: 'Total portfolio', sub: valued.length + ' holdings', usd: total, items: valued };
  const sortedItems = [...info.items].sort((a, b) => b.usd - a.usd);

  return (
    <div className="scrim fs-scrim" onClick={onClose}>
      <div className="fs" onClick={(e) => e.stopPropagation()}>
        <div className="fs__head">
          <div>
            <div className="fs__title">Portfolio breakdown</div>
            <div className="fs__sub">{view === 'donut' ? rings.map((r) => RING_NAMES[r.level]).join(' → ') + ' — hover any slice for detail' : 'Type → Holding — hover any cell for detail'}</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="seg" style={{ padding: 3 }} onMouseEnter={() => setHotKey(null)}>
              {VIEWS.map(([k, lbl]) => (
                <button key={k} className={view === k ? 'on' : ''} style={{ padding: '5px 13px', fontSize: 11.5 }} onClick={() => { setView(k); setHotKey(null); }}>{lbl}</button>
              ))}
            </div>
            <button className="iconbtn" title="Close" onClick={onClose}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </div>
        </div>
        <div className="fs__body">
          {view === 'donut' ? (
            <div className="fs__chart">
              <div className="fs-donut">
                <DonutChart typeSegs={typeSegs} curSegs={curSegs} leafSegs={leafSegs} total={total} hidden={hidden}
                            count={leafSegs.length} of={of} hot={focus?._k ?? null} setHot={setHot} />
              </div>
            </div>
          ) : (
            <div className="fs-tm">
              <TreemapChart classes={classes} leafSegs={leafSegs} hidden={hidden} hot={focus?._k ?? null} setHot={setHot} />
            </div>
          )}

          <div className="fs__detail">
            <div className="fs-d-head">
              <div className="fs-d-name">{info.label}</div>
              <div className="fs-d-val"><span className="num"><RollingNumber text={maskUSD(info.usd, hidden)} subject={focus?._k} /></span> · <span className="num">{total ? (info.usd / total * 100).toFixed(2) : 0}%</span> · {info.items.length} holding{info.items.length === 1 ? '' : 's'}</div>
            </div>
            <div className="fs-d-list">
              {sortedItems.map((h) => {
                const ac = colorMap[h.code] || h.color;
                const amt = amountDisplay(h.asset.amount, h.scale, h.unitUsd);
                return (
                  <div className="fs-d-row" key={h.id}>
                    <CoinChip className="fs-d-ico" code={h.code} kind={h.kind} color={ac} text={h.sym} />
                    <div className="fs-d-main">
                      <div className="fs-d-asset">{shortenAddresses(h.asset.normalizedName)}</div>
                      <div className="fs-d-meta num">
                        <AmountText amt={amt} code={h.code} hidden={hidden} /> · {h.source.label}{h.manual ? ' · manual' : ''}
                      </div>
                    </div>
                    <div className="fs-d-usd">
                      <div className="num"><RollingNumber text={maskUSD(h.usd, hidden)} /></div>
                      <div className="num fs-d-pct">{total ? (h.usd / total * 100).toFixed(2) : 0}%</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
