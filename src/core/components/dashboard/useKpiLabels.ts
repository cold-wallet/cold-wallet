// dashboard/useKpiLabels.ts — where the label of the total card and the Fiat / Crypto cards goes.
//
// A card's label ("TOTAL BALANCE", "FIAT", "CRYPTO") stands to the right of its amount when the two
// fit on one line. If not, the total card first tries the short "TOTAL", then puts its label above
// the amount; the Fiat / Crypto cards put theirs above. Where the three cards stand together (a row
// on a wide screen, a column on a phone lying on its side) they take one way: if one card needs its
// label above, all three do, so their amounts, bars and legends stay on one line.
//
// Measured, not guessed: the amount's width at its full size (FitText may have shrunk it), the
// label's width in its own font, the room inside the card, and whether the cards stand in one row
// (same top) or one column (same left and width) — read from the page, so it follows the CSS.
import { type RefObject, useLayoutEffect, useRef, useState } from 'react';

export type TotalLabel = 'full' | 'short' | 'stack';
export type CardLabel = 'inline' | 'stack';
export interface KpiLabels { total: TotalLabel; cards: CardLabel }

/** the space between an amount and its label */
const GAP = 12;

let canvas: HTMLCanvasElement | null = null;

/** The width of `text` in the font, case and letter spacing of `el`. */
function textWidth(el: HTMLElement, text: string): number {
  const cs = getComputedStyle(el);
  const t = cs.textTransform === 'uppercase' ? text.toUpperCase() : text;
  canvas ??= document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return el.getBoundingClientRect().width;
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const spacing = parseFloat(cs.letterSpacing) || 0;
  return ctx.measureText(t).width + spacing * t.length;
}

/** What decides a card's label: the room inside it, its amount's width at full size, and the
 *  width of its label (full, and short where it has one). */
export interface Parts { avail: number; value: number; full: number; short?: number }

function parts(card: HTMLElement | null): Parts | null {
  if (!card) return null;
  const val = card.querySelector<HTMLElement>('.kpi__val');
  const lbl = card.querySelector<HTMLElement>('.kpi__lbl');
  if (!val || !lbl) return null;
  const cs = getComputedStyle(card);
  const avail = card.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  // the text's own width (the box may be wider); some test DOMs have no range geometry
  const range = document.createRange();
  range.selectNodeContents(val);
  let shown = typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect().width : val.scrollWidth;
  // a leading digit rolling away (RollingNumber) is not part of the new amount
  val.querySelectorAll<HTMLElement>('.roll__col--out').forEach((c) => { shown -= c.getBoundingClientRect().width; });
  const size = parseFloat(getComputedStyle(val).fontSize) || 1;
  const max = parseFloat(card.dataset.max || '') || size;
  const { full, short } = lbl.dataset;
  return {
    avail, value: shown * max / size,
    full: textWidth(lbl, full || lbl.textContent || ''),
    short: short ? textWidth(lbl, short) : undefined,
  };
}

const fits = (p: Parts, label: number | undefined) => label !== undefined && p.value + GAP + label <= p.avail;

export function chooseLabels(total: Parts | null, cards: (Parts | null)[], together: boolean): KpiLabels {
  let t: TotalLabel = 'stack';
  if (total) t = fits(total, total.full) ? 'full' : fits(total, total.short) ? 'short' : 'stack';
  const present = cards.filter((c): c is Parts => !!c);
  let c: CardLabel = present.length && present.every((p) => fits(p, p.full)) ? 'inline' : 'stack';
  // (with one class there are no Fiat / Crypto cards: the total card stands alone)
  if (together && present.length && (t === 'stack' || c === 'stack')) { t = 'stack'; c = 'stack'; }
  return { total: t, cards: c };
}

/** The cards stand together: in one row (the same top) or in one column (the same left and width). */
export function standTogether(rects: { top: number; left: number; width: number }[]): boolean {
  if (rects.length < 2) return false;
  const near = (a: number, b: number) => Math.abs(a - b) < 1;
  const [first, ...rest] = rects;
  return rest.every((r) => near(r.top, first.top)) || rest.every((r) => near(r.left, first.left) && near(r.width, first.width));
}

/** Where an element sits in its layout, not on the screen: the scroll of every box around it is
 *  added back (on a wide screen the Fiat / Crypto cards scroll with the overview, the total card in
 *  the sidebar doesn't, so their screen positions part as soon as the overview is scrolled). */
export function layoutRect(el: HTMLElement): { top: number; left: number; width: number } {
  const r = el.getBoundingClientRect();
  let top = r.top;
  let left = r.left;
  for (let n = el.parentElement; n; n = n.parentElement) { top += n.scrollTop; left += n.scrollLeft; }
  return { top, left, width: r.width };
}

function measure(total: RefObject<HTMLElement>, cards: RefObject<HTMLElement>[]): KpiLabels {
  const els = [total.current, ...cards.map((r) => r.current)].filter((e): e is HTMLElement => !!e);
  const together = standTogether(els.map(layoutRect));
  return chooseLabels(parts(total.current), cards.map((r) => parts(r.current)), together);
}

/** Labels for the total card and the Fiat / Crypto cards. Measured again when the amounts change,
 *  when a card is resized, and once the page's fonts have loaded. */
export function useKpiLabels(total: RefObject<HTMLElement>, cards: RefObject<HTMLElement>[]): KpiLabels {
  const [labels, setLabels] = useState<KpiLabels>({ total: 'full', cards: 'inline' });
  const update = useRef<() => void>();
  update.current = () => {
    const next = measure(total, cards);
    setLabels((cur) => (cur.total === next.total && cur.cards === next.cards ? cur : next));
  };

  // the amounts as text: a render that changes none of them (a hover over the chart) measures nothing
  const seen = useRef<string | null>(null);
  useLayoutEffect(() => {
    const sig = [total, ...cards].map((r) => r.current?.querySelector('.kpi__val')?.textContent ?? '-').join('|');
    if (sig === seen.current) return;
    seen.current = sig;
    update.current?.();
  });

  // a resize re-renders nothing by itself: watch the cards, re-attached only when they come or go
  // (with an empty portfolio, or one class only, there are no Fiat / Crypto cards)
  const watched = useRef<(HTMLElement | null)[]>([]);
  const observer = useRef<ResizeObserver | null>(null);
  useLayoutEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const els = [total, ...cards].map((r) => r.current);
    if (observer.current && els.every((e, i) => e === watched.current[i])) return;
    watched.current = els;
    observer.current?.disconnect();
    const ro = new ResizeObserver(() => update.current?.());
    els.forEach((e) => { if (e) ro.observe(e); });
    observer.current = ro;
  });
  // (cleared, so that a remount, as StrictMode does in development, attaches a new one)
  useLayoutEffect(() => () => { observer.current?.disconnect(); observer.current = null; }, []);

  // the web font arriving changes every width
  useLayoutEffect(() => {
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    if (!fonts) return;
    const again = () => update.current?.();
    void fonts.ready?.then(again);
    fonts.addEventListener?.('loadingdone', again);
    return () => fonts.removeEventListener?.('loadingdone', again);
  }, []);

  return labels;
}
