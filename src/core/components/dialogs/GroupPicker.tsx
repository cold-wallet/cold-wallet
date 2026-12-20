// components/dialogs/GroupPicker.tsx — the group a balance typed in is listed in (see AssetDTO.group): Cash / Manual,
// a source on now, or a group of the user's own. A new one is named right in the field: "New group…" turns it into
// a text field, and emptied it is the list again, with what was chosen before.
import React, { useEffect, useRef } from 'react';
import { SourceMark } from '../dashboard/AssetIcon';
import { assetColor, firstMark, MANUAL_SOURCE, type SourceMeta } from '../../ui/visual';
import useBackCloses from '../../utils/useBackCloses';

/** the list's height at the least, px: about three of its lines */
const MIN_LIST = 120;

const Chevron = () => (
  <svg className="group-pick__chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
);
const Tick = () => (
  <svg className="group-opt__tick" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
);
// (the name says it: its mark, "$" or a letter, isn't read out)
const Mark = ({ s }: { s: SourceMeta }) => (
  <span className="group-pick__mark" aria-hidden="true"><SourceMark className="group__chip" icon={s.icon} mark={s.mark} tint={s.tint} /></span>
);

export interface GroupPickerProps {
  /** the group chosen (Cash / Manual's key for none) */
  value: string;
  /** the sources on now, and the user's own groups (see groupSources, ownGroups) */
  sources: SourceMeta[];
  own: SourceMeta[];
  onChange: (key: string) => void;
  /** a new group's name as it is typed; null: one is chosen from the list */
  typed: string | null;
  onType: (typed: string | null) => void;
  open: boolean;
  onOpen: (open: boolean) => void;
  invalid?: boolean;
}

export default function GroupPicker({ value, sources, own, onChange, typed, onType, open, onOpen, invalid }: GroupPickerProps) {
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // Back and Escape close the list, or leave the name for the list again, before they close the window
  useBackCloses(open ? () => onOpen(false) : typed !== null && (() => onType(null)));
  // (the list opened at the window's bottom is scrolled to; a tap elsewhere closes it)
  useEffect(() => {
    if (!open) return;
    // Never taller than the window has room for: the window doesn't grow (on a short phone, its buttons pushed
    // out of sight), the list scrolls in itself. At least a few lines, though: on a screen too short even for
    // those, the window scrolls, as it does without the list.
    const fit = () => {
      const el = list.current;
      const win = el?.closest<HTMLElement>('.dialog');
      if (!el || !win) return;
      el.style.maxHeight = '';
      const room = parseFloat(getComputedStyle(win).maxHeight);
      const rest = win.scrollHeight - el.offsetHeight;
      if (isFinite(room)) el.style.maxHeight = Math.max(MIN_LIST, Math.min(el.offsetHeight, room - rest)) + 'px';
    };
    fit();
    // (it opens at its top, New group… first: what is chosen is in the field above it)
    list.current?.scrollIntoView?.({ block: 'nearest' });
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) onOpen(false); };
    document.addEventListener('pointerdown', away);
    window.addEventListener('resize', fit);
    return () => {
      document.removeEventListener('pointerdown', away);
      window.removeEventListener('resize', fit);
    };
  }, [open, onOpen]);

  if (typed !== null) {
    const name = typed.trim();
    return (
      <div className={'group-pick group-pick--typing' + (invalid ? ' invalid' : '')}>
        {name
          ? <span className="group__chip" style={{ background: assetColor(name.toLowerCase()) }}>{firstMark(name)}</span>
          : <span className="group__chip group__chip--new" aria-hidden="true">+</span>}
        <input value={typed} placeholder="New group name" aria-label="New group name" aria-invalid={invalid} autoFocus
               // emptied, it is the list again, with what was chosen before
               onChange={(e) => onType(e.target.value ? e.target.value : null)} />
      </div>
    );
  }
  const all = [MANUAL_SOURCE, ...sources, ...own];
  const chosen = all.find((s) => s.key === value) ?? MANUAL_SOURCE;
  const option = (s: SourceMeta) => (
    <button type="button" role="option" aria-selected={s.key === chosen.key} key={s.key} className="group-opt"
            onClick={() => { onChange(s.key); onOpen(false); }}>
      <Mark s={s} />
      <span className="group-opt__name">{s.label}</span>
      {s.key === chosen.key && <Tick />}
    </button>
  );
  return (
    <div ref={box}>
      <button type="button" className="group-pick" aria-haspopup="listbox" aria-expanded={open} aria-label={'Group: ' + chosen.label}
              onClick={() => onOpen(!open)}>
        <Mark s={chosen} />
        <span className="group-pick__name">{chosen.label}</span>
        <Chevron />
      </button>
      {open && (
        <div className="group-list" role="listbox" aria-label="Group" ref={list}>
          <button type="button" className="group-opt group-opt--new" onClick={() => { onOpen(false); onType(''); }}>
            <span className="group__chip group__chip--new" aria-hidden="true">+</span>
            <span className="group-opt__name">New group…</span>
          </button>
          <div className="group-list__sep" />
          {option(MANUAL_SOURCE)}
          {sources.length > 0 && <div className="group-list__head">Sources</div>}
          {sources.map(option)}
          {own.length > 0 && <div className="group-list__head">Your groups</div>}
          {own.map(option)}
        </div>
      )}
    </div>
  );
}
