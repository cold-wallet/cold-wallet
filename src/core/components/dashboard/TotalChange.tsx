// components/dashboard/TotalChange.tsx — how much the total has changed, next to it: the sum on top, the %
// and the period under it ("+$142.30", "▲ 2.4% · 24h"); in one line under the total where there's no room
// (wrapped in two where even that has none), or with the sum shortened ("+₫19.9T") where it stays beside a
// total with no room for it. A tap opens a menu of the periods, each with its sum and its %; one there is
// no history for yet is there, dimmed. As the wallet first loads, dots in its place (the total is still
// moving), for a few seconds at most (see CHANGE_WAIT_MS). Where the history is shorter than a period, it
// says what the change is over instead ("3d", "3 days" in the menu). See history/totalChange.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import PendingValue from './PendingValue';
import useBackCloses from '../../utils/useBackCloses';
import { CHANGE_PERIODS, type ChangePeriod, compactSum, type TotalChange as Change } from '../../history/totalChange';
import { shownAs } from './changeText';
import { cssRect, viewHeight } from '../../utils/cssPixels';

const caret = <svg className="kpi__delta-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>;

/** The focus was in a change that just left the page: the change put in its place takes it (beside the
 *  total and in a line under it are two of them; choosing a period can move it from one to the other). */
let focusHandedOver = false;

const ARROW = { up: '▲', down: '▼', flat: '' };

/** a long sum, shorter ("+₿17,687.6366776" as "+₿17.7K"), as the menu shows it */
const menuSum = (sum: string) => (sum.length > 12 ? compactSum(sum, 1000) : sum);

/** the date it is counted from, with the time for a week or less */
function sinceText(c: Change): string {
  const long = c.rung.ms > 7 * 24 * 60 * 60_000;
  return new Date(c.since).toLocaleString('en-GB', long
    ? { day: 'numeric', month: 'short', year: 'numeric' }
    : { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** the sources left out of it, said quietly, in its tooltip only: ", without Binance (not loaded then)" */
function withoutText(c: Change, sourceNames: (keys: string[]) => string[]): string {
  return c.without.length ? `, without ${sourceNames(c.without).join(', ')} (not loaded then)` : '';
}

export default function TotalChange({ changes, shown, onChoose, fmt, line = false, short = false, pending = false, sourceNames = (keys) => keys }: {
  /** the change over each period there is history for */
  changes: Change[];
  /** the one shown */
  shown: Change;
  onChoose: (period: ChangePeriod) => void;
  /** a sum of the change, without its sign, in the currency the sums are shown in */
  fmt: (change: number) => string;
  /** one line, under the total, where there is no room beside it */
  line?: boolean;
  /** the sum shortened ("+₫19.9T"), where it stays beside a total with no room for it in full */
  short?: boolean;
  /** a source or a price is still loading: dots for the sum, until the total has settled */
  pending?: boolean;
  /** the names of sources, by their keys ('binance': "Binance"), see sourceNames */
  sourceNames?: (keys: string[]) => string[];
}) {
  const [open, setOpen] = useState(false);
  // (up where there is no room under it)
  const [up, setUp] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const { dir, sum, pct } = shownAs(shown, fmt);
  const { rung } = shown;

  const close = (focus: boolean) => {
    setOpen(false);
    if (focus) button.current?.focus();
  };
  // Back closes it, as it does what is open on top (not the page)
  useBackCloses(open && (() => close(true)));
  // (as it leaves, its DOM is still on the page: whether the focus is in it can be told; the one taking
  // its place comes in the same commit, right after)
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (focusHandedOver) {
      focusHandedOver = false;
      button.current?.focus();
    }
    const el = box.current;
    return () => {
      if (!el?.contains(document.activeElement)) return;
      focusHandedOver = true;
      // (only for one taking its place now, not for one that comes later)
      queueMicrotask(() => { focusHandedOver = false; });
    };
  }, []);
  // (no choosing while it loads: the menu's sums are still moving; the focus in it goes back to the change,
  // as with Escape. Before the menu leaves the page: then where the focus was can still be told.)
  useLayoutEffect(() => {
    if (pending && open) close(!!menu.current?.contains(document.activeElement));
    // (`close` is a new function each render, doing the same)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, open]);
  // the menu opens on the period shown; a tap anywhere else closes it
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !button.current?.contains(t)) close(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  useLayoutEffect(() => {
    if (!open || !menu.current || !button.current) { setUp(false); return; }
    const height = cssRect(menu.current).height;
    const { top, bottom } = cssRect(button.current);
    const under = bottom + 6 + height <= viewHeight();
    setUp(!under && top - 6 - height >= 0);
    // (room on neither side, as on a short phone on its side: the page scrolls to show it all)
    if (!under && top - 6 - height < 0) menu.current.scrollIntoView?.({ block: 'nearest' });
  }, [open]);

  const onMenuKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); close(true); return; }
    if (e.key === 'Tab') { close(false); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]:not([disabled])') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const down = e.key === 'ArrowDown';
    // (from none of them: the first going down, the last going up)
    items[at < 0 ? (down ? 0 : items.length - 1) : (at + (down ? 1 : -1) + items.length) % items.length]?.focus();
  };

  return (<div ref={box} className={'kpi__delta-box' + (line ? ' kpi__delta-box--line' : '')}>
    {pending
      // (a button still, so the focus on it stays; it opens nothing yet)
      ? <button ref={button} type="button" className="kpi__delta kpi__delta--flat kpi__delta--pending" aria-disabled="true"
                title="Updating: the change shows once all is loaded" aria-label={`Change in ${rung.label}: updating`}>
          <b className="num" data-full=""><PendingValue label="Updating" /></b>
          <span><small>{rung.key}</small></span>
        </button>
      : <button ref={button} type="button" className={'kpi__delta kpi__delta--' + dir}
              aria-haspopup="menu" aria-expanded={open}
              title={`Change in ${rung.label}, since ${sinceText(shown)}${withoutText(shown, sourceNames)}: choose the period`}
              aria-label={`${dir === 'down' ? 'Down' : dir === 'up' ? 'Up' : 'No change'} ${sum.replace(/^[+−]/, '')}${pct ? `, ${pct}` : ''} in ${rung.label}: choose the period`}
              onClick={() => setOpen((o) => !o)}>
          {/* (its width in full is what decides where it goes: see useKpiLabels) */}
          <b className="num" data-full={sum}>{short ? compactSum(sum, 1000) : sum}</b>
          <span>{ARROW[dir] && <>{ARROW[dir]} </>}{pct && <>{pct} <small>· </small></>}<small>{rung.key}</small>{caret}</span>
        </button>}
    {open && (
      <div ref={menu} className={'kpi__menu' + (up ? ' kpi__menu--up' : '')} role="menu" aria-label="Change over" onKeyDown={onMenuKey}>
        {CHANGE_PERIODS.map((p) => {
          const c = changes.find((x) => x.period === p.key);
          if (!c) {
            return <button key={p.key} type="button" role="menuitemradio" aria-checked={false} disabled>
              {p.label}<span className="kpi__menu-none">no history yet</span>
            </button>;
          }
          const v = shownAs(c, fmt);
          return <button key={p.key} type="button" role="menuitemradio" aria-checked={c.period === shown.period}
                         title={`Since ${sinceText(c)}${withoutText(c, sourceNames)}`}
                         onClick={() => { onChoose(p.key); close(true); }}>
            {c.rung.label}
            {/* the sum too: small changes are all "<0.1%" */}
            <span className="kpi__menu-val">
              {v.pct !== null && v.dir !== 'flat' && <small className="num">{menuSum(v.sum)}</small>}
              <b className={'kpi__delta--' + v.dir}>{ARROW[v.dir] && <>{ARROW[v.dir]} </>}{v.pct ?? menuSum(v.sum)}</b>
            </span>
          </button>;
        })}
      </div>
    )}
  </div>);
}
