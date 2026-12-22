// ui/format.ts — lightweight USD formatter for chart/labels.
import { numericFormatter } from 'react-number-format';
import noExponents from '../utils/noExponents';

export function fmtUSD(v: number, opts: { cents?: boolean } = {}): string {
  const n = isFinite(v) ? v : 0;
  const digits = opts.cents === false ? 0 : 2;
  const text = (x: number) => x.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  const rounded = Math.round(Math.abs(n) * Math.pow(10, digits));
  // Something that rounds to nothing at these decimals isn't "$0.00" / "$0", which reads as nothing
  // at all: the smallest step shown, with "<" ("<$0.01"; "<$1" in whole dollars), as in any other
  // currency (see ui/money). A debt that rounds to nothing is "$0", not "-$0".
  if (n > 0 && rounded === 0) return '<' + text(Math.pow(10, -digits));
  return text(rounded === 0 ? 0 : n);
}

/** Fixed mask shown in place of any amount/USD value when the privacy toggle is on.
 *  Representation only — never persisted, never fed back into data or calculations. */
export const AMOUNT_MASK = '*****';

/** USD value, or the fixed mask when hidden. Use at render sites only. */
export function maskUSD(v: number, hidden: boolean, opts: { cents?: boolean } = {}): string {
  return hidden ? AMOUNT_MASK : fmtUSD(v, opts);
}

export interface AmountParts { value: string; decimalScale: number; floor?: boolean; }

// The smallest 2-decimal amount step we'd ever render, weighed against the sub-cent USD floor.
const AMOUNT_STEP = 0.01;
const SUBCENT_USD = 0.01;

/** Native-amount display value + decimals to feed NumericFormat.
 *  Normally the amount rounds (half-up) to `scale` decimals. An amount smaller than one step at
 *  `scale` would round to zero or up to that step (0.6 of a coin shown in whole units would read
 *  "1"), so it is dust (e.g. 0.0011 USDC at 2 decimals):
 *   - if the coin is so cheap that 0.01 of it is worth < 1¢ (`unitUsd` known and < $1), the exact
 *     digits carry no value and only widen the row — collapse to the "<0.01" floor (mirrors the
 *     "<$0.01" USD floor; `floor:true` tells the caller to render the literal, not via NumericFormat);
 *   - otherwise fall back to ONE significant figure, TRUNCATED, never rounded up:
 *     0.0011212 -> 0.001, 0.0000453 -> 0.00004, 0.000479 -> 0.0004.
 *  Pricier coins never collapse: 0.01 ETH is real money, so its dust keeps real digits. */
export function amountDisplay(rawAmount: string, scale: number, unitUsd?: number): AmountParts {
  const value = String(noExponents(rawAmount));
  const n = Number(value);
  if (!isFinite(n) || n === 0 || Math.abs(n) >= 10 ** -scale) {
    return { value, decimalScale: scale };
  }
  // smaller than one step at `scale` → this is dust. Cheap-coin dust collapses to the "<0.01" floor.
  if (unitUsd !== undefined && isFinite(unitUsd) && unitUsd > 0
      && AMOUNT_STEP * unitUsd < SUBCENT_USD && Math.abs(n) < AMOUNT_STEP) {
    return { value: '<0.01', decimalScale: 0, floor: true };
  }
  // otherwise show the first significant figure, truncated
  const neg = value.trim().startsWith('-');
  const s = neg ? value.trim().slice(1) : value.trim();
  const frac = s.includes('.') ? s.slice(s.indexOf('.') + 1) : '';
  let i = 0;
  while (i < frac.length && frac[i] === '0') i++;
  if (i >= frac.length) return { value, decimalScale: scale };
  const decimals = i + 1;
  return { value: (neg ? '-' : '') + '0.' + frac.slice(0, decimals), decimalScale: decimals };
}

/** A share as a whole percent; a sliver that would round to 0 shows as "<1%". */
export function shareText(share: number): string {
  return share > 0 && share < 1 ? '<1%' : Math.round(share) + '%';
}

/** Integer parts longer than this (meme / spam tokens) are shown in scientific notation. */
export const MAX_PLAIN_INTEGER_DIGITS = 15;
/** Integer parts this long or longer are shortened to millions, billions or trillions ("123.45M")
 *  where room is short (a phone, a chart's label): written out there, they'd be cut and read as a
 *  smaller amount. A wide screen's list writes them out. */
export const COMPACT_INTEGER_DIGITS = 9;

const integerDigits = (value: string) => value.trim().replace(/^-/, '').split('.')[0].length;

/** An amount too long to read written out, in scientific notation ("1.23e24"); null otherwise. */
export function sciAmountText(value: string): string | null {
  return integerDigits(value) > MAX_PLAIN_INTEGER_DIGITS ? Number(value).toExponential(2).replace('e+', 'e') : null;
}

/** A huge amount shortened: "123.45M", "1.23B", "4.5T" (cut, never rounded up); null for one of
 *  fewer than COMPACT_INTEGER_DIGITS integer digits or one for scientific notation. */
export function shortAmountText(value: string): string | null {
  const neg = value.trim().startsWith('-');
  const int = value.trim().replace(/^-/, '').split('.')[0];
  if (int.length > MAX_PLAIN_INTEGER_DIGITS || int.length < COMPACT_INTEGER_DIGITS) return null;
  const [k, unit] = int.length > 12 ? [12, 'T'] : int.length > 9 ? [9, 'B'] : [6, 'M'];
  const whole = int.slice(0, int.length - k);
  const part = int.slice(int.length - k, int.length - k + 2).replace(/0+$/, '');
  return (neg ? '-' : '') + whole + (part ? '.' + part : '') + unit;
}

/** Where room is short: scientific notation past trillions, else shortened from millions, else null. */
export function bigAmountText(value: string): string | null {
  return sciAmountText(value) ?? shortAmountText(value);
}

/** `value` rounded to `scale` decimals the way NumericFormat rounds a value it is given, so plain
 *  text matches what AmountText draws. */
function roundLikeNumericFormat(value: string, scale: number): string {
  const neg = value.startsWith('-');
  const [int, frac = ''] = (neg ? value.slice(1) : value).split('.');
  if (frac.length <= scale) return value;
  const [carry, decimals] = parseFloat('0.' + frac).toFixed(scale).split('.');
  const whole = carry !== '0' && int ? (BigInt(int) + BigInt(carry)).toString() : int;
  return (neg ? '-' : '') + whole + (decimals ? '.' + decimals : '');
}

/** A native amount as AmountText shows it where room is short (a phone; the charts use this), as
 *  plain text and without the ticker: thousands separated and rounded to its decimals, the "<0.01"
 *  floor as it is, a huge one shortened ("123.45M"), one too long to read in scientific notation. */
export function amountString(amt: AmountParts): string {
  if (amt.floor) return amt.value;
  const big = bigAmountText(amt.value);
  if (big) return big;
  return numericFormatter(roundLikeNumericFormat(amt.value, amt.decimalScale),
    { thousandSeparator: true, decimalScale: amt.decimalScale });
}

/** "1 holding", "3 holdings" */
export const holdings = (n: number) => `${n} holding${n === 1 ? '' : 's'}`;
