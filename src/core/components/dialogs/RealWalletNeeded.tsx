// components/dialogs/RealWalletNeeded.tsx — what the demo says when asked to connect something real
// (an exchange, MetaMask, keys of one's own): the demo connects to no real account and keeps
// nothing, so that is done in a wallet of one's own. Leaving starts the app afresh: nothing of the
// demo goes with it.
import React from 'react';

export default function RealWalletNeeded({ what, onStay }: { what: string; onStay: () => void }) {
  return (
    <div className="scrim" onClick={onStay}>
      <div className="dialog confirm" style={{ width: 380 }} role="dialog" aria-modal="true" aria-labelledby="real-wallet-title"
           onClick={(e) => e.stopPropagation()}>
        <div className="confirm__ico confirm__ico--info">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="6" width="18" height="14" rx="2" /><path d="M3 10h18M16 15h2" /></svg>
        </div>
        <h3 id="real-wallet-title">Not in the demo</h3>
        <p className="confirm__text">
          The demo shows sample data: it doesn&apos;t connect to real accounts and keeps nothing. To connect {what},
          create a wallet of your own. It stays on this device only.
        </p>
        <div className="dialog__actions">
          <button className="btn" onClick={onStay}>Stay in demo</button>
          <button className="btn btn--p" onClick={() => window.location.assign('/')}>Create a wallet</button>
        </div>
      </div>
    </div>
  );
}
