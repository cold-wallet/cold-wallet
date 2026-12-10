// components/passphrase/PassPhraseEntry.tsx — type a pass-phrase the wallet already has (the lock screen,
// a backup being restored). A generated one is asked for word by word, the way it was written down;
// one's own (or one whose kind isn't known) in a single field. Either can be switched to the other:
// both give the same pass-phrase. What was typed stays after a wrong try, so a typo can be fixed.
import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import PassPhraseDialog, { PhraseInput } from './PassPhraseDialog';
import WordGridInput from './WordGridInput';
import type { PassPhraseKind } from '../../services/KeyVault';

export default function PassPhraseEntry({ title, intro, status, statusError, step, onBack, busy = false, mark, bare, shake, footer, submitLabel = 'Continue', onSubmit, kind = null, onEdit, onTyped }: {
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
  /** how the pass-phrase was made, when known: generated words are asked for word by word */
  kind?: PassPhraseKind | null;
  /** what was typed changed (the caller clears its "wrong" message) */
  onEdit?: () => void;
  /** told whether anything is typed (in the field shown): something a reload would take away */
  onTyped?: (typed: boolean) => void;
}) {
  const [byWord, setByWord] = useState(kind === 'generated');
  // the kind may become known after this opened: follow it until the user picks a way themself
  const picked = useRef(false);
  useEffect(() => { if (!picked.current) setByWord(kind === 'generated'); }, [kind]);
  const [phrase, setPhrase] = useState('');
  // the words' fields start empty each time they are shown; the line keeps its text behind them
  const [wordsTyped, setWordsTyped] = useState(false);
  const typed = wordsTyped || phrase.length > 0;
  useEffect(() => { onTyped?.(typed); }, [typed, onTyped]);
  useEffect(() => { if (!byWord) setWordsTyped(false); }, [byWord]);
  const ready = !busy && phrase.trim().length > 0;
  const submit = () => { if (ready) onSubmit(phrase); };
  const switcher = kind === 'generated' && (
    <button type="button" className="pin-reset phrase-switch" disabled={busy} onClick={() => { picked.current = true; setByWord((v) => !v); }}>
      {byWord ? 'Type it as one line instead' : 'Enter it word by word'}
    </button>
  );
  return (
    <PassPhraseDialog title={title} intro={intro} status={status} statusError={statusError} step={step} onBack={onBack}
                      busy={busy} mark={mark} bare={bare} shake={shake} warmUp
                      footer={<>{switcher}{footer}</>}>
      {byWord ? (
        <WordGridInput onSubmit={onSubmit} busy={busy} submitLabel={submitLabel} invalid={statusError} onEdit={(t) => { setWordsTyped(t); onEdit?.(); }} />
      ) : (<>
        <PhraseInput value={phrase} onChange={(v) => { setPhrase(v); onEdit?.(); }} onEnter={submit} label="Pass-phrase" autoFocus disabled={busy} invalid={statusError} />
        <button className="btn btn--p phrase-submit" disabled={!ready} onClick={submit}>{submitLabel}</button>
      </>)}
    </PassPhraseDialog>
  );
}
