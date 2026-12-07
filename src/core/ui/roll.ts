// ui/roll.ts — how a formatted amount rolls into a new one, digit by digit (see RollingNumber).

/** The number a formatted amount stands for, or null where it isn't one (a mask, "<$0.01", "1.2e24"):
 *  one number, with a currency's sign or code around it ("-€5.00", "zł 12", "CHF 3.10", "₿0.25"). */
export function rollValue(text: string): number | null {
  const m = /^([^\d<]*?)([\d,]*\.?\d+)([^\d]*)$/.exec(text);
  if (!m || !/^\d/.test(m[2]) || /\d/.test(m[1] + m[3])) return null;
  const n = Number(m[2].replace(/,/g, ''));
  if (!isFinite(n)) return null;
  return /[-\u2212]/.test(m[1]) ? -n : n;
}

/** What an amount is counted in: its text without the number and its sign ("€", "CHF") */
const unitOf = (text: string) => text.replace(/[\d.,\s\u00A0+\-\u2212]/g, '');

/** A digit's place: 0 = units, 1 = tens…, -1 = the first decimal… */
function places(text: string): (number | null)[] {
  const dot = text.indexOf('.');
  const intEnd = dot < 0 ? text.length : dot;
  const out: (number | null)[] = [];
  let intDigits = 0;
  for (let i = 0; i < intEnd; i++) if (/\d/.test(text[i])) intDigits++;
  let seenInt = 0;
  let seenFrac = 0;
  for (let i = 0; i < text.length; i++) {
    if (!/\d/.test(text[i])) { out.push(null); continue; }
    if (i < intEnd) out.push(intDigits - 1 - seenInt++);
    else out.push(-1 - seenFrac++);
  }
  return out;
}

/** One column of a roll: the cells from top to bottom, and which end shows first. `out`: a leading
 *  digit or separator the new value no longer has, rolling away to blank (its width then closes). */
export interface RollColumn { cells: string[]; fromTop: boolean; out?: boolean }
export type RollPart = string | RollColumn;

const BLANK = ' ';

/**
 * How `from` rolls into `to`: the new text split into unchanged runs and rolling digits, lined up
 * by place (units under units, first decimal under first decimal), so "$9.99" → "$10.01" rolls the
 * units, both decimals and brings the tens in from blank, and "$1,000" → "$999" rolls the "1," away.
 * Null when there's nothing to roll.
 *
 * The strip moves down when the value grows and up when it shrinks. The digits count the way the
 * magnitude goes: a debt growing from -5,000 to -5,200 counts 0 → 2 (two steps), not round the dial.
 */
export function planRoll(from: string, to: string): RollPart[] | null {
  const a = rollValue(from);
  const b = rollValue(to);
  // (the same sum in another currency is another value, not a change of it)
  if (a === null || b === null || a === b || unitOf(from) !== unitOf(to)) return null;
  const down = b > a; // the value grows: the strip moves down, the new digit comes from above
  const countUp = Math.abs(b) > Math.abs(a);
  // cells top to bottom: moving down, the new digit is on top; moving up, the old one is
  const column = (seq: string[], out = false): RollColumn => ({ cells: down ? seq : seq.reverse(), fromTop: !down, ...(out ? { out } : {}) });

  const fromPlaces = places(from);
  const toPlaces = places(to);
  const old = new Map<number, number>();
  fromPlaces.forEach((p, i) => { if (p !== null) old.set(p, +from[i]); });

  // the old value's leading digits (and their separators) above the new value's highest place
  const top = Math.max(-1, ...toPlaces.filter((p): p is number => p !== null && p >= 0));
  const firstOld = fromPlaces.findIndex((p) => p !== null);
  const keepOld = fromPlaces.findIndex((p) => p !== null && p <= top);
  const gone = firstOld >= 0 && keepOld > firstOld ? from.slice(firstOld, keepOld) : '';

  const parts: RollPart[] = [];
  let run = '';
  let rolled = false;
  const flush = () => { if (run) { parts.push(run); run = ''; } };
  const firstNew = toPlaces.findIndex((p) => p !== null);
  toPlaces.forEach((p, i) => {
    const ch = to[i];
    if (i === firstNew && gone) {
      flush();
      for (const g of gone) parts.push(column([BLANK, g], true));
      rolled = true;
    }
    if (p === null) { run += ch; return; }
    const d = +ch;
    // a new leading digit comes in from blank; a decimal that wasn't there was a 0
    const o = old.has(p) ? old.get(p)! : p < 0 ? 0 : null;
    if (o === d) { run += ch; return; }
    flush();
    // the digits from the new one back to the old one, the way the magnitude went
    const steps = o === null ? 1 : countUp ? (d - o + 10) % 10 : (o - d + 10) % 10;
    const seq: string[] = [];
    for (let k = 0; k <= steps; k++) seq.push(String((d + (countUp ? -k : k) + 100) % 10));
    if (o === null) seq[seq.length - 1] = BLANK;
    parts.push(column(seq));
    rolled = true;
  });
  flush();
  return rolled ? parts : null;
}
