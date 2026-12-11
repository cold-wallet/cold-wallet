// components/dashboard/ChartModal.tsx — the portfolio breakdown on the whole window (Expand): the
// dashboard's donut (Holding → Currency → Type) with its holdings named around it, or its treemap
// (Type → Holding), or the treemap colored by each holding's change (the change view, wherever there is a
// change to show), or the worth over the whole history (the History view, see HistoryChart). The charts say
// the balances themselves, so there is no list beside them; the line under the title says what the pointer
// is on (in the change view, its change rather than its share). The view is the dashboard's own choice
// (onView): chosen here, it is the one the dashboard shows, and keeps, once this is closed.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { amountDisplay, amountString } from '../../ui/format';
import { useMoney } from './useMoney';
import RollingNumber from './RollingNumber';
import DonutChart from './DonutChart';
import DonutLabels from './DonutLabels';
import { donutRings } from './donutRings';
import keepTabInside from '../../utils/keepTabInside';
import useBackCloses from '../../utils/useBackCloses';
import useLingeringHover from './useLingeringHover';
import TreemapChart from './TreemapChart';
import { changeTexts, type NotLoaded, type TreemapChange } from './changeText';
import ChangePeriods from './ChangePeriods';
import HistoryChart from './HistoryChart';
import HistoryKinds from './HistoryKinds';
import type { HistoryKind, HistorySeries } from '../../history/historySeries';
import type { ChangePeriod, HoldingChange, TotalChange } from '../../history/totalChange';
import { withOthers, type ArcSeg, type ClassSlice } from '../../ui/portfolio';
import { pointTime } from './historyAxis';

interface ChartModalProps {
  total: number;
  /** the dashboard's chart data: its classes and its rings (the treemap's tiles are the holdings) */
  classes: ClassSlice[];
  typeSegs: ArcSeg[];
  curSegs: ArcSeg[];
  leafSegs: ArcSeg[];
  /** the change view's tiles and how they say the change (see TreemapChart): wherever there is a change to show */
  changeSegs?: ArcSeg[];
  change?: TreemapChange;
  /** the change view's periods, as the dashboard has them (see ChangePeriods) */
  periods?: { changes: TotalChange[]; shown: TotalChange | null; onChoose: (period: ChangePeriod) => void };
  /** the History view, as the dashboard has it: what it draws, and how (see HistoryChart) */
  history?: {
    series: HistorySeries | null;
    kind: HistoryKind;
    onKind: (kind: HistoryKind) => void;
    colorOf: (key: string) => string;
    nameOf: (key: string) => string;
    layerOf: (holdingKey: string) => string | undefined;
    fmt: (value: number, short?: boolean) => string;
    sourceName?: (key: string) => string;
    onDelete?: (at: number, total: string) => void;
  };
  /** the holdings drawn plus those without a price yet (DonutChart's centre) */
  of?: number;
  /** the view chosen (as on the dashboard; one that has nothing to show here gives way to the treemap) */
  chart: ViewMode;
  /** the view chosen here: the dashboard's choice from then on; without it, this one's own */
  onView?: (view: ViewMode) => void;
  hidden: boolean;
  onClose: () => void;
}

export type ViewMode = 'change' | 'tree' | 'donut' | 'history';

const VIEWS = [['change', 'Heatmap'], ['tree', 'Treemap'], ['donut', 'Donut'], ['history', 'History']] as const;
const holdings = (n: number) => n + ' holding' + (n === 1 ? '' : 's');

export default function ChartModal({ total, classes, typeSegs, curSegs, leafSegs, changeSegs, change, periods, history, of, chart, onView, hidden, onClose }: ChartModalProps) {
  const [hotKey, setHotKey] = useState<string | null>(null);
  const money = useMoney();
  const [own, setOwn] = useState<ViewMode>(chart);
  const chosen = onView ? chart : own;
  const setView = onView ?? setOwn;
  // (the change view while there is one)
  const view = (chosen === 'change' && !(change && changeSegs)) || (chosen === 'history' && !history) ? 'tree' : chosen;
  const views = VIEWS.filter(([k]) => (k !== 'change' || (change && changeSegs)) && (k !== 'history' || history));

  // Only the key is kept: what it says is read from the current data, so the line under the title
  // follows a price update as the donut's centre does, and a slice that went away (it or its whole ring
  // is no longer drawn) goes back to the total. The treemap draws every holding, also one too small
  // for a slice, but for the smallest of a type, which are one tile (withOthers).
  // (the History view: its holdings' layers, which say the holding as a tile does)
  const segs = view === 'donut' ? donutRings(typeSegs, curSegs, leafSegs).flatMap((r) => r.segs)
    : view === 'history' ? leafSegs : withOthers(view === 'change' && changeSegs ? changeSegs : leafSegs);
  const focus = hotKey === null ? undefined : segs.find((s) => s.key === hotKey);
  // a slice that went away under the pointer sends it no leave: forget its key, so it doesn't come back
  // with the slice (a price that is loading again) while the pointer is elsewhere
  const gone = hotKey !== null && !focus;
  useEffect(() => { if (gone) setHotKey(null); }, [gone]);

  const setHot = useLingeringHover(setHotKey);
  const hot = focus?.key ?? null;

  // Escape closes the view. It takes the keyboard on opening, so that Enter or Space doesn't press the
  // button under it again, keeps Tab on its own buttons (the page under it isn't seen), and gives it
  // back on closing.
  const box = useRef<HTMLDivElement>(null);
  useBackCloses(onClose);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); close.current(); } else keepTabInside(e, box.current);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  /** what the pointer is on: a holding's name, source and amount, or a group's name and how many holdings it has */
  const about = (s: ArcSeg): string[] => {
    // (the small holdings of a type: who they are, its tip says)
    if (Array.isArray(s.members)) return [s.label, holdings(s.members.length)];
    if (s.key.startsWith('hold:')) {
      const amount = amountString(amountDisplay(String(s.amount), Number(s.scale), s.unitUsd as number | undefined)) + '\u00A0' + s.label;
      return [String(s.fullName || s.label), String(s.srcLabel || ''), hidden ? '' : amount].filter(Boolean);
    }
    const ofGroup = s.key.startsWith('cur:') ? (l: ArcSeg) => 'cur:' + l.cur === s.key : (l: ArcSeg) => 'type:' + l.kind === s.key;
    return [s.label, holdings(leafSegs.filter(ofGroup).length)];
  };
  const [name, ...rest] = focus ? about(focus) : [];
  const withPeriods = view === 'change' && !!periods && periods.changes.length > 0;
  const series = view === 'history' ? history?.series ?? null : null;
  // Heatmap's button goes once its periods are shown: one pressed from the keyboard leaves the focus with the
  // period chosen (as on the dashboard)
  const periodsTakeFocus = useRef(false);
  useLayoutEffect(() => {
    if (!periodsTakeFocus.current || !withPeriods) return;
    periodsTakeFocus.current = false;
    const period = box.current?.querySelector<HTMLElement>('[aria-label="Heatmap over"] button[aria-pressed="true"]');
    if (period && (!document.activeElement || document.activeElement === document.body)) period.focus({ preventScroll: true });
  }, [withPeriods]);

  // The History view's choice as one button opening a menu where its buttons would cut the title short (beside
  // it, as on a phone on its side): measured again as the window's size, a font or what it says change.
  const head = useRef<HTMLDivElement>(null);
  const kindKey = series && history ? history.kind : null;
  useLayoutEffect(() => {
    const el = head.current;
    if (!el || !kindKey) return;
    const fit = () => {
      const title = el.querySelector<HTMLElement>('.fs__title');
      el.dataset.fit = '';
      if (title && title.scrollWidth > title.clientWidth + 0.5) el.dataset.fit = 'menu';
    };
    fit();
    const fonts = document.fonts;
    fonts?.addEventListener?.('loadingdone', fit);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    ro?.observe(el);
    return () => { fonts?.removeEventListener?.('loadingdone', fit); ro?.disconnect(); delete el.dataset.fit; };
  }, [kindKey]);

  return (
    <div className="scrim fs-scrim">
      <div className="fs" ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="fs-title">
        <div ref={head} className={'fs__head' + (withPeriods || series ? ' fs__head--periods' : '')}>
          <div className="fs__what">
            <div className="fs__title" id="fs-title">Portfolio breakdown</div>
            <div className="fs__sub">
              {focus
                ? (
                  <div className="fs__focus">
                    <span className="fs__name">{name}</span>
                    <span className="fs__rest">{'\u00A0· ' + rest.map((t) => t + ' · ').join('')}<span className="num">{money.mask(focus.usd, hidden)} · {view === 'change' && change
                      ? changeTexts(focus.delta as HoldingChange | undefined, change, hidden, focus.notLoaded as NotLoaded | undefined).about
                      : focus.pct.toFixed(2) + '%'}</span></span>
                  </div>
                )
                : <><span className="num"><RollingNumber text={money.mask(total, hidden)} /></span> · {of !== undefined && of > leafSegs.length ? `${leafSegs.length} of ${holdings(of)}` : holdings(leafSegs.length)}{view === 'change' && change ? ' · change over ' + change.over : ''}{series && series.times.length > 1 ? ' · since ' + pointTime(series.times[0], series.times[series.times.length - 1]) : ''}</>}
            </div>
          </div>
          <div className="fs__tools">
            {withPeriods && periods && (
              <ChangePeriods {...periods} className="seg" />
            )}
            {series && history && <HistoryKinds kind={history.kind} onChoose={history.onKind} className="seg seg--kinds" />}
            {/* a mouseover, not a mouseenter: React leaves that out where the pointer comes from something it
                hasn't seen it leave (see pointAt) */}
            <div className="seg fs__views" role="group" aria-label="View" onMouseOver={() => setHotKey(null)}>
              {/* (Heatmap gives way to its periods while it is shown, as on the dashboard) */}
              {views.filter(([k]) => !(k === 'change' && withPeriods)).map(([k, lbl]) => (
                <button key={k} className={view === k ? 'on' : ''} aria-pressed={view === k}
                        onClick={(e) => { periodsTakeFocus.current = k === 'change' && document.activeElement === e.currentTarget; setView(k); setHotKey(null); }}>{lbl}</button>
              ))}
            </div>
          </div>
          <button className="iconbtn fs__close" title="Close" onClick={onClose}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        <div className="fs__chart">
          {series && history ? (
            <HistoryChart series={series} kind={history.kind} colorOf={history.colorOf} nameOf={history.nameOf} layerOf={history.layerOf}
                          fmt={history.fmt} hidden={hidden} hot={hot} setHot={setHot} now={series.times[series.times.length - 1] ?? Date.now()}
                          sourceName={history.sourceName} onDelete={history.onDelete} />
          ) : view === 'donut' ? (
            <DonutLabels leafSegs={leafSegs} hidden={hidden} hot={hot} setHot={setHot}>
              {(size) => (
                <DonutChart typeSegs={typeSegs} curSegs={curSegs} leafSegs={leafSegs} total={total} hidden={hidden}
                            count={leafSegs.length} of={of} hot={hot} setHot={setHot} size={size} />
              )}
            </DonutLabels>
          ) : (
            <TreemapChart detailed classes={classes} leafSegs={view === 'change' && changeSegs ? changeSegs : leafSegs} hidden={hidden}
                          hot={hot} setHot={setHot} change={view === 'change' ? change : undefined} />
          )}
        </div>
      </div>
    </div>
  );
}
