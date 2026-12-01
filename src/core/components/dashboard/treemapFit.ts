// dashboard/treemapFit.ts — what a treemap tile has room to say.

/** Sizes read from the page (a hidden tile), so the fit follows the CSS. */
export interface TileMetrics {
  /** the tile's border, and the padding of the text inside it, on each side */
  border: number;
  pad: number;
  /** the space between two lines */
  gap: number;
  /** the height of the ticker's line and of a number's line (share, amount) */
  labelH: number;
  numH: number;
}

export interface TileTexts { label: string; share: string; amount?: string }

/** none: too small to say anything; label: the ticker and share; amount: the amount as well. */
export type TileText = 'none' | 'label' | 'amount';

/** A tile `w`×`h` px says its ticker and share when both fit inside it, and its amount as well when
 *  that fits too, whole: nothing is cut short. `width` measures a text in the ticker's font
 *  ('label') or the numbers' font ('num'). */
export function tileText(w: number, h: number, texts: TileTexts, m: TileMetrics,
                         width: (text: string, font: 'label' | 'num') => number): TileText {
  const inset = 2 * (m.border + m.pad);
  // half a pixel for rounding: a text measured as wide as the room fits
  const roomW = w - inset + 0.5;
  const roomH = h - inset + 0.5;
  const two = m.labelH + m.gap + m.numH;
  if (two > roomH || width(texts.label, 'label') > roomW || width(texts.share, 'num') > roomW) return 'none';
  if (texts.amount && two + m.gap + m.numH <= roomH && width(texts.amount, 'num') <= roomW) return 'amount';
  return 'label';
}
