// components/pin/PinDialog.tsx — the one look for every PIN screen (new wallet, wallet without a PIN,
// unlock, change PIN): a compact dialog with an optional Back / step row, a centred title, a short
// explanation, a status line, the keypad, and an optional footer (warning, "forgot PIN" link).
import React, { useEffect, useRef, type ReactNode } from 'react';
import PinPad from './PinPad';
import { warmUpKeyDerivation } from '../../services/PinVault';

interface PinDialogProps {
  title: string;
  intro?: ReactNode;
  /** the current instruction or error, announced to screen readers */
  status?: ReactNode;
  statusError?: boolean;
  /** e.g. "Step 1 of 2" */
  step?: string;
  onBack?: () => void;
  pin: string | null;
  setPin: (v: string | null) => void;
  onAccept: () => void;
  footer?: ReactNode;
  /** the PIN is being checked: the keypad is paused */
  busy?: boolean;
  /** shown above the title in place of the lock icon */
  mark?: ReactNode;
  /** rendered as is, without its own dimmed backdrop (the caller places it) */
  bare?: boolean;
  /** changes on every wrong PIN: the dialog shakes */
  shake?: number;
}

export default function PinDialog({ title, intro, status, statusError, step, onBack, pin, setPin, onAccept, footer, busy = false, mark, bare = false, shake = 0 }: PinDialogProps) {
  // Take focus when opened, so typed digits reach the keypad and not a field left focused underneath
  // (e.g. the import token textarea).
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.focus(); }, []);
  // every PIN screen ends in a PIN check: get it ready while the PIN is typed, so the first check
  // after a page load isn't slower than the rest
  useEffect(() => { void warmUpKeyDerivation(); }, []);
  // A wrong PIN shakes the dialog: the class is put back each time so the animation runs again.
  // Only a change after opening counts (reopening after "Forgot PIN?" keeps the old count).
  const shown = useRef(shake);
  useEffect(() => {
    const el = box.current;
    if (shake === shown.current || !el) return;
    shown.current = shake;
    el.classList.remove('is-shake');
    void el.offsetWidth;
    el.classList.add('is-shake');
  }, [shake]);
  const dialog = (
      <div className="dialog pin-dialog" ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title}>
        {/* title side: in a short landscape screen it stands beside the keypad (see the CSS) */}
        <div className="pin-dialog__side">
        {(onBack || step) && (
          <div className="pin-dialog__head">
            {onBack && (
              <button className="backbtn" onClick={onBack} disabled={busy}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M15 6l-6 6 6 6" /></svg>
                Back
              </button>
            )}
            {step && <span className="pin-dialog__step">{step}</span>}
          </div>
        )}
        <div className="pin-dialog__title">
          {mark ?? (
            <span className="pin-dialog__chip">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>
            </span>
          )}
          <b>{title}</b>
        </div>
        {intro && <p className="pin-dialog__intro">{intro}</p>}
        {/* always there and a line high, so a message coming or going doesn't move the keypad */}
        <p className={'pin-dialog__status' + (statusError ? ' is-error' : '')} role="status">{status}</p>
        </div>
        <PinPad pinCode={pin} setPinCode={setPin} acceptPinCode={onAccept} disabled={busy} />
        {footer}
      </div>
  );
  return bare ? dialog : <div className="scrim" style={{ zIndex: 80 }}>{dialog}</div>;
}

/** Shown when the browser itself fails (e.g. not enough memory to derive the key) — never as a
 *  "wrong PIN", so nobody gives up a wallet over a browser problem. */
export const BROWSER_PIN_ERROR = "This browser couldn't check the PIN (it may be short on memory). Nothing was changed. Try again, or open the wallet in another browser.";

/** The stored wallet was saved by a newer version of the app (an older copy of the page is open). */
export const NEWER_VERSION_PIN_ERROR = "This wallet was saved by a newer version of Cold Wallet. Reload the page to update it, then unlock.";

/** The warning every "choose a PIN" step carries. */
export function ForgetPinWarning() {
  return (
    <p className="pin-dialog__warn">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></svg>
      If you forget this PIN, access to this wallet is lost forever. There is no way to reset it.
    </p>
  );
}

/** Something that can't be done here, and what to do instead (e.g. this browser can't use passkeys). */
export function CautionNote({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p className="pin-dialog__warn pin-dialog__warn--caution" id={id}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></svg>
      <span>{children}</span>
    </p>
  );
}

/** In place of the warning above in a demo without a pass-phrase: a forgotten PIN only starts a new demo. */
export function DemoPinNote() {
  return (
    <p className="pin-dialog__warn pin-dialog__warn--soft">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8h.01M11 12h1v5h1" /></svg>
      In the demo the PIN shows how locking works. If you forget it, a new demo starts.
    </p>
  );
}

/** In place of the warning above for a wallet that has a passkey (and no pass-phrase). */
export function PasskeyBackupNote() {
  return (
    <p className="pin-dialog__warn pin-dialog__warn--soft">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8h.01M11 12h1v5h1" /></svg>
      If you forget this PIN, your passkey still unlocks the wallet. A pass-phrase in Settings is a way back in if both are lost.
    </p>
  );
}

/** In place of the warning above for a wallet with a pass-phrase. */
export function PassPhraseBackupNote() {
  return (
    <p className="pin-dialog__warn pin-dialog__warn--soft">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="8" cy="15" r="4" /><path d="M10.8 12.2L20 3M16 7l3 3M14 9l2 2" /></svg>
      If you forget this PIN, your pass-phrase unlocks the wallet and lets you choose a new one.
    </p>
  );
}
