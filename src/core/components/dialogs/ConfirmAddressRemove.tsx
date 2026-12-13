// components/dialogs/ConfirmAddressRemove.tsx — asked before an address is taken off the wallet's MetaMask
// addresses (one MetaMask doesn't give here): its balances and its search of tokens go with it. What is
// worth knowing then: the address and its funds stay as they are (nothing is done on the chain or in
// MetaMask), only this wallet stops tracking it. As deleting an asset asks.
// Opened over the Settings window: Escape, Back and a tap beside it close this one, not that.
import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import keepTabInside from '../../utils/keepTabInside';
import useBackCloses from '../../utils/useBackCloses';

export default function ConfirmAddressRemove({ address, name, onRemove, onCancel }:
  { address: string; /** what the user calls it, if anything */ name?: string; onRemove: () => void; onCancel: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  useBackCloses(onCancel);
  const close = useRef(onCancel);
  close.current = onCancel;
  // once, on opening: the page re-renders often (prices), and focus must not jump back meanwhile
  useEffect(() => {
    // where the keyboard was (the button that opened this), to go back there on closing
    const opener = document.activeElement as HTMLElement | null;
    keep.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        close.current();
      } else if (keepTabInside(e, box.current)) {
        e.stopImmediatePropagation();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      if (opener && opener.isConnected) opener.focus();
    };
  }, []);

  // a tap beside it closes it: pressed there too, not a drag out of the box (selecting the address), whose
  // click lands on the scrim all the same
  const pressedBeside = useRef(false);

  // (on the page itself: the Settings window under it would hold a window fixed to the screen to its own box)
  return createPortal(
    <div className="scrim" style={{ zIndex: 60 }}
         onPointerDown={(e) => { pressedBeside.current = e.target === e.currentTarget; }}
         onClick={(e) => { e.stopPropagation(); if (pressedBeside.current && e.target === e.currentTarget) onCancel(); }}>
      <div className="dialog confirm" style={{ width: 380 }} role="dialog" aria-modal="true" aria-labelledby="addr-rm-title"
           aria-describedby="addr-rm-text" ref={box} onClick={(e) => e.stopPropagation()}>
        <div className="confirm__ico">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6" /></svg>
        </div>
        <h3 id="addr-rm-title">Remove address?</h3>
        <p className="confirm__text" id="addr-rm-text">
          Its balances leave your portfolio. The funds on it aren&apos;t touched: this only stops tracking it here.
        </p>
        {/* the whole address, in two even lines rather than broken wherever the box ends */}
        <div className="confirm__asset confirm__asset--addr">
          {name && <b className="confirm__name">{name}</b>}
          <code className="confirm__addr"><span>{address.slice(0, 22)}</span><span>{address.slice(22)}</span></code>
        </div>
        <div className="dialog__actions">
          <button className="btn" ref={keep} onClick={onCancel}>Cancel</button>
          <button className="btn btn--danger" onClick={onRemove}>Remove</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
