// dashboard/treemapFit.ts — what a treemap tile has room to say.
import { wordIndexOf } from '../../ui/visual';
import type { CSSProperties } from 'react';

/** Sizes read from the page (a hidden tile), so the fit follows the CSS. */
export interface TileMetrics {
  /** the tile's border, and the padding of the text inside it, on each side */
  border: number;
  pad: number;
  /** the space between two lines */
  gap: number;
  /** the height of the name's line and of a number's line (share, amount) */
  labelH: number;
  numH: number;
}

export interface TileTexts {
  /** the holding's name, its currency in it (holdingName) */
  name: string;
  code: string;
  share: string;
  amount?: string;
  /** the holding's worth, said before the share where it fits (the expanded treemap) */
  usd?: string;
}

/** What a tile says: its first line (the name, maybe cut short, or else the ticker), whether the
 *  amount fits under it, and whether the worth fits before the share. */
export interface TileFit { label: string; amount: boolean; usd?: boolean }

/** A name cut short keeps at least this many characters, and always its whole currency. */
export const MIN_NAME_CHARS = 8;

const ELLIPSIS = '…';

/** `text` whole when it fits `room`, otherwise its longest start that fits with "…" after it, if that
 *  keeps at least `min` characters; null when even that doesn't fit. */
export function clip(text: string, min: number, room: number, width: (text: string) => number): string | null {
  if (width(text) <= room) return text;
  const chars = Array.from(text);
  // (not right after a separator: "ETH Spot…", not "ETH Spot ·…")
  const cut = (n: number) => chars.slice(0, n).join('').replace(/(?:\s*[·|/,:–—-])*\s*$/u, '') + ELLIPSIS;
  if (min >= chars.length || width(cut(min)) > room) return null;
  // the widths grow with the length: the longest start that fits
  let lo = min, hi = chars.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (width(cut(mid)) <= room) lo = mid; else hi = mid - 1;
  }
  return cut(lo);
}

/** A tile `w`×`h` px says its name and share when they fit inside it, and its amount as well when
 *  that fits too, whole: an amount is never cut short. The name may be cut short, to no fewer than
 *  MIN_NAME_CHARS characters and never before the end of its currency; failing that the tile says its
 *  ticker (a long one cut the same way). Null: too small to say anything. `width` measures a text in
 *  the name's font ('label') or the numbers' font ('num'). */
export function tileText(w: number, h: number, texts: TileTexts, m: TileMetrics,
                         width: (text: string, font: 'label' | 'num') => number): TileFit | null {
  const inset = 2 * (m.border + m.pad);
  // no tolerance: the browser cuts a text that is any wider short
  const roomW = w - inset;
  // half a pixel for rounding: nothing is cut in height
  const roomH = h - inset + 0.5;
  const two = m.labelH + m.gap + m.numH;
  if (two > roomH || width(texts.share, 'num') > roomW) return null;
  const labelWidth = (t: string) => width(t, 'label');
  const at = wordIndexOf(texts.name, texts.code);
  // characters up to the end of the currency, counted as clip counts them
  const codeEnd = at >= 0 ? Array.from(texts.name.slice(0, at + texts.code.length)).length : -1;
  const label = (codeEnd >= 0 ? clip(texts.name, Math.max(MIN_NAME_CHARS, codeEnd), roomW, labelWidth) : null)
    ?? clip(texts.code, Math.min(MIN_NAME_CHARS, Array.from(texts.code).length), roomW, labelWidth);
  if (!label) return null;
  const amount = !!texts.amount && two + m.gap + m.numH <= roomH && width(texts.amount, 'num') <= roomW;
  if (!texts.usd) return { label, amount };
  return { label, amount, usd: width(withUsd(texts), 'num') <= roomW };
}

/** The last line of a tile whose worth fits. */
export const withUsd = (t: TileTexts) => t.usd + ' · ' + t.share;

/** A tile too low for two lines (or too narrow for its share) says what fits whole on one, in the name's
 *  font: all of it, down to the ticker alone. Null: not even that. */
export function tileLine(w: number, h: number, t: TileTexts, m: TileMetrics, width: (text: string, font: 'label' | 'num') => number): string | null {
  if (m.labelH > h - 2 * m.border + 0.5) return null;
  const roomW = w - 2 * (m.border + m.pad);
  return [[t.name, t.amount, t.usd, t.share], [t.name, t.usd, t.share], [t.name, t.share], [t.code, t.usd, t.share], [t.code, t.share], [t.code]]
    .map((parts) => parts.filter(Boolean).join(' · '))
    .find((line) => width(line, 'label') <= roomW) ?? null;
}

/** The round corners of a tile (or a group) at the chart's own corners, as round as the chart's (--tm-r):
 *  its line follows the chart's edge there rather than being cut by it. The tiles inside stay square. */
export function outerCorners(c: { x: number; y: number; w: number; h: number }, W: number, H: number): CSSProperties {
  const left = c.x < 0.5, top = c.y < 0.5, right = c.x + c.w > W - 0.5, bottom = c.y + c.h > H - 0.5;
  const r = 'var(--tm-r)';
  return {
    ...(top && left ? { borderTopLeftRadius: r } : {}),
    ...(top && right ? { borderTopRightRadius: r } : {}),
    ...(bottom && left ? { borderBottomLeftRadius: r } : {}),
    ...(bottom && right ? { borderBottomRightRadius: r } : {}),
  };
}
