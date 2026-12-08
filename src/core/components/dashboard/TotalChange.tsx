// components/dashboard/TotalChange.tsx — how much the total has changed, next to it: the sum on top, the %
// and the period under it ("+$142.30", "▲ 2.4% · 24h"); in one line under the total where there's no room. A tap opens a menu of the periods, each with its
// own %; one there is no history for yet is there, dimmed. See history/totalChange.
import React, { useEffect, useRef, useState } from 'react';
import { CHANGE_PERIODS, type ChangePeriod, pctText, type TotalChange as Change } from '../../history/totalChange';

const caret = <svg className="kpi__delta-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>;

const ARROW = { up: '▲', down: '▼', flat: '' };
const SIGN = { up: '+', down: '−', flat: '' };

/** A change as shown: up, down, or none at all, its sum without a sign, and its %. One that rounds to
 *  nothing as the sum is shown ("$0.00", "<$0.01") is none: grey, "$0.00" and "0.0%", no arrow. */
function shownAs(c: Change, fmt: (change: number) => string) {
  const sum = fmt(Math.abs(c.change));
  const none = sum.startsWith('<') || !/[1-9]/.test(sum);
  return {
    dir: none ? 'flat' as const : c.change > 0 ? 'up' as const : 'down' as const,
    sum: none ? fmt(0) : sum,
    pct: c.pct === null ? null : none ? pctText(0) : pctText(c.pct),
  };
}

function sinceText(c: Change): string {
  const long = CHANGE_PERIODS.findIndex((p) => p.key === c.period) >= 2;
  return new Date(c.since).toLocaleString('en-GB', long
    ? { day: 'numeric', month: 'short', year: 'numeric' }
    : { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export default function TotalChange({ changes, shown, onChoose, fmt, line = false }: {
  /** the change over each period there is history for */
  changes: Change[];
  /** the one shown */
  shown: Change;
  onChoose: (period: ChangePeriod) => void;
  /** a sum of the change, without its sign, in the currency the sums are shown in */
  fmt: (change: number) => string;
  /** one line, under the total, where there is no room beside it */
  line?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const { dir, sum, pct } = shownAs(shown, fmt);
  const period = CHANGE_PERIODS.find((p) => p.key === shown.period) ?? CHANGE_PERIODS[0];

  const close = (focus: boolean) => {
    setOpen(false);
    if (focus) button.current?.focus();
  };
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

  const onMenuKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); close(true); return; }
    if (e.key === 'Tab') { close(false); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]:not([disabled])') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
  };

  return (<div className={'kpi__delta-box' + (line ? ' kpi__delta-box--line' : '')}>
    <button ref={button} type="button" className={'kpi__delta kpi__delta--' + dir}
            aria-haspopup="menu" aria-expanded={open}
            title={`Change in ${period.label}, since ${sinceText(shown)}: choose the period`}
            aria-label={`${dir === 'down' ? 'Down' : dir === 'up' ? 'Up' : 'No change'} ${sum}${pct ? `, ${pct}` : ''} in ${period.label}: choose the period`}
            onClick={() => setOpen((o) => !o)}>
      <b className="num">{SIGN[dir]}{sum}</b>
      <span>{ARROW[dir] && <>{ARROW[dir]} </>}{pct && <>{pct} <small>· </small></>}<small>{period.key}</small>{caret}</span>
    </button>
    {open && (
      <div ref={menu} className="kpi__menu" role="menu" aria-label="Change over" onKeyDown={onMenuKey}>
        {CHANGE_PERIODS.map((p) => {
          const c = changes.find((x) => x.period === p.key);
          if (!c) {
            return <button key={p.key} type="button" role="menuitemradio" aria-checked={false} disabled>
              {p.label}<span className="kpi__menu-none">no history yet</span>
            </button>;
          }
          const v = shownAs(c, fmt);
          return <button key={p.key} type="button" role="menuitemradio" aria-checked={c.period === shown.period}
                         title={`Since ${sinceText(c)}`}
                         onClick={() => { onChoose(p.key); close(true); }}>
            {p.label}
            <b className={'kpi__menu-val kpi__delta--' + v.dir}>{ARROW[v.dir] && <>{ARROW[v.dir]} </>}{v.pct ?? SIGN[v.dir] + v.sum}</b>
          </button>;
        })}
      </div>
    )}
  </div>);
}
