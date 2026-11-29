// components/passphrase/PassPhraseEntry.tsx — type a pass-phrase the wallet already has (the lock screen,
// a backup being restored). What was typed stays after a wrong try, so a typo can be fixed.
import React, { useState, type ReactNode } from 'react';
import PassPhraseDialog, { PhraseInput } from './PassPhraseDialog';

export default function PassPhraseEntry({ title, intro, status, statusError, step, onBack, busy = false, mark, bare, shake, footer, submitLabel = 'Continue', onSubmit }: {
  title: string;
  intro?: ReactNode;
  status?: ReactNode;
  statusError?: boolean;
  step?: string;
  onBack?: () => void;
  busy?: boolean;
  mark?: ReactNode;
  bare?: boolean;
  shake?: number;
  footer?: ReactNode;
  submitLabel?: string;
  onSubmit: (phrase: string) => void;
}) {
  const [phrase, setPhrase] = useState('');
  const ready = !busy && phrase.trim().length > 0;
  const submit = () => { if (ready) onSubmit(phrase); };
  return (
    <PassPhraseDialog title={title} intro={intro} status={status} statusError={statusError} step={step} onBack={onBack}
                      busy={busy} mark={mark} bare={bare} shake={shake} footer={footer} warmUp>
      <PhraseInput value={phrase} onChange={setPhrase} onEnter={submit} label="Pass-phrase" autoFocus disabled={busy} invalid={statusError} />
      <button className="btn btn--p phrase-submit" disabled={!ready} onClick={submit}>{submitLabel}</button>
    </PassPhraseDialog>
  );
}
