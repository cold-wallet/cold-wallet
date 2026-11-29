// ui/roll.ts — how a formatted amount rolls into a new one, digit by digit (see RollingNumber).

/** The number a formatted amount stands for, or null where it isn't one (a mask, "<$0.01", "1.2e24"). */
export function rollValue(text: string): number | null {
  if (!/\d/.test(text) || /[^\d\s$€£¥₴.,+\-\u00A0\u2212]/.test(text)) return null;
  const n = Number(text.replace(/[^\d.\-\u2212]/g, '').replace('\u2212', '-'));
  return isFinite(n) ? n : null;
}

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

/** One column of a roll: the cells from top to bottom, and which end shows first. */
export interface RollColumn { cells: string[]; fromTop: boolean }
export type RollPart = string | RollColumn;

/**
 * How `from` rolls into `to`: the new text split into unchanged runs and rolling digits, lined up
 * by place (units under units, first decimal under first decimal), so "$9.99" → "$10.01" rolls the
 * units, both decimals and brings the tens in from blank. Null when there's nothing to roll.
 */
export function planRoll(from: string, to: string): RollPart[] | null {
  const a = rollValue(from);
  const b = rollValue(to);
  if (a === null || b === null || a === b) return null;
  const up = b > a; // the value grows: the strip moves down
  const old = new Map<number, number>();
  places(from).forEach((p, i) => { if (p !== null) old.set(p, +from[i]); });
  const parts: RollPart[] = [];
  let run = '';
  let rolled = false;
  places(to).forEach((p, i) => {
    const ch = to[i];
    if (p === null) { run += ch; return; }
    const d = +ch;
    // a new leading digit comes in from blank; a decimal that wasn't there was a 0
    const o = old.has(p) ? old.get(p)! : p < 0 ? 0 : null;
    if (o === d) { run += ch; return; }
    if (run) { parts.push(run); run = ''; }
    // growing: from the old digit counting up to the new one, laid out with the new one on top;
    // shrinking: counting down, the old one on top
    const steps = o === null ? 1 : up ? (d - o + 10) % 10 : (o - d + 10) % 10;
    const seq: string[] = [];
    for (let k = 0; k <= steps; k++) seq.push(String((d + (up ? -k : k) + 100) % 10));
    if (o === null) seq[seq.length - 1] = '\u00A0';
    parts.push({ cells: up ? seq : seq.reverse(), fromTop: !up });
    rolled = true;
  });
  if (run) parts.push(run);
  return rolled ? parts : null;
}
