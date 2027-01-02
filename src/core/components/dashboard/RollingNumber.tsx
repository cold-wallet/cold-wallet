// components/dashboard/RollingNumber.tsx — a formatted amount whose digits roll like the wheels of an
// old counter when the value changes: down when it grows (the new digit comes in from above), up
// when it shrinks. Each changed digit turns through the digits between its old and new one; a digit
// that stays the same doesn't move.
//
// At rest it's plain text. While it rolls, each changed digit is a column: the final digit, kept in
// place but transparent (so the width, the baseline, copying and screen readers stay as they are),
// with a strip of digits over it that slides into place on the graphics card. A leading digit the
// new value no longer has rolls away to blank, and its place then closes.
//
// A change that comes while a roll is running doesn't cut it short: the roll lands, then rolls on
// to the newest value. One it can't roll on to (the sum in another currency, the privacy mask) is
// shown at once. No roll on the first show, on a switch to or from the privacy mask, for
// "<$0.01", when `subject` changes (the donut's centre showing another slice is a different value,
// not a change), with reduced motion, off screen, in an amount cut short by "…", past a budget of
// strips rolling at once, or from a value nobody saw (see RollsSeen).
import React, { useContext, useLayoutEffect, useRef, useState } from 'react';
import { planRoll, type RollPart } from '../../ui/roll';
import RollsSeen from './RollsSeen';
import { cssRect, viewHeight, viewWidth } from '../../utils/cssPixels';

const DURATION_MS = 800;
/** each digit to the left starts a little later, like a carry running through the wheels */
const STAGGER_MS = 35;
const EASING = 'cubic-bezier(.4, 0, .2, 1)';
/** by then a roll of any amount on screen (up to 20 digits) has landed: what measures it can again */
export const ROLL_LANDED_MS = DURATION_MS + 20 * STAGGER_MS;
/** at most this many digit strips roll at once on the page (a refresh can change every amount) */
const MAX_STRIPS = 120;

let rollingStrips = 0;

const motionOk = () => typeof window !== 'undefined'
  && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

interface Roll { parts: RollPart[]; to: string; subject: unknown }

/** Splits rendered parts at a character index of the new text (a rolling digit counts as one
 *  character, one rolling away as none: it sits before the first digit). */
function splitParts(parts: RollPart[], at: number): [RollPart[], RollPart[]] {
  const head: RollPart[] = [];
  const tail: RollPart[] = [];
  let pos = 0;
  for (const p of parts) {
    if (typeof p !== 'string') {
      if (p.out) { head.push(p); continue; }
      (pos < at ? head : tail).push(p);
      pos++;
      continue;
    }
    if (pos + p.length <= at) head.push(p);
    else if (pos >= at) tail.push(p);
    else { head.push(p.slice(0, at - pos)); tail.push(p.slice(at - pos)); }
    pos += p.length;
  }
  return [head, tail];
}

/** The box an amount is cut short in: the nearest one around it that isn't a bit of inline text (an
 *  inline span doesn't cut anything; AmountText wraps the number in one, inside the line's box). */
function clippingBox(el: HTMLElement): HTMLElement | null {
  let box = el.parentElement;
  for (let i = 0; box && i < 4 && getComputedStyle(box).display === 'inline'; i++) box = box.parentElement;
  return box;
}

/** Rolling here would show nothing or be cut: hidden (a huge amount's written-out form on a phone,
 *  which shows the short one), off screen, or in an amount cut short by "…". */
function notWorthRolling(el: HTMLElement): boolean {
  if (typeof el.checkVisibility === 'function' && !el.checkVisibility()) return true;
  const host = clippingBox(el);
  if (host && host.scrollWidth > host.clientWidth + 1 && getComputedStyle(host).textOverflow === 'ellipsis') return true;
  const r = cssRect(el);
  return r.bottom < 0 || r.top > viewHeight() || r.right < 0 || r.left > viewWidth();
}

/**
 * `text`: the formatted amount. `subject`: what it's the amount of, where that can change (a new
 * subject shows its amount without a roll). `centsClass`: the cents (from the last ".") go in a
 * span with this class, as the total's muted cents.
 */
export default function RollingNumber({ text, subject, centsClass }: { text: string; subject?: unknown; centsClass?: string }) {
  const inView = useContext(RollsSeen);
  const [seen, setSeen] = useState({ text, subject, inView });
  const [roll, setRoll] = useState<Roll | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  // the newest props, for a roll that lands and goes on to them
  const latest = useRef({ text, subject });
  latest.current = { text, subject };

  // worked out while rendering, so the new value never shows for a frame before it rolls
  if (seen.text !== text || seen.subject !== subject || seen.inView !== inView) {
    setSeen({ text, subject, inView });
    const same = seen.subject === subject && seen.inView && motionOk();
    if (roll && same && (text === roll.to || planRoll(roll.to, text) !== null)) {
      // a roll is running: it lands first, then rolls on to this value (see the effect)
    } else {
      // (one it can't roll on to, as the sum in another currency, is shown at once, the roll dropped)
      const parts = same && !roll ? planRoll(seen.text, text) : null;
      setRoll(parts ? { parts, to: text, subject } : null);
    }
  }

  useLayoutEffect(() => {
    const el = box.current;
    if (!roll || !el) return;
    const strips = Array.from(el.querySelectorAll<HTMLElement>('.roll__strip'));
    if (!strips.length || typeof strips[0].animate !== 'function'
        || rollingStrips + strips.length > MAX_STRIPS || notWorthRolling(el)) {
      setRoll(null);
      return;
    }
    rollingStrips += strips.length;
    const anims: Animation[] = strips.map((s, i) => {
      const last = -(1 - 1 / s.childElementCount) * 100 + '%';
      const fromTop = s.dataset.top === '1';
      return s.animate(
        [{ transform: `translateY(${fromTop ? '0%' : last})` }, { transform: `translateY(${fromTop ? last : '0%'})` }],
        { duration: DURATION_MS, delay: (strips.length - 1 - i) * STAGGER_MS, easing: EASING, fill: 'both' },
      );
    });
    // a digit rolling away gives its place back once it's mostly gone
    el.querySelectorAll<HTMLElement>('.roll__col--out').forEach((c) => {
      anims.push(c.animate([{ width: c.offsetWidth + 'px' }, { width: '0px' }],
        { duration: DURATION_MS * 0.45, delay: DURATION_MS * 0.55, easing: EASING, fill: 'both' }));
    });
    let done = false;
    const release = () => { if (!done) { done = true; rollingStrips -= strips.length; } };
    Promise.all(anims.map((a) => a.finished)).then(() => {
      if (done) return;
      release();
      // land, or roll on to a value that came meanwhile
      const want = latest.current;
      const parts = want.text !== roll.to && want.subject === roll.subject && motionOk() ? planRoll(roll.to, want.text) : null;
      setRoll((r) => (r === roll ? (parts ? { parts, to: want.text, subject: want.subject } : null) : r));
    }, () => { /* cancelled: a newer value took over */ });
    return () => { release(); anims.forEach((a) => a.cancel()); };
  }, [roll]);

  const shown = roll ? roll.to : text;
  const at = centsClass && !shown.startsWith('<') ? shown.lastIndexOf('.') : -1;
  const draw = (parts: RollPart[]) => parts.map((p, i) => typeof p === 'string' ? p : (
    <span key={i} className={'roll__col' + (p.out ? ' roll__col--out' : '')}>
      {/* holds the place: the landing digit, or the one rolling away (hidden from screen readers) */}
      <span className="roll__digit" aria-hidden={p.out || undefined}>{p.cells[p.fromTop === !p.out ? p.cells.length - 1 : 0]}</span>
      <span className="roll__clip" aria-hidden="true">
        <span className="roll__strip" data-top={p.fromTop ? '1' : '0'}>
          {p.cells.map((c, k) => <span key={k}>{c}</span>)}
        </span>
      </span>
    </span>
  ));
  const [head, tail] = roll
    ? splitParts(roll.parts, at < 0 ? shown.length : at)
    : [[shown.slice(0, at < 0 ? undefined : at)], [at < 0 ? '' : shown.slice(at)]];
  const content = <>{draw(head)}{at >= 0 && <span className={centsClass}>{draw(tail)}</span>}</>;
  return roll ? <span ref={box} className="roll">{content}</span> : content;
}
