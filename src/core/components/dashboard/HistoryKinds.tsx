// components/dashboard/HistoryKinds.tsx — what the History view draws (Total, by type, by currency, each
// holding), where the change view has its periods. Its buttons where they fit on the head's lines; where
// they would take a line of their own, one button saying the choice, which opens them as a menu (the head
// says which, data-fit "menu", see useHeadFit). Both are on the page; CSS shows the one it says.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { HISTORY_KINDS, type HistoryKind } from '../../history/historySeries';

export default function HistoryKinds({ kind, onChoose, className = 'seg seg--xs seg--kinds', menu: withMenu = true }: {
  kind: HistoryKind;
  onChoose: (kind: HistoryKind) => void;
  className?: string;
  /** with the button that opens them as a menu (the dashboard's head) */
  menu?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const close = (focus: boolean) => {
    setOpen(false);
    if (focus) button.current?.focus();
  };
  // it opens on the one chosen; a tap anywhere else closes it
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !button.current?.contains(t)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  // above the button where there is no room under it
  useLayoutEffect(() => {
    if (!open || !menu.current || !button.current) { setUp(false); return; }
    const height = menu.current.getBoundingClientRect().height;
    const { top, bottom } = button.current.getBoundingClientRect();
    const under = bottom + 6 + height <= window.innerHeight;
    setUp(!under && top - 6 - height >= 0);
  }, [open]);
  const onMenuKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); close(true); return; }
    if (e.key === 'Tab') { close(false); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
  };
  const chosen = HISTORY_KINDS.find((k) => k.key === kind) ?? HISTORY_KINDS[0];

  return (
    <>
      <div className={className} role="group" aria-label="History of">
        {HISTORY_KINDS.map((k) => (
          <button key={k.key} className={k.key === kind ? 'on' : ''} aria-pressed={k.key === kind} title={k.title} onClick={() => onChoose(k.key)}>
            {k.label}
          </button>
        ))}
      </div>
      {withMenu && (
        <div className="kindmenu">
          <button ref={button} type="button" className="kindmenu__btn" aria-haspopup="menu" aria-expanded={open}
                  title={chosen.title + ': choose what the history shows'} onClick={() => setOpen((o) => !o)}>
            {/* (as wide whichever is chosen: all the labels in one place, only the chosen one seen, so that the
                head fits the same whatever it says) */}
            <span className="kindmenu__label">
              {HISTORY_KINDS.map((k) => (
                <span key={k.key} className={k.key === kind ? 'on' : undefined} aria-hidden={k.key !== kind || undefined}>{k.label}</span>
              ))}
            </span>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
          </button>
          {open && (
            <div ref={menu} className={'kpi__menu kindmenu__list' + (up ? ' kpi__menu--up' : '')} role="menu" aria-label="History of" onKeyDown={onMenuKey}>
              {HISTORY_KINDS.map((k) => (
                <button key={k.key} type="button" role="menuitemradio" aria-checked={k.key === kind}
                        onClick={() => { onChoose(k.key); close(true); }}>
                  {k.key === 'total' ? k.label : 'By ' + k.label.toLowerCase()}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}
