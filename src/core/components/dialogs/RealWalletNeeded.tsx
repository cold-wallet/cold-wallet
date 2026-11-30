// components/dialogs/RealWalletNeeded.tsx — what the demo says when asked to connect something real
// (an exchange, MetaMask, keys of one's own): the demo connects to no real account and keeps
// nothing, so that is done in a wallet of one's own. Leaving starts the app afresh: nothing of the
// demo goes with it. (The demo never looks at whether this device has a wallet: leaving opens the
// start screen, or the wallet that is there.)
import React, { useEffect, useRef } from 'react';

export default function RealWalletNeeded({ what, onStay }: { what: string; onStay: () => void }) {
  const stay = useRef<HTMLButtonElement>(null);
  const close = useRef(onStay);
  close.current = onStay;
  // once, on opening: the page re-renders often (prices), and focus must not jump back meanwhile
  useEffect(() => {
    stay.current?.focus();
    // Escape closes this one, not the Settings window under it
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  // Tab stays on the two buttons
  function keepFocus(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'Tab') return;
    const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button'));
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.shiftKey ? (i <= 0 ? buttons.length - 1 : i - 1) : (i + 1) % buttons.length;
    e.preventDefault();
    buttons[next]?.focus();
  }

  return (
    <div className="scrim" onClick={onStay}>
      <div className="dialog confirm" style={{ width: 380 }} role="dialog" aria-modal="true" aria-labelledby="real-wallet-title"
           aria-describedby="real-wallet-text" onClick={(e) => e.stopPropagation()} onKeyDown={keepFocus}>
        <div className="confirm__ico confirm__ico--info">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="6" width="18" height="14" rx="2" /><path d="M3 10h18M16 15h2" /></svg>
        </div>
        <h3 id="real-wallet-title">Not in the demo</h3>
        <p className="confirm__text" id="real-wallet-text">
          The demo shows sample data: it doesn&apos;t connect to real accounts and keeps nothing. To connect {what},
          leave the demo and create a wallet of your own, or open the one you have. It stays on this device only.
        </p>
        <div className="dialog__actions">
          <button className="btn" ref={stay} onClick={onStay}>Stay in demo</button>
          <button className="btn btn--p" onClick={() => window.location.assign('/')}>Leave the demo</button>
        </div>
      </div>
    </div>
  );
}
