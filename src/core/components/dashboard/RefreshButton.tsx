// RefreshButton — the refresh icon of the header, a source group or a holding. It spins while what
// it covers is loading (automatic polls included) or waiting for a retry, finishing its current
// turn instead of stopping mid-rotation. Amber: a part failed and is retried; red: a part won't load
// until something changes (the tooltip says what). While a rate limit holds the next request the
// icon dims and a click does nothing; how long is left ("in 25s") shows only where it answers a
// question: on hover, and for a few seconds after a click or tap (touch screens have no hover).
// What its tooltip says shows on a touch screen too, while it is held down: a tap refreshes, as a click does.
import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ButtonView } from '../../refresh/describe';
import type { RefreshStatus } from '../../refresh/refreshState';
import { RefreshStore, useRefreshStatus } from '../../refresh/useRefreshTracker';
import { cssRect, viewHeight, viewWidth } from '../../utils/cssPixels';

/** one turn of the icon (the CSS animation duration) */
const SPIN_TURN_MS = 800;
/** how long the wait shows after a click on a button that has to wait */
const WAIT_NOTICE_MS = 3_000;
/** how long a finger is held on it for what its tooltip says */
const LONG_PRESS_MS = 500;
/** a finger that moves this far scrolls the page: it doesn't hold the button */
const PRESS_SLOP_PX = 10;
/** how long after a press that showed the tip its click may still come (a phone that sends none: Android) */
const CLICK_AFTER_PRESS_MS = 400;
/** the tip's distance from the button, and from the edges of the screen */
const TIP_GAP_PX = 10;
const TIP_MARGIN_PX = 8;

interface RefreshButtonProps {
  /** the refresh status it shows (read here, so a change re-renders only the button) */
  store: RefreshStore;
  /** the view of that status at a given moment (called again every second while a countdown runs) */
  view: (status: RefreshStatus, now: number) => ButtonView;
  onClick: () => void;
  className: string;
  label: string;
}

export default function RefreshButton({ store, view, onClick, className, label }: RefreshButtonProps) {
  const status = useRefreshStatus(store);
  const now = Date.now();
  const v = view(status, now);
  const blocked = v.blockedUntil > now;
  const counting = blocked || v.tone === 'warn';

  // re-render every second while a countdown shows (rate limit, next retry)
  const [, tick] = useState(0);
  useEffect(() => {
    if (!counting) return;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [counting]);

  // keep turning until the current rotation ends, so a short refresh doesn't jerk to a stop
  // (a hidden or paused icon never ends its turn, so a timer of one turn stops it anyway)
  const [turning, setTurning] = useState(v.spinning);
  useEffect(() => {
    if (v.spinning) { setTurning(true); return; }
    const t = setTimeout(() => setTurning(false), SPIN_TURN_MS);
    return () => clearTimeout(t);
  }, [v.spinning]);
  const onIteration = () => { if (!v.spinning) setTurning(false); };

  // a click while it has to wait: say how long, for a moment
  const [notice, setNotice] = useState(false);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(false), WAIT_NOTICE_MS);
    return () => clearTimeout(t);
  }, [notice]);
  useEffect(() => { if (!blocked) setNotice(false); }, [blocked]);

  // held down on a touch screen: what the tooltip says, under the button (above it where there is no room), until
  // a tap elsewhere, a scroll or a resize; the tap that ends the press refreshes nothing
  const button = useRef<HTMLButtonElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const tipId = useId();
  const [tip, setTip] = useState(false);
  const press = useRef<{ x: number, y: number, timer: ReturnType<typeof setTimeout> } | null>(null);
  const held = useRef(false);
  const release = useRef<ReturnType<typeof setTimeout>>();
  const letGo = () => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  };
  // (the finger lifted: the click a held press ends with is no refresh, but no later one is kept from it)
  const lift = () => {
    letGo();
    clearTimeout(release.current);
    if (held.current) release.current = setTimeout(() => { held.current = false; }, CLICK_AFTER_PRESS_MS);
  };
  useEffect(() => () => { letGo(); clearTimeout(release.current); }, []);
  const onPointerDown = (e: React.PointerEvent) => {
    letGo();
    clearTimeout(release.current);
    held.current = false;
    if (e.pointerType === 'mouse') return;
    press.current = { x: e.clientX, y: e.clientY, timer: setTimeout(() => { press.current = null; held.current = true; setTip(true); }, LONG_PRESS_MS) };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const p = press.current;
    if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > PRESS_SLOP_PX) letGo();
  };
  useLayoutEffect(() => {
    const el = tipRef.current;
    const at = button.current ? cssRect(button.current) : undefined;
    if (!tip || !el || !at) return;
    // (its button no longer shown: a phone's row that is no longer failing, or opened, shows it elsewhere)
    if (!at.width && !at.height) { setTip(false); return; }
    const { width, height } = cssRect(el);
    const left = Math.max(TIP_MARGIN_PX, Math.min(at.left - 14, viewWidth() - width - TIP_MARGIN_PX));
    const above = at.bottom + TIP_GAP_PX + height > viewHeight() - TIP_MARGIN_PX && at.top - TIP_GAP_PX - height >= TIP_MARGIN_PX;
    el.style.left = `${left}px`;
    el.style.top = `${above ? at.top - TIP_GAP_PX - height : at.bottom + TIP_GAP_PX}px`;
    el.style.setProperty('--arrow', `${at.left + at.width / 2 - left}px`);
    el.classList.toggle('refresh-tip--above', above);
  }, [tip, v.title]);
  useEffect(() => {
    if (!tip) return;
    const close = () => setTip(false);
    const away = (e: Event) => { if (!tipRef.current?.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('pointerdown', away, true);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    document.addEventListener('keydown', key);
    const hidden = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(([seen]) => {
      if (!seen.contentRect.width && !seen.contentRect.height) close();
    });
    if (button.current) hidden?.observe(button.current);
    return () => {
      hidden?.disconnect();
      document.removeEventListener('pointerdown', away, true);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
      document.removeEventListener('keydown', key);
    };
  }, [tip]);
  const [head, ...rest] = tip ? v.title.split('\n') : [];

  const cls = className
    + (turning ? ' spinning' : '')
    + (v.tone === 'warn' ? ' is-warn' : v.tone === 'error' ? ' is-error' : '')
    + (blocked ? ' is-waiting' : '')
    + (blocked && notice ? ' show-wait' : '');
  return (<>
    <button
      ref={button}
      type="button"
      className={cls}
      title={v.title}
      aria-label={label}
      aria-busy={v.spinning}
      aria-disabled={blocked || undefined}
      aria-describedby={tip ? tipId : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={lift}
      onPointerCancel={lift}
      // (the menu a long press opens on some phones)
      onContextMenu={(e) => { if (press.current || held.current) e.preventDefault(); }}
      onClick={(e) => {
        e.stopPropagation();
        if (held.current) { held.current = false; return; }
        if (blocked) setNotice(true); else onClick();
      }}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" onAnimationIteration={onIteration}>
        <path d="M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6" />
      </svg>
      {blocked && (
        <span className="refresh__wait" role="status">in {Math.max(1, Math.ceil((v.blockedUntil - now) / 1000))}s</span>
      )}
    </button>
    {/* (beside the button, not in it: a tap on the tip is no click of the button; nor of what holds the button,
        such as a holding's row, which React would pass it on to) */}
    {tip && createPortal(
      <div ref={tipRef} id={tipId} role="tooltip" className={'refresh-tip refresh-tip--' + v.tone}
        onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
        <div className="refresh-tip__head">{head}</div>
        {rest.map((line, i) => (
          <div key={i} className={line.startsWith('Updated ') ? 'refresh-tip__when' : 'refresh-tip__line'}>{line}</div>
        ))}
      </div>,
      document.body,
    )}
  </>);
}
