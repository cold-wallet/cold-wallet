// components/dashboard/RollingNumber.tsx — a formatted amount whose digits roll like the wheels of an
// old counter when the value changes: down when it grows (the new digit comes in from above), up
// when it shrinks. Each changed digit turns through the digits between its old and new one; a digit
// that stays the same doesn't move.
//
// At rest it's plain text. While it rolls, each changed digit is a column: the final digit, kept in
// place but transparent (so the width, the baseline, copying and screen readers stay as they are),
// with a strip of digits over it that slides into place on the graphics card.
//
// No roll on the first show, on a switch to or from the privacy mask, for "<$0.01", when `subject`
// changes (the donut's centre showing another slice is a different value, not a change), or with
// reduced motion.
import React, { useLayoutEffect, useRef, useState } from 'react';
import { planRoll, type RollPart } from '../../ui/roll';

const DURATION_MS = 800;
/** each digit to the left starts a little later, like a carry running through the wheels */
const STAGGER_MS = 35;
const EASING = 'cubic-bezier(.4, 0, .2, 1)';

const motionOk = () => typeof window !== 'undefined'
  && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

interface Roll { parts: RollPart[]; to: string; n: number }

/** Splits rendered parts at a character index (a rolling digit counts as one character). */
function splitParts(parts: RollPart[], at: number): [RollPart[], RollPart[]] {
  const head: RollPart[] = [];
  const tail: RollPart[] = [];
  let pos = 0;
  for (const p of parts) {
    if (typeof p !== 'string') { (pos < at ? head : tail).push(p); pos++; continue; }
    if (pos + p.length <= at) head.push(p);
    else if (pos >= at) tail.push(p);
    else { head.push(p.slice(0, at - pos)); tail.push(p.slice(at - pos)); }
    pos += p.length;
  }
  return [head, tail];
}

/**
 * `text`: the formatted amount. `subject`: what it's the amount of, where that can change (a new
 * subject shows its amount without a roll). `centsClass`: the cents (from the last ".") go in a
 * span with this class, as the total's muted cents.
 */
export default function RollingNumber({ text, subject, centsClass }: { text: string; subject?: unknown; centsClass?: string }) {
  const [seen, setSeen] = useState({ text, subject });
  const [roll, setRoll] = useState<Roll | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  const count = useRef(0);

  // worked out while rendering, so the new value never shows for a frame before it rolls
  if (seen.text !== text || seen.subject !== subject) {
    const parts = seen.subject === subject && motionOk() ? planRoll(seen.text, text) : null;
    setSeen({ text, subject });
    setRoll(parts ? { parts, to: text, n: ++count.current } : null);
  }
  const active = roll && roll.to === text ? roll : null;

  useLayoutEffect(() => {
    const el = box.current;
    if (!active || !el) return;
    const strips = Array.from(el.querySelectorAll<HTMLElement>('.roll__strip'));
    if (!strips.length || typeof strips[0].animate !== 'function') { setRoll(null); return; }
    const anims = strips.map((s, i) => {
      const last = -(1 - 1 / s.childElementCount) * 100 + '%';
      const fromTop = s.dataset.top === '1';
      return s.animate(
        [{ transform: `translateY(${fromTop ? '0%' : last})` }, { transform: `translateY(${fromTop ? last : '0%'})` }],
        { duration: DURATION_MS, delay: (strips.length - 1 - i) * STAGGER_MS, easing: EASING, fill: 'both' },
      );
    });
    let done = false;
    Promise.all(anims.map((a) => a.finished)).then(() => {
      if (!done) setRoll((r) => (r && r.n === active.n ? null : r));
    }, () => { /* cancelled: a newer value took over */ });
    return () => { done = true; anims.forEach((a) => a.cancel()); };
  }, [active]);

  const at = centsClass && !text.startsWith('<') ? text.lastIndexOf('.') : -1;
  const draw = (parts: RollPart[]) => parts.map((p, i) => typeof p === 'string' ? p : (
    <span key={i} className="roll__col">
      <span className="roll__digit">{p.cells[p.fromTop ? p.cells.length - 1 : 0]}</span>
      <span className="roll__clip" aria-hidden="true">
        <span className="roll__strip" data-top={p.fromTop ? '1' : '0'}>
          {p.cells.map((c, k) => <span key={k}>{c}</span>)}
        </span>
      </span>
    </span>
  ));
  const [head, tail] = active ? splitParts(active.parts, at < 0 ? text.length : at) : [[text.slice(0, at < 0 ? undefined : at)], [at < 0 ? '' : text.slice(at)]];
  const content = <>{draw(head)}{at >= 0 && <span className={centsClass}>{draw(tail)}</span>}</>;
  return active ? <span ref={box} className="roll">{content}</span> : content;
}
