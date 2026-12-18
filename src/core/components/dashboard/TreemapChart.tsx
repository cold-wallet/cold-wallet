// components/dashboard/TreemapChart.tsx — squarified treemap allocation view (Type → Holding), on the
// dashboard and in the expanded view.
//
// Laid out in the treemap's own pixels, so its tiles are as square as its box allows on any screen.
// A tile says the holding's name and share when they fit inside it, and its amount as well when that
// fits too, whole: an amount is never cut short or abbreviated. The name may be cut short, keeping at
// least its first characters and its currency; failing that the tile says its ticker (see
// treemapFit). The sizes come from a
// hidden tile, so the fit follows the CSS. Until the box is measured (the first frame, test DOMs) it
// is laid out as 1000×500 and only big tiles are labelled, without amounts.
// The expanded view's tiles (`detailed`) say the holding's worth too, and the low ones what fits on one line.
// The fiat and crypto blocks are set apart by a line, without labels: their shares are on the cards
// of the dashboard.
// The change view (`change`) is the same treemap, its tiles colored by each holding's change over a
// period (see changeSegs) and saying that change in place of the amount and the share: its sum and its %,
// "new" for a holding that wasn't there then.
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { squarifyMin, type SquarifyCell } from '../../ui/geometry';
import { amountDisplay, amountString } from '../../ui/format';
import { useMoney } from './useMoney';
import { holdingName } from '../../ui/visual';
import { MAX_WIDENED_SHARE, OTHERS_PCT, withOthers, type ArcSeg, type ClassSlice } from '../../ui/portfolio';
import { isLight } from '../../ui/palette';
import textWidth from './textWidth';
import { outerCorners, tileLine, tileText, withUsd, type TileFit, type TileMetrics } from './treemapFit';
import type { HoldingChange } from '../../history/totalChange';
import { changeTexts, type NotLoaded, type TreemapChange } from './changeText';
import { pointAt } from './useLingeringHover';


/** the height a tile's tip needs above or under it, px; less on both sides: over the tile */
const TIP_ROOM = 52;
/** the least room between a tip and the treemap's edges, px */
const TIP_MARGIN = 4;
/** px: the height of a tip's two lines and its padding, and of a line of its list (see .tm-tip), a little
 *  more than drawn: the list is cut to what the treemap's height has room for */
const TIP_HEAD = 56;
const TIP_ROW = 17;
/** px: no tile narrower or shorter, where the room allows: a line of its colour between its 1.5px borders
 *  (which let some of it through), enough to be seen without making a tiny holding look like more */
const MIN_SIDE = 4;

interface TreemapChartProps {
  classes: ClassSlice[];
  leafSegs: ArcSeg[];
  hot: string | null;
  setHot: (key: string | null) => void;
  /** amounts are hidden (the privacy toggle): tiles show no amount */
  hidden: boolean;
  /** tiles say the holding's worth as well, and low ones are labelled on one line (the expanded view) */
  detailed?: boolean;
  /** the change view: the tiles (changeSegs) say each holding's change */
  change?: TreemapChange;
}

interface GroupCell extends SquarifyCell { key: string; }
interface LeafCell extends SquarifyCell, Pick<ArcSeg, 'key' | 'label' | 'color' | 'pct' | 'usd'> {
  srcLabel?: string; amount?: string; scale?: number; unitUsd?: number;
  /** the holding's name, as its row in the list has it */
  fullName?: string;
  /** the same with its coin by its ticker ("Spot · BTC"): on its tile, beside the coin's code */
  short?: string;
  /** with its ticker and its coin's name: "ETH Ether", "Spot · BTC Bitcoin" */
  tile?: string;
  /** its change, in the change view (none where it isn't known) */
  delta?: HoldingChange;
  /** why its change isn't known (changeSegs, withOthers) */
  notLoaded?: NotLoaded;
  /** the holdings in it, where it is the small ones of a type together (withOthers) */
  members?: ArcSeg[];
}

/** how many of the small holdings a screen reader names on their tile, the rest counted (the tip is cut too) */
const SAID_ROWS = 10;
/** a line of an Others tile's tip: a holding in it, its colour, and its worth (its change, in the change view) */
/** (`src`: where it is held, kept apart from the name so that a cut name still tells two of the same coin
 *  apart, "XLM S… · OKX" and "XLM S… · Binance") */
interface TipRow { key: string; name: string; src: string; value: string; color: string }

/** px added to a measured text: the browser rounds the widths it lays out, and cuts a text that is a
 *  64th of a pixel wider than its tile */
const ROUNDING = 1 / 16;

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

export default function TreemapChart({ classes, leafSegs, hot, setHot, hidden, detailed = false, change }: TreemapChartProps) {
  const root = useRef<HTMLDivElement>(null);
  const money = useMoney();
  const probeCell = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [probe, setProbe] = useState<Probe | null>(null);
  /** fonts loaded so far: what was measured with another one is measured again */
  const [fonts, setFonts] = useState(0);

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const reprobe = () => setProbe(readProbe(probeCell.current));
    const same = (a: TileMetrics, b: TileMetrics) => (Object.keys(a) as (keyof TileMetrics)[]).every((k) => a[k] === b[k]);
    const measure = () => {
      const w = el.clientWidth, h = el.clientHeight;
      setSize((s) => (w > 0 && h > 0 ? (s && s.w === w && s.h === h ? s : { w, h }) : null));
      // read again: a treemap that wasn't laid out yet had no sizes, and the expanded view's text grows
      // with the window
      setProbe((p) => { const now = readProbe(probeCell.current); return p && now && same(p.m, now.m) ? p : now; });
    };
    measure();
    reprobe();
    // a web font that loads later (each script's part of a font loads when first used) changes the widths
    const fonts = document.fonts;
    const onFonts = () => { reprobe(); setFonts((n) => n + 1); };
    fonts?.addEventListener?.('loadingdone', onFonts);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(el);
    return () => { fonts?.removeEventListener?.('loadingdone', onFonts); ro?.disconnect(); };
  }, []);

  const { w: W, h: H } = size || FALLBACK;
  const pc = (v: number, t: number) => (v / t) * 100 + '%';

  // the small holdings of a type as one tile (withOthers)
  const shown = useMemo(() => withOthers(leafSegs), [leafSegs]);

  // Laid out and fitted once per change of the data, the box or the fonts, not on every hover.
  const { groups, tiles } = useMemo(() => {
    // a class or holding worth nothing gets no tile: a zero-size one would still draw its label, on
    // top of the others in a corner
    // (none thinner than MIN_SIDE: a tiny one would be all border, hidden under its neighbours'; those
    // widened so take a tenth of the room at most, as the donut's slices do)
    // The small holdings' tile drawn as big as one of OTHERS_PCT at least, though they may be worth less
    // together (two of 0.2%): no smaller than either one's threshold, its room taken from the others by their
    // shares (it says what they are worth: only its size is more)
    // (OTHERS_PCT of the treemap as drawn, which that makes bigger: the sum of all as drawn, found in a few
    // steps; each adds a hundredth of the last at most)
    let all = shown.reduce((s, l) => s + Math.max(l.usd, 0), 0);
    const drawn = (l: ArcSeg) => (l.members ? Math.max(l.usd, (all * OTHERS_PCT) / 100) : l.usd);
    for (let i = 0; i < 4; i++) all = shown.reduce((s, l) => s + Math.max(drawn(l), 0), 0);
    const groups = squarifyMin(
      classes.filter((c) => c.usd > 0).map((c) => ({
        key: c.key, value: c.usd + shown.reduce((s, l) => (l.kind === c.key && l.usd > 0 ? s + drawn(l) - l.usd : s), 0),
      })), 0, 0, W, H, MIN_SIDE, MAX_WIDENED_SHARE,
    ) as GroupCell[];
    const cells: LeafCell[] = [];
    groups.forEach((g) => {
      const items = shown.filter((l) => l.kind === g.key && l.usd > 0).map((l) => ({ ...l, value: drawn(l) }));
      (squarifyMin(items, g.x, g.y, g.w, g.h, MIN_SIDE, MAX_WIDENED_SHARE) as LeafCell[]).forEach((s) => cells.push(s));
    });

    const widths = new Map<string, number>();
    const width = (text: string, font: 'label' | 'num') => {
      const k = font + '|' + text;
      let v = widths.get(k);
      if (v === undefined && probe) widths.set(k, v = textWidth(font === 'label' ? probe.b : probe.num, text) + ROUNDING);
      return v ?? 0;
    };

    // (the same token on two addresses, "BTC Spot" on two exchanges)
    const called = new Map<string, number>();
    const nameOf = (c: LeafCell) => c.fullName || c.label;
    cells.forEach((c) => called.set(nameOf(c), (called.get(nameOf(c)) ?? 0) + 1));

    const tiles = cells.map((c) => {
      const delta = change ? changeTexts(c.delta, change, hidden, c.notLoaded) : null;
      if (c.members) return othersTile(c, delta);
      const share = delta ? delta.share : c.pct.toFixed(1) + '%';
      const name = nameOf(c);
      // how much of its currency it holds: the change view's tile says its change in its place
      const held = c.amount && typeof c.scale === 'number' ? amountString(amountDisplay(c.amount, c.scale, c.unitUsd)) : '';
      const amount = delta ? delta.sum : held;
      const heldText = hidden || !held ? '' : held + '\u00A0' + c.label;
      const named = name + (c.srcLabel ? ' · ' + c.srcLabel : '');
      const usd = detailed && !hidden ? money.fmt(c.usd, { cents: false }) : undefined;
      // On the tile as in the legend, its source after it, with its code: the amount under it has none ("ETH Ether ·
      // Cash / Manual", "Spot · BTC Bitcoin · Binance"). Where that doesn't fit whole, without its coin's name, the
      // ticker says it ("ETH · Cash / Manual"); then without its source too ("Spot · BTC"), unless another is
      // called the same; cut where even that doesn't fit ("Spot · B…").
      const twin = (called.get(name) ?? 0) > 1;
      const src = c.srcLabel ? ' · ' + c.srcLabel : '';
      const fitOf = (tileName: string) => {
        const texts = { name: tileName, code: c.label, share, amount: hidden ? undefined : amount, usd };
        const fit: TileFit | null = !size || !probe
          ? ((c.w / W) * 100 > 8 && (c.h / H) * 100 > 13 ? { label: c.label, amount: false } : null)
          : tileText(c.w, c.h, texts, probe.m, width);
        return { texts, fit };
      };
      const short = holdingName(c.short || name, c.label);
      const tries = [holdingName(c.tile || c.short || name, c.label) + src, short + src, ...(twin ? [] : [short])];
      // (the first said whole; else the last, cut)
      let tried = fitOf(tries[0]);
      for (const t of tries.slice(1)) {
        if (tried.fit?.label === tried.texts.name) break;
        tried = fitOf(t);
      }
      const { texts, fit } = tried;
      const line = detailed && !fit && size && probe ? tileLine(c.w, c.h, texts, probe.m, width) : null;
      // a tile that shows its whole name, its source and its amount (or amounts are hidden) needs no tooltip:
      // it would only repeat it; unless another is called the same and it has no source to tell them apart by
      const told = (!twin || !!c.srcLabel) && !!fit && fit.label === texts.name && (!src || texts.name.endsWith(src))
        && (fit.amount || hidden || !amount) && (!usd || fit.usd);
      const heldSaid = heldText.replace('\u00A0', ' ');
      const title = delta
        ? [named, heldSaid, delta.about].filter(Boolean).join(' · ')
        : told ? undefined : (heldSaid ? heldSaid + ' · ' : '') + (usd ? usd + ' · ' : '') + named + ' · ' + c.pct.toFixed(2) + '%';
      // what a tile doesn't say itself, said beside it while it is pointed at or tapped (a phone has no
      // tooltips): one too small for its name, its source or its amount (its change, in the change view).
      // One that says them all has none, in the change view too (how much of its currency it holds is in
      // the list beside it; its title says it to a screen reader)
      const tip = told ? null : delta ? { name: named, about: [heldText, delta.about].filter(Boolean).join(' · ') }
        : { name: named, about: [heldText, usd ?? '', c.pct.toFixed(2) + '%'].filter(Boolean).join(' · ') };
      return { c, share: fit?.usd ? withUsd(texts) : share, amount, fit, line, title, tip: tip && { ...tip, rows: undefined as TipRow[] | undefined } };
    });

    /** The small holdings of a type together: its name, how many, their worth and share (their change
     *  together, in the change view), and on its tip each of them, always: the tile can't list them. */
    function othersTile(c: LeafCell, delta: ReturnType<typeof changeTexts> | null) {
      const members = c.members ?? [];
      const share = delta ? delta.share : c.pct.toFixed(1) + '%';
      const amount = delta ? delta.sum : '';
      const usd = detailed && !hidden ? money.fmt(c.usd, { cents: false }) : undefined;
      const texts = { name: c.label, code: 'Others', share, amount: hidden ? undefined : amount, usd };
      const fit: TileFit | null = !size || !probe
        ? ((c.w / W) * 100 > 8 && (c.h / H) * 100 > 13 ? { label: c.label, amount: false } : null)
        : tileText(c.w, c.h, texts, probe.m, width);
      const line = detailed && !fit && size && probe ? tileLine(c.w, c.h, texts, probe.m, width) : null;
      const count = members.length + ' holdings';
      const about = delta ? [count, delta.about].join(' · ')
        : [count, hidden ? '' : money.fmt(c.usd, { cents: c.usd < 10 }), c.pct.toFixed(2) + '%'].filter(Boolean).join(' · ');
      // In the change view each says its own change, the ones that moved the most first: the tile is
      // colored by their change together, which may be little where some gained and others lost.
      const rows: TipRow[] = members.map((m) => {
        const t = change ? changeTexts(m.delta as HoldingChange | undefined, change, hidden, m.notLoaded as NotLoaded | undefined) : null;
        return {
          key: m.key, color: m.color,
          name: String(m.fullName || m.label), src: m.srcLabel ? ' · ' + m.srcLabel : '',
          value: t ? (t.sum && t.sum !== t.share ? t.sum + ' · ' + t.share : t.share)
            : hidden ? m.pct.toFixed(2) + '%' : money.fmt(m.usd, { cents: m.usd < 10 }),
        };
      });
      if (change) {
        const moved = (key: string) => Math.abs((members.find((m) => m.key === key)?.delta as HoldingChange | undefined)?.change ?? -1);
        rows.sort((a, b) => moved(b.key) - moved(a.key));
      }
      const said = rows.slice(0, SAID_ROWS).map((r) => r.name + r.src + ' ' + r.value).join(', ');
      const title = c.label + ' · ' + about + ': ' + said + (rows.length > SAID_ROWS ? ', and ' + (rows.length - SAID_ROWS) + ' more' : '');
      return { c, share: fit?.usd ? withUsd(texts) : share, amount, fit, line, title, tip: { name: c.label, about, rows } };
    }
    return { groups, tiles };
  }, [classes, shown, size, probe, hidden, detailed, W, H, money, change]);

  // Only a key with a tile dims the others: not one of a tile that went away under the pointer, nor a
  // currency or type of the donut that was there a moment ago.
  // (the small holdings' tile also for one of them: the list beside the treemap points at it)
  const isHot = (c: LeafCell) => hot !== null && (c.key === hot || !!c.members?.some((m) => m.key === hot));
  const hasHot = tiles.some((t) => isHot(t.c));
  // (the expanded view says it in the line under its title: no tip there to say it twice, but for the small
  // holdings' list)
  const hotTile = tiles.find((t) => isHot(t.c) && t.tip && (!detailed || t.c.members));
  // Their list as long as the treemap has room for, the rest counted; the one pointed at in the list beside
  // the treemap always in it, and marked.
  const tipRows = (() => {
    const rows = hotTile?.tip?.rows;
    if (!rows) return null;
    const most = Math.max(2, Math.floor((H - 2 * TIP_MARGIN - TIP_HEAD) / TIP_ROW));
    if (rows.length <= most) return { rows, more: 0 };
    const seen = rows.slice(0, most - 1);
    const pointed = rows.findIndex((r) => r.key === hot);
    if (pointed >= most - 1) seen[seen.length - 1] = rows[pointed];
    return { rows: seen, more: rows.length - seen.length };
  })();
  // The tip is placed in two steps, both before it is seen: its height is measured, which picks the side
  // of its tile it goes on (one that wraps is taller than TIP_ROOM); then it is moved back inside the
  // treemap where it would still stick out past an edge (a long one from a tile near the middle). Again
  // when it says something else, its tile moves, the treemap's size changes or a font loads.
  const tipBox = useRef<HTMLDivElement>(null);
  const tipFor = hotTile?.tip ? [hotTile.c.key, hotTile.tip.name, hotTile.tip.about, tipRows ? tipRows.rows.map((r) => r.key + r.value).join() + hot : '', hotTile.c.x, hotTile.c.y, hotTile.c.w, hotTile.c.h, W, H, fonts].join('|') : '';
  const [tipPlace, setTipPlace] = useState({ tipFor: '', h: 0, dx: 0, dy: 0, settled: false });
  const place = tipPlace.tipFor === tipFor ? tipPlace : null;
  const { dx, dy } = place?.settled ? place : { dx: 0, dy: 0 };
  useLayoutEffect(() => {
    const t = tipBox.current, r = root.current;
    if (!tipFor || !t || !r || (tipPlace.tipFor === tipFor && tipPlace.settled)) return;
    const tb = t.getBoundingClientRect(), rb = r.getBoundingClientRect();
    if (!rb.width) return;
    if (tipPlace.tipFor !== tipFor) { setTipPlace({ tipFor, h: tb.height, dx: 0, dy: 0, settled: false }); return; }
    const back = (start: number, end: number, from: number, to: number) =>
      end > to - TIP_MARGIN ? to - TIP_MARGIN - end : start < from + TIP_MARGIN ? from + TIP_MARGIN - start : 0;
    setTipPlace({ ...tipPlace, dx: back(tb.left, tb.right, rb.left, rb.right), dy: back(tb.top, tb.bottom, rb.top, rb.bottom), settled: true });
  }, [tipFor, tipPlace]);
  // Beside the tile: above or under it, where there is more room, from its left edge or to its right one
  // (by the half it is in), inside the treemap; over its middle where neither side has room for it.
  const tipStyle = (c: LeafCell): React.CSSProperties => {
    const above = c.y, below = H - (c.y + c.h);
    // (px of the treemap once measured; before, TIP_ROOM)
    const room = place?.h ? place.h + 2 * TIP_MARGIN : TIP_ROOM;
    const x: React.CSSProperties = c.x + c.w / 2 < W / 2
      ? { left: `max(${TIP_MARGIN}px, ${pc(c.x, W)})` } : { right: `max(${TIP_MARGIN}px, ${pc(W - c.x - c.w, W)})` };
    const shift = `translate(${dx}px, ${dy}px)`;
    if (Math.max(above, below) < room) return { ...x, top: pc(c.y + c.h / 2, H), transform: shift + ' translateY(-50%)' };
    return { ...x, transform: shift, ...(above > below
      ? { bottom: `calc(${pc(H - c.y, H)} + ${TIP_MARGIN}px)` } : { top: `calc(${pc(c.y + c.h, H)} + ${TIP_MARGIN}px)` }) };
  };

  return (
    <div ref={root} className={'treemap' + (hasHot ? ' has-hover' : '')}>
      {/* the hidden tile the fit is measured on */}
      <div ref={probeCell} className="tm-cell tm-probe" aria-hidden="true">
        <div className="tm-cell__in"><b>M</b><span>0</span></div>
      </div>
      {tiles.map(({ c, share, amount, fit, line, title }) => (
        <div
          key={c.key}
          className={'tm-cell' + (isLight(c.color) ? ' tm-cell--light' : '') + (isHot(c) ? ' hot' : '')}
          style={{ left: pc(c.x, W), top: pc(c.y, H), width: pc(c.w, W), height: pc(c.h, H), background: c.color, ...outerCorners(c, W, H) }}
          {...pointAt(setHot, c.key)}
          // what it is, for a screen reader: the tip beside it says it on the screen (a tooltip would say it twice)
          role={title ? 'img' : undefined}
          aria-label={title}
        >
          {fit && (
            <div className="tm-cell__in">
              <b>{fit.label}</b>
              {fit.amount && <span className="tm-cell__amt">{amount}</span>}
              <span>{share}</span>
            </div>
          )}
          {line && <div className="tm-cell__in tm-cell__in--line"><b>{line}</b></div>}
        </div>
      ))}
      {hotTile?.tip && (
        // (a screen reader has the tile's label: the tip only says it on the screen)
        <div ref={tipBox} className="tm-tip" aria-hidden="true" style={tipStyle(hotTile.c)}>
          <b>{hotTile.tip.name}</b>
          <span className="num">{hotTile.tip.about}</span>
          {tipRows && (
            <ul>
              {tipRows.rows.map((r) => (
                <li key={r.key} className={r.key === hot ? 'on' : undefined}>
                  <i style={{ background: r.color }} /><span><span>{r.name}</span>{r.src && <span>{r.src}</span>}</span><span className="num">{r.value}</span>
                </li>
              ))}
              {tipRows.more > 0 && <li className="tm-tip__more"><span>{'+' + tipRows.more + ' more'}</span></li>}
            </ul>
          )}
        </div>
      )}
      {/* the line between fiat and crypto; their shares are on the dashboard's cards, not repeated here */}
      {groups.map((g) => (
        <div
          key={'g' + g.key}
          className="tm-group"
          style={{ left: pc(g.x, W), top: pc(g.y, H), width: pc(g.w, W), height: pc(g.h, H), ...outerCorners(g, W, H) }}
        />
      ))}
    </div>
  );
}
