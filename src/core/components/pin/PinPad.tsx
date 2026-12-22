// components/pin/PinPad.tsx — reusable PIN keypad (new look) wired to the same
// pinCode / setPinCode / acceptPinCode interface the legacy PinCode used.
// Works from the keyboard too: digits (top row or numpad), Backspace / Delete, Enter.
import React, { useEffect, useRef, useState } from 'react';

export const PIN_MIN = 4;
export const PIN_MAX = 8;

interface PinPadProps {
  pinCode: string | null;
  setPinCode: (v: string | null) => void;
  acceptPinCode: () => void;
  /** ignore input (e.g. while the PIN is being checked) */
  disabled?: boolean;
}

const BACK = 'back';
const OK = 'ok';
/** a finger that moves further than this between touching and lifting was scrolling, not tapping */
const TAP_SLOP_PX = 10;
/** a click this soon after a touch on the same key is that touch's own click */
const CLICK_AFTER_TOUCH_MS = 1_000;

/** Something around `el` can scroll right now, so a swipe that starts on a key may be a scroll. */
function canScrollAround(el: Element): boolean {
  for (let n = el.parentElement; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight + 1) return true;
  }
  const page = document.scrollingElement;
  const frozen = [document.body, document.documentElement].some((n) => getComputedStyle(n).overflowY === 'hidden');
  return !!page && !frozen && page.scrollHeight > page.clientHeight + 1;
}

export default function PinPad({ pinCode, setPinCode, acceptPinCode, disabled = false }: PinPadProps) {
  const len = pinCode?.length || 0;
  const press = (d: string) => { if (!disabled && len < PIN_MAX) setPinCode((pinCode || '') + d); };
  const back = () => { if (!disabled && pinCode) setPinCode(pinCode.slice(0, -1) || null); };
  const accept = () => { if (!disabled && len >= PIN_MIN) acceptPinCode(); };

  // The key last tapped or clicked, lit up briefly. A digit typed on the keyboard lights nothing:
  // the lit key would show anyone looking at the screen which digit it was (Delete and Enter, which
  // give nothing away, still light up).
  const [lit, setLit] = useState<string | null>(null);
  const litTimer = useRef<number | undefined>(undefined);

  // The listener is registered once; it reads the current handlers through a ref.
  const latest = useRef({ press, back, accept });
  latest.current = { press, back, accept };

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      let key: string | null = null;
      if (/^[0-9]$/.test(e.key)) { key = e.key; latest.current.press(e.key); }
      else if (e.key === 'Backspace' || e.key === 'Delete') { key = BACK; latest.current.back(); }
      else if (e.key === 'Enter') { key = OK; latest.current.accept(); }
      if (key === null) return;
      // Stop Enter from also "clicking" a keypad button that has focus after a mouse tap.
      e.preventDefault();
      if (key !== BACK && key !== OK) return;
      setLit(key);
      window.clearTimeout(litTimer.current);
      litTimer.current = window.setTimeout(() => setLit(null), 140);
    }
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.clearTimeout(litTimer.current);
    };
  }, []);

  const cls = (base: string, id: string) => base + (lit === id ? ' is-pressed' : '');

  const run = (id: string) => {
    const now = latest.current;
    if (id === BACK) now.back(); else if (id === OK) now.accept(); else now.press(id);
  };
  const light = (id: string | null, ms = 140) => {
    setLit(id);
    window.clearTimeout(litTimer.current);
    if (id) litTimer.current = window.setTimeout(() => setLit(null), ms);
  };

  // A key lights up the moment a finger touches it. A digit or Delete counts right then too, like
  // the keypad of a phone's own lock screen: the PIN card fits the screen (see the CSS), so a swipe
  // starting on a key has nothing to scroll. Where something can scroll after all (a very short
  // screen, a large system font), and always for ✓ (a sent PIN can't be taken back), the key counts
  // when the finger lifts, unless it moved or the browser took the touch for a scroll.
  // The click that follows a handled touch is skipped; a click with no touch before it (Enter or
  // Space on a focused key, a screen reader's or switch control's click) counts.
  // Every finger on the keypad has its own record (two thumbs often overlap: the last digit is still
  // held while ✓ goes down), and every touch a click is still expected for has its own entry on its
  // key, oldest first: the click a browser sends after a touch (on a phone often as a separate
  // event, later, even after the next touch on the same key) takes the oldest one and is skipped.
  type Pending = { at: number };
  const touches = useRef(new Map<number, { id: string; x: number; y: number; deferred: boolean; moved: boolean; pending: Pending }>());
  const pending = useRef(new Map<string, Pending[]>());
  const forget = (id: string, entry: Pending) => {
    const list = (pending.current.get(id) || []).filter((p) => p !== entry);
    if (list.length) pending.current.set(id, list); else pending.current.delete(id);
  };
  const keyProps = (id: string) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0 || e.currentTarget.disabled) return;
      const entry = { at: performance.now() };
      pending.current.set(id, [...(pending.current.get(id) || []), entry]);
      const deferred = id === OK || canScrollAround(e.currentTarget);
      touches.current.set(e.pointerId, { id, x: e.clientX, y: e.clientY, deferred, moved: false, pending: entry });
      if (deferred) light(id, 600); else { run(id); light(id); }
    },
    onPointerMove: (e: React.PointerEvent) => {
      const t = touches.current.get(e.pointerId);
      if (!t || t.moved) return;
      if (Math.hypot(e.clientX - t.x, e.clientY - t.y) > TAP_SLOP_PX) { t.moved = true; if (t.deferred) light(null); }
    },
    onPointerUp: (e: React.PointerEvent) => {
      const t = touches.current.get(e.pointerId);
      if (!t) return;
      touches.current.delete(e.pointerId);
      t.pending.at = performance.now(); // its click comes after the lift
      if (!t.deferred) return;
      if (!t.moved) { run(t.id); light(t.id); } else light(null);
    },
    onPointerCancel: (e: React.PointerEvent) => {
      // the browser took the touch for a scroll: a key waiting for the finger to lift doesn't count,
      // and no click follows
      const t = touches.current.get(e.pointerId);
      touches.current.delete(e.pointerId);
      if (!t) return;
      if (t.deferred) light(null);
      forget(t.id, t.pending);
    },
    onClick: () => {
      const now = performance.now();
      // entries whose click never came (a touch that slid off the key) run out
      const list = (pending.current.get(id) || []).filter((p) => now - p.at < CLICK_AFTER_TOUCH_MS);
      const touch = list.shift();
      if (list.length) pending.current.set(id, list); else pending.current.delete(id);
      if (!touch) run(id);
    },
  });

  return (
    <>
      <div className="pin-dots" aria-label={`${len} of ${PIN_MAX} digits entered`}>
        {Array.from({ length: PIN_MAX }).map((_, i) => (
          <span key={i} className={'pin-dot' + (i < len ? ' full' : i < PIN_MIN ? ' req' : '')} />
        ))}
      </div>
      <div className={'keypad' + (disabled ? ' is-busy' : '')} aria-busy={disabled}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button key={d} className={cls('key', d)} disabled={disabled} {...keyProps(d)}>{d}</button>
        ))}
        <button className={cls('key key--ok', OK)} disabled={disabled || len < PIN_MIN} {...keyProps(OK)} title="Confirm">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6"><path d="M5 12l5 5L20 6" /></svg>
        </button>
        <button className={cls('key', '0')} disabled={disabled} {...keyProps('0')}>0</button>
        <button className={cls('key key--muted', BACK)} disabled={disabled} {...keyProps(BACK)} title="Delete">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 4H8L2 12l6 8h13a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1zM18 9l-6 6M12 9l6 6" /></svg>
        </button>
      </div>
    </>
  );
}
