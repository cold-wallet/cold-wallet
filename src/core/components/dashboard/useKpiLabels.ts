// dashboard/useKpiLabels.ts — where the label of the total card and the Fiat / Crypto cards goes.
//
// A card's label ("TOTAL BALANCE", "FIAT", "CRYPTO") stands to the right of its amount when the two
// fit on one line. If not, the total card first tries the short "TOTAL", then puts its label above
// the amount; the Fiat / Crypto cards put theirs above. Where the three cards stand together (a row
// on a wide screen, a column on a phone lying on its side) they take one way: if one card needs its
// label above, all three do, so their amounts, bars and legends stay on one line. When the total shows
// how it has changed (TotalChange), that takes the label's place to the right of the amount (the label is
// then above it only where the three stand together and the others need theirs above), unless the total
// would have to shrink below the Fiat / Crypto amounts' size to leave it room: then the change is a line
// under the total, and the label goes beside or above the amount as it would without the change. In a row
// the change stays beside (a line under the total would put its bar out of line with the others'), its sum
// shortened ("+₫19.9T") where it has no room in full. On a very short screen the CSS can ask for the Fiat /
// Crypto labels beside their amounts whatever that costs the amounts (--kpi-cards: inline, see design.css): a
// line above each would be more than the screen has; the total's label goes then as it would alone. What a
// card has to say after its label ("CRYPTO · 1 NOT COUNTED", where the screen shows it there) counts in the
// label's width: never beside the amount at the cost of its size.
//
// Measured, not guessed: the amount's width at its full size (FitText may have shrunk it), the
// label's width in its own font, the room inside the card, and whether the cards stand in one row
// (same top) or one column (same left and width) — read from the page, so it follows the CSS.
import { type RefObject, useLayoutEffect, useRef, useState } from 'react';
import textWidth from './textWidth';
import { ROLL_LANDED_MS } from './RollingNumber';

export type TotalLabel = 'full' | 'short' | 'stack';
export type CardLabel = 'inline' | 'stack';
/** where the total's change goes: in the label's place beside the amount (its sum shortened: 'short'), or
 *  in a line under it */
export type ChangePlace = 'beside' | 'short' | 'below';
export interface KpiLabels { total: TotalLabel; cards: CardLabel; change: ChangePlace }
/** how the cards stand: in one row, in one column, or neither */
export type Together = 'row' | 'column' | null;

/** the space between an amount and its label */
const GAP = 12;
/** FitText shrinks an amount a little more than it must (to 97%) */
const FIT_ROOM = 0.97;

/** What decides a card's label: the room inside it, its amount's width at full size (with the total's
 *  caret), and the width of its label (full, and short where it has one). For the total showing its
 *  change, also the change's width (as two lines) and the amount's at the size of the Fiat / Crypto
 *  amounts. */
export interface Parts { avail: number; value: number; full: number; short?: number; delta?: number; least?: number }

const widthOf = (el: Element | null) => (el ? el.getBoundingClientRect().width : 0);

function parts(card: HTMLElement | null, small?: number): Parts | null {
  if (!card) return null;
  const val = card.querySelector<HTMLElement>('.kpi__val');
  const lbl = card.querySelector<HTMLElement>('.kpi__lbl');
  const delta = card.querySelector('.kpi__delta');
  if (!val || (!lbl && !delta)) return null;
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
  // the total's caret goes with its amount
  const caret = card.querySelector('.kpi__cur-caret');
  const beside = caret ? widthOf(caret) + (parseFloat(getComputedStyle(caret).marginLeft) || 0) : 0;
  let change: Pick<Parts, 'delta' | 'least'> = {};
  if (delta) {
    // (its sum, in full however it is shown now, and its % one under the other, however they stand now)
    const sum = delta.querySelector<HTMLElement>('b');
    const width = Math.max(sum ? textWidth(sum, sum.dataset.full || sum.textContent || '') : 0, widthOf(delta.querySelector('span')));
    // (shrunk, FitText leaves itself a little room: see FitText)
    change = { delta: width, least: shown * (small ?? max) / size / FIT_ROOM + beside };
  }
  // (the label is there, if hidden, while the change is beside the amount: measured for where it'd go)
  const { full, short } = lbl?.dataset ?? {};
  // what a card has to say after its label, where the screen shows it there (design.css): beside the
  // amount only if it fits with it, never taking the amount's room; above it otherwise
  const note = lbl?.querySelector<HTMLElement>('.kpi__lbl-note');
  const said = note && getComputedStyle(note).display !== 'none' ? note.textContent || '' : '';
  return {
    avail, value: shown * max / size + beside,
    full: lbl ? textWidth(lbl, (full || lbl.textContent || '') + said) : 0,
    short: lbl && short ? textWidth(lbl, short) : undefined,
    ...change,
  };
}

const fits = (p: Parts, label: number | undefined) => label !== undefined && p.value + GAP + label <= p.avail;

export function chooseLabels(total: Parts | null, cards: (Parts | null)[], together: Together, cardsInline = false): KpiLabels {
  let t: TotalLabel = 'stack';
  let change: ChangePlace = 'beside';
  if (total) {
    const withChange = total.delta !== undefined;
    if (withChange && (total.least ?? total.value) + GAP + (total.delta ?? 0) > total.avail) change = together === 'row' ? 'short' : 'below';
    // beside the amount the change takes the label's place; under it, the label goes as it would without it
    t = withChange && change !== 'below' ? 'full' : fits(total, total.full) ? 'full' : fits(total, total.short) ? 'short' : 'stack';
  }
  const present = cards.filter((c): c is Parts => !!c);
  if (cardsInline) return { total: t, cards: 'inline', change };
  let c: CardLabel = present.length && present.every((p) => fits(p, p.full)) ? 'inline' : 'stack';
  // (with one class there are no Fiat / Crypto cards: the total card stands alone)
  if (together && present.length && (t === 'stack' || c === 'stack')) { t = 'stack'; c = 'stack'; }
  return { total: t, cards: c, change };
}

/** How the cards stand: in one row (the same top), in one column (the same left and width), or neither. */
export function standTogether(rects: { top: number; left: number; width: number }[]): Together {
  if (rects.length < 2) return null;
  const near = (a: number, b: number) => Math.abs(a - b) < 1;
  const [first, ...rest] = rects;
  if (rest.every((r) => near(r.top, first.top))) return 'row';
  return rest.every((r) => near(r.left, first.left) && near(r.width, first.width)) ? 'column' : null;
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
  // the size of the Fiat / Crypto amounts: the total's isn't to shrink below it beside its change
  const small = cards.map((r) => parseFloat(r.current?.dataset.max || '')).find((n) => n > 0);
  const card = cards.map((r) => r.current).find((e) => !!e);
  const inline = !!card && getComputedStyle(card).getPropertyValue('--kpi-cards').trim() === 'inline';
  return chooseLabels(parts(total.current, small), cards.map((r) => parts(r.current)), together, inline);
}

/** The total's change as text, its sum in full however it is shown (another period's is measured again:
 *  the card keeps its size, so no resize says so); '' without one. */
const changeText = (delta: Element | null | undefined) => (delta
  ? (delta.querySelector<HTMLElement>('b')?.dataset.full ?? '') + (delta.querySelector('span')?.textContent ?? '')
  : '');

/** Labels for the total card and the Fiat / Crypto cards. Measured again when the amounts change (or
 *  what a card has to say after its label), when a card is resized, and once the page's fonts have loaded. */
export function useKpiLabels(total: RefObject<HTMLElement>, cards: RefObject<HTMLElement>[]): KpiLabels {
  const [labels, setLabels] = useState<KpiLabels>({ total: 'full', cards: 'inline', change: 'beside' });
  const update = useRef<() => void>();
  update.current = () => {
    const next = measure(total, cards);
    setLabels((cur) => (cur.total === next.total && cur.cards === next.cards && cur.change === next.change ? cur : next));
  };

  // the amounts (and the total's change, and what a card has to say after its label) as text: a render that
  // changes none of them (a hover over the chart) measures nothing
  // (and again once an amount rolling to its new value has landed: a roll's end re-renders only the amount)
  const seen = useRef<string | null>(null);
  const landed = useRef<ReturnType<typeof setTimeout>>();
  useLayoutEffect(() => {
    const sig = [total, ...cards].map((r) => (r.current?.querySelector('.kpi__val')?.textContent ?? '-')
      + '+' + changeText(r.current?.querySelector('.kpi__delta'))
      + '+' + (r.current?.querySelector('.kpi__lbl-note')?.textContent ?? '')).join('|');
    if (sig === seen.current) return;
    seen.current = sig;
    update.current?.();
    clearTimeout(landed.current);
    landed.current = setTimeout(() => update.current?.(), ROLL_LANDED_MS);
  });
  useLayoutEffect(() => () => clearTimeout(landed.current), []);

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
