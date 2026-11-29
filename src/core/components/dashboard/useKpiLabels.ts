// dashboard/useKpiLabels.ts — where the label of the total card and the Fiat / Crypto cards goes.
//
// A card's label ("TOTAL BALANCE", "FIAT", "CRYPTO") stands to the right of its amount when the two
// fit on one line. If not, the total card first tries the short "TOTAL", then puts its label above
// the amount; the Fiat / Crypto cards put theirs above. Where the three cards stand together (a row
// on a wide screen, a column on a phone lying on its side) they take one way: if one card needs its
// label above, all three do, so their amounts, bars and legends stay on one line.
//
// Measured, not guessed: the amount's width at its full size (FitText may have shrunk it), the
// label's width in its own font, and the room inside the card.
import { type RefObject, useLayoutEffect, useState } from 'react';

export type TotalLabel = 'full' | 'short' | 'stack';
export type CardLabel = 'inline' | 'stack';
export interface KpiLabels { total: TotalLabel; cards: CardLabel }

/** the space between an amount and its label */
const GAP = 12;
/** where the three cards stand together: the wide layout, and a phone on its side (see design.css) */
const TOGETHER = '(min-width: 981px), (min-width: 561px) and (max-width: 980px) and (max-height: 560px) and (orientation: landscape)';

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
  const shown = typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect().width : val.scrollWidth;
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

function measure(total: RefObject<HTMLElement>, cards: RefObject<HTMLElement>[]): KpiLabels {
  const together = typeof window.matchMedia === 'function' && window.matchMedia(TOGETHER).matches;
  return chooseLabels(parts(total.current), cards.map((r) => parts(r.current)), together);
}

/** Labels for the total card and the Fiat / Crypto cards; re-measured on every render and resize. */
export function useKpiLabels(total: RefObject<HTMLElement>, cards: RefObject<HTMLElement>[]): KpiLabels {
  const [labels, setLabels] = useState<KpiLabels>({ total: 'full', cards: 'inline' });

  const update = () => {
    const next = measure(total, cards);
    setLabels((cur) => (cur.total === next.total && cur.cards === next.cards ? cur : next));
  };

  useLayoutEffect(update);

  // a resize re-renders nothing by itself: measure then too (re-attached each render, as the cards
  // come and go with an empty portfolio)
  useLayoutEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    [total, ...cards].forEach((r) => { if (r.current) ro.observe(r.current); });
    return () => ro.disconnect();
  });

  return labels;
}
