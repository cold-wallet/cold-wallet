// components/passphrase/PassPhraseDialog.tsx — the look of every pass-phrase screen: the PIN dialog's
// frame (Back / step row, mark, title, explanation, status line, footer) with the screen's own content
// (a field, the words to write down) in place of the keypad. On a short landscape screen it stays one
// column (see the CSS), so the field isn't squeezed beside the title with the keyboard open.
import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import { warmUpKeyDerivation } from '../../services/PinVault';
import { PhraseIcon } from './PhraseIcon';
import useBackCloses from '../../utils/useBackCloses';
import { maskedInput } from '../../ui/maskedInput';

interface PassPhraseDialogProps {
  title: string;
  intro?: ReactNode;
  /** the current instruction or error, announced to screen readers */
  status?: ReactNode;
  statusError?: boolean;
  /** e.g. "Step 2 of 3" */
  step?: string;
  onBack?: () => void;
  /** something is being checked or saved: Back is paused */
  busy?: boolean;
  /** shown above the title in place of the pass-phrase icon */
  mark?: ReactNode;
  /** rendered as is, without its own dimmed backdrop (the caller places it) */
  bare?: boolean;
  /** changes on every wrong pass-phrase: the dialog shakes */
  shake?: number;
  /** the screen ends in a key derivation: get it ready meanwhile */
  warmUp?: boolean;
  footer?: ReactNode;
  children?: ReactNode;
}

export default function PassPhraseDialog({ title, intro, status, statusError, step, onBack, busy = false, mark, bare = false, shake = 0, warmUp = false, footer, children }: PassPhraseDialogProps) {
  const box = useRef<HTMLDivElement>(null);
  // Back and Escape go where its Back button does (not while that is disabled); Tab stays in it
  useBackCloses(onBack, busy, box);
  useEffect(() => { if (warmUp) void warmUpKeyDerivation(); }, [warmUp]);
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
    <div className="dialog pin-dialog phrase-dialog" ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title}>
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
          {mark ?? <span className="pin-dialog__chip"><PhraseIcon /></span>}
          <b>{title}</b>
        </div>
        {intro && <div className="pin-dialog__intro">{intro}</div>}
        <p className={'pin-dialog__status' + (statusError ? ' is-error' : '')} role="status">{status}</p>
      </div>
      {children}
      {footer}
    </div>
  );
  return bare ? dialog : <div className="scrim" style={{ zIndex: 80 }}>{dialog}</div>;
}

/** A pass-phrase field: hidden by default, with a button to show it; the browser doesn't offer to save it as a
 *  password (what opens the wallet stays with the user); no autocorrect, autocapitalise
 *  or spellcheck, which phones would otherwise apply to the words. */
export function PhraseInput({ value, onChange, onEnter, label, autoFocus, disabled, invalid, id }: {
  value: string;
  onChange: (v: string) => void;
  onEnter?: () => void;
  label: string;
  autoFocus?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  id?: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className={'phrase-field' + (invalid ? ' is-bad' : '')}>
      <input
        id={id}
        {...maskedInput(!visible)}
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter(); } }}
        autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
        enterKeyHint={onEnter ? 'go' : undefined}
        autoFocus={autoFocus}
        disabled={disabled}
        aria-invalid={invalid || undefined}
      />
      <button type="button" className="phrase-field__eye" onClick={() => setVisible((v) => !v)}
              aria-label={visible ? 'Hide' : 'Show'} aria-pressed={visible} title={visible ? 'Hide' : 'Show'}>
        {visible
          ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A9.8 9.8 0 0 1 12 5c5 0 9 4.5 10 7a12.6 12.6 0 0 1-3.2 4.2M6.2 6.2C3.9 7.6 2.5 9.8 2 12c1 2.5 5 7 10 7a9.6 9.6 0 0 0 4.3-1" /></svg>
          : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M2 12c1-2.5 5-7 10-7s9 4.5 10 7c-1 2.5-5 7-10 7S3 14.5 2 12z" /><circle cx="12" cy="12" r="3" /></svg>}
      </button>
    </div>
  );
}
