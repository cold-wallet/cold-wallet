// components/dashboard/ChoiceMenu.tsx — the choice a view has of its own (the heatmap's period, what the
// History view draws): one button saying what is chosen, which opens the choices as a menu. As wide
// whichever is chosen (all the labels in one place, only the chosen one seen), so that what stands beside it
// doesn't move as another is chosen. ChoiceGhost: a copy only measured, as wide as the widest of several.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import useBackCloses from '../../utils/useBackCloses';
import { cssRect, viewHeight } from '../../utils/cssPixels';

export interface Choice<K extends string> {
  key: K;
  /** on the button ("24h", "Total") */
  label: string;
  /** in the menu ("24 hours", "By type") */
  item: string;
  /** its tooltip, on the button while it is chosen and in the menu */
  title?: string;
  /** why it can't be chosen yet ("no history yet"): in the menu, dimmed */
  off?: string;
}

const caret = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>;

/** the labels of a choice, stacked: as wide as the widest, `shown` the one seen (all of them where none is) */
function Labels({ labels, shown }: { labels: string[]; shown?: number }) {
  return (
    <span className="choice__label">
      {labels.map((l, i) => (
        <span key={i} className={shown === undefined || i === shown ? 'on' : undefined} aria-hidden={(shown !== undefined && i !== shown) || undefined}>{l}</span>
      ))}
    </span>
  );
}

export default function ChoiceMenu<K extends string>({ choices, chosen, onChoose, name, hint }: {
  choices: Choice<K>[];
  chosen: K;
  onChoose: (key: K) => void;
  /** what is chosen, the menu's name ("Heatmap over") */
  name: string;
  /** what the button does, after what is chosen in its tooltip ("choose the period") */
  hint: string;
}) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const close = (focus: boolean) => {
    setOpen(false);
    if (focus) button.current?.focus();
  };
  // Back closes it, as it does what is open on top (not the window under it, nor the page)
  useBackCloses(open && (() => close(true)));
  // it opens on the one chosen; a tap anywhere else closes it; Escape closes it wherever the focus is (also
  // where it has left the menu, a tap on its edge: not the window it is in, which takes an Escape no one took)
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !button.current?.contains(t)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', escape); };
  }, [open]);
  // above the button where there is no room under it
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
    if (e.key === 'Tab') { close(false); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]:not([disabled])') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const down = e.key === 'ArrowDown';
    // (from none of them: the first going down, the last going up)
    items[at < 0 ? (down ? 0 : items.length - 1) : (at + (down ? 1 : -1) + items.length) % items.length]?.focus();
  };
  const at = Math.max(0, choices.findIndex((c) => c.key === chosen));
  const shown = choices[at];

  return (
    <div className="choice">
      {/* (named with what it chooses, and with what it says, for a voice saying it: "Heatmap over: 24h") */}
      <button ref={button} type="button" className="choice__btn" aria-haspopup="menu" aria-expanded={open} aria-label={name + ': ' + (shown?.label ?? '')}
              title={(shown?.title ?? shown?.item ?? '') + ': ' + hint} onClick={() => setOpen((o) => !o)}>
        <Labels labels={choices.map((c) => c.label)} shown={at} />
        {caret}
      </button>
      {open && (
        <div ref={menu} className={'kpi__menu choice__list' + (up ? ' kpi__menu--up' : '')} role="menu" aria-label={name} onKeyDown={onMenuKey}>
          {choices.map((c) => (
            <button key={c.key} type="button" role="menuitemradio" aria-checked={c.key === chosen} disabled={!!c.off}
                    title={c.off ? undefined : c.title} onClick={() => { onChoose(c.key); close(true); }}>
              {c.item}{c.off && <span className="kpi__menu-none">{c.off}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** a copy of the button only measured (never seen, nor read out): as wide as the widest of `labels` */
export function ChoiceGhost({ labels }: { labels: string[] }) {
  return (
    <span className="choice choice--ghost" aria-hidden="true">
      <span className="choice__btn"><Labels labels={labels} />{caret}</span>
    </span>
  );
}
