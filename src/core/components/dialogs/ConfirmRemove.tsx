// components/dialogs/ConfirmRemove.tsx — asked before something kept in the wallet is removed from its settings
// (an address, an integration's keys). As deleting an asset asks.
// Opened over the Settings window: Escape, Back and a tap beside it close this one, not that.
import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import useBackCloses from '../../utils/useBackCloses';

export default function ConfirmRemove({ title, text, children, onRemove, onCancel, action = 'Remove' }:
  { title: string; /** what goes with it, and what doesn't */ text: string; /** what it is about */ children?: React.ReactNode;
    onRemove: () => void; onCancel: () => void; /** what the button that removes it says (it may put another in its place) */ action?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  // (Escape and Tab as in any window: see useBackCloses)
  useBackCloses(onCancel, false, box);
  // once, on opening, the keyboard to Cancel: the page re-renders often (prices), and it must not jump back
  useEffect(() => { keep.current?.focus(); }, []);

  // a tap beside it closes it: pressed there too, not a drag out of the box (selecting the address), whose
  // click lands on the scrim all the same
  const pressedBeside = useRef(false);

  // (on the page itself: the Settings window under it would hold a window fixed to the screen to its own box)
  return createPortal(
    <div className="scrim" style={{ zIndex: 60 }}
         onPointerDown={(e) => { pressedBeside.current = e.target === e.currentTarget; }}
         onClick={(e) => { e.stopPropagation(); if (pressedBeside.current && e.target === e.currentTarget) onCancel(); }}>
      <div className="dialog confirm" style={{ width: 380 }} role="dialog" aria-modal="true" aria-labelledby="rm-title"
           aria-describedby="rm-text" ref={box} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <div className="confirm__ico">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6" /></svg>
        </div>
        <h3 id="rm-title">{title}</h3>
        <p className="confirm__text" id="rm-text">{text}</p>
        {children}
        <div className="dialog__actions">
          <button className="btn" ref={keep} onClick={onCancel}>Cancel</button>
          <button className="btn btn--danger" onClick={onRemove}>{action}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
