// components/dashboard/changeText.ts — how a change is written: the change of the total (TotalChange) and
// each holding's in the change view (TreemapChart, the legend beside it).
import { type HoldingChange, pctText } from '../../history/totalChange';

const SIGN = { up: '+', down: '−', flat: '' };

/** A change as shown: up, down, or none at all, its sum with its sign, and its %. One whose sum and % both
 *  round to nothing ("$0.00" or "<$0.01", and "0.0%") is none: grey, "$0.00" and "0.0%", no arrow. One
 *  too little for the sum but not for the % (a total of cents) keeps them: "<$0.01", "▲ 6.1%". */
export function shownAs(c: { change: number; pct: number | null }, fmt: (change: number) => string) {
  const sum = fmt(Math.abs(c.change));
  const none = (sum.startsWith('<') || !/[1-9]/.test(sum)) && (c.pct === null || Math.abs(c.pct) < 0.05);
  const dir = none ? 'flat' as const : c.change > 0 ? 'up' as const : 'down' as const;
  return {
    dir,
    // ("<$0.01" has no sign: the arrow says which way)
    sum: none ? fmt(0) : (sum.startsWith('<') ? '' : SIGN[dir]) + sum,
    pct: c.pct === null ? null : none ? pctText(0) : pctText(c.pct),
  };
}

/** The change view: how a change is written, and what it is over ("24 hours"). */
export interface TreemapChange {
  /** a sum of a change, without its sign, in the currency the sums are shown in */
  fmt: (change: number) => string;
  over: string;
}

/** Why a tile's change isn't known: its source hadn't loaded when the point was taken (true), or it had no
 *  price then (false); 'some': the small holdings' tile, some of them for each reason. */
export type NotLoaded = boolean | 'some';
const UNKNOWN = {
  true: 'change not known (not loaded then)',
  false: 'change not known (no price then)',
  some: 'change not known',
};

/** What a tile of the change view says in place of its amount and its share: the change's sum, and its %
 *  ("new" for a holding that wasn't there then; the sum alone where there is no %). One whose change isn't
 *  known says why: its source hadn't loaded when the point was taken (`notLoaded`), or it had no price then;
 *  the small holdings' tile, where some are of each, neither. */
export function changeTexts(delta: HoldingChange | undefined, change: TreemapChange, hidden: boolean,
                            notLoaded: NotLoaded = false): { sum: string; share: string; about: string } {
  if (!delta) return { sum: '', share: '—', about: UNKNOWN[String(notLoaded) as keyof typeof UNKNOWN] };
  const { dir, sum, pct } = shownAs(delta, change.fmt);
  // ("<0.1%" as it is: "+<0.1%" reads oddly, and the tile's color says which way)
  const signed = pct === null ? '' : pct.startsWith('<') ? pct : SIGN[dir] + pct;
  if (delta.isNew) return { sum: hidden ? '' : sum, share: 'new', about: 'new' + (hidden ? '' : ' · ' + sum) + ' over ' + change.over };
  if (hidden) return { sum: '', share: signed || '—', about: (signed || 'change') + ' over ' + change.over };
  return { sum: signed ? sum : '', share: signed || sum, about: sum + (signed ? ' · ' + signed : '') + ' over ' + change.over };
}
