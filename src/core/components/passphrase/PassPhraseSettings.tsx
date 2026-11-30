// components/passphrase/PassPhraseSettings.tsx — Settings → Pass-phrase: set one, or change it. Once set it
// can be changed but not removed. Steps: what it is → current PIN → the new pass-phrase (six generated
// words to write down, or one's own) → check it (three of the words, or the own one typed again) →
// saved, with an offer to export a new backup. Back on any step before saving leaves nothing changed.
import React, { useEffect, useRef, useState } from 'react';
import Props from '../Props';
import PinDialog, { BROWSER_PIN_ERROR, NEWER_VERSION_PIN_ERROR } from '../pin/PinDialog';
import { PIN_MIN } from '../pin/PinPad';
import { NewerFormatError } from '../../services/PinVault';
import type { PinCheck } from '../../services/UserDataService';
import type { PassPhraseKind } from '../../services/KeyVault';
import {
  checkOwnPassPhrase, generatePassPhrase, GENERATED_WORDS, hasForeignLetters, MAX_LENGTH, MAX_OWN_WORDS, MIN_OWN_LENGTH, normalizePassPhrase, randomIndex,
  type OwnPassPhraseCheck,
} from '../../services/passPhrase';
import PassPhraseDialog, { PhraseInput } from './PassPhraseDialog';
import { formatPhraseDate } from './passPhraseText';
import usePasskeyInstead from '../passkey/usePasskeyInstead';

type Step = 'about' | 'pin' | 'words' | 'verify' | 'own' | 'own-repeat' | 'done';

/** Three different word positions (0-based, in order) to check the written-down words with. */
function pickPositions(): number[] {
  const all = Array.from({ length: GENERATED_WORDS }, (_, i) => i);
  const picked: number[] = [];
  while (picked.length < 3) picked.push(all.splice(randomIndex(all.length), 1)[0]);
  return picked.sort((a, b) => a - b);
}

function ownHint(own: string, check: OwnPassPhraseCheck | null): { text: string; error?: boolean } {
  if (!own) return { text: `At least ${MIN_OWN_LENGTH} characters, at most ${MAX_OWN_WORDS} words. A few unrelated words work well.` };
  if (!check) return { text: 'Checking…' };
  if (check.ok) return { text: 'Strong enough.' };
  switch (check.reason) {
    case 'too-many-words': return { text: `Use at most ${MAX_OWN_WORDS} words.`, error: true };
    case 'short': return { text: `Use at least ${MIN_OWN_LENGTH} characters.`, error: true };
    case 'long': return { text: `Use at most ${MAX_LENGTH} characters.`, error: true };
    case 'unavailable': return { text: "This browser couldn't load the strength check (it may be offline). Try again, or use the generated words.", error: true };
    default: return { text: check.warning ? `Too easy to guess. ${check.warning}` : 'Too easy to guess. Add more unrelated words.', error: true };
  }
}

export default function PassPhraseSettings({ props }: { props: Props }) {
  const [changing] = useState(!!props.passPhraseInfo); // fixed: after saving, the wallet has one either way
  const title = changing ? 'Change pass-phrase' : 'Set a pass-phrase';
  const close = () => props.setPassPhraseSettingsRequested(false);
  const [step, setStep] = useState<Step>('about');
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  // current PIN
  const check = useRef<PinCheck | null>(null);
  const [pin, setPin] = useState<string | null>(null);
  const [pinBusy, setPinBusy] = useState(false);
  const [pinWrong, setPinWrong] = useState(false);
  const [pinFailed, setPinFailed] = useState<'browser' | 'newer' | null>(null);
  const instead = usePasskeyInstead(props, (c) => { check.current = c; showWords(); }, pinBusy);
  async function checkPin() {
    if (pinBusy || !pin || pin.length < PIN_MIN) return;
    setPinBusy(true);
    instead.clear();
    let error: 'browser' | 'newer' | null = null;
    try {
      check.current = await props.verifyPin(pin);
    } catch (e) {
      check.current = null;
      error = e instanceof NewerFormatError ? 'newer' : 'browser'; // the PIN unusable here: the wallet has locked
    }
    if (!mounted.current) return;
    setPinBusy(false);
    setPin(null);
    setPinFailed(error);
    setPinWrong(!check.current && !error);
    if (check.current) showWords();
  }

  // generated words
  const [words, setWords] = useState<string[] | null>(null);
  const [wordsFailed, setWordsFailed] = useState(false);
  const [positions, setPositions] = useState<number[]>(pickPositions);
  const [answers, setAnswers] = useState(['', '', '']);
  const [mismatch, setMismatch] = useState(false);
  // the words stay blurred until tapped, so nobody looking at the screen sees them by chance
  const [revealed, setRevealed] = useState(false);
  // letters of another keyboard layout were typed into a check field (and left out)
  const [foreignLetters, setForeignLetters] = useState(false);
  const checkFields = useRef<(HTMLInputElement | null)[]>([]);
  function newWords() {
    setWords(null);
    setWordsFailed(false);
    generatePassPhrase().then(
      (w) => { if (mounted.current) { setWords(w); setPositions(pickPositions()); setAnswers(['', '', '']); } },
      () => { if (mounted.current) setWordsFailed(true); },
    );
  }
  function showWords() {
    setStep('words');
    if (!words) newWords();
  }
  const verifyReady = answers.every((a) => a.trim());
  function verify() {
    if (!words || !verifyReady) return;
    const ok = positions.every((p, i) => normalizePassPhrase(answers[i]) === words[p]);
    if (!ok) { setMismatch(true); return; }
    void save(words.join(' '), 'generated');
  }

  // one's own
  const [own, setOwn] = useState('');
  const [repeat, setRepeat] = useState('');
  const [strength, setStrength] = useState<OwnPassPhraseCheck | null>(null);
  const [repeatWrong, setRepeatWrong] = useState(false);
  useEffect(() => {
    setStrength(null);
    if (!own) return;
    let live = true;
    const timer = window.setTimeout(() => {
      checkOwnPassPhrase(own).then((r) => { if (live) setStrength(r); }, () => { if (live) setStrength({ ok: false, reason: 'unavailable', score: 0 }); });
    }, 250);
    return () => { live = false; window.clearTimeout(timer); };
  }, [own]);
  function confirmOwn() {
    if (!repeat.trim()) return;
    if (normalizePassPhrase(repeat) !== normalizePassPhrase(own)) { setRepeatWrong(true); return; }
    void save(own, 'own');
  }

  // saving
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  async function save(phrase: string, kind: PassPhraseKind) {
    if (saving || !check.current) return;
    setSaving(true);
    setSaveFailed(false);
    try {
      await props.setPassPhrase(phrase, check.current, kind);
      if (mounted.current) setStep('done');
    } catch {
      if (mounted.current) setSaveFailed(true);
    } finally {
      if (mounted.current) setSaving(false);
    }
  }
  const saveStatus = saving ? 'Saving the pass-phrase…'
    : saveFailed ? "This browser couldn't save the pass-phrase (it may be short on memory). Nothing was changed. Try again, or use another browser."
      : null;

  if (step === 'about') {
    const info = props.passPhraseInfo;
    return (
      <PassPhraseDialog
        title="Pass-phrase"
        onBack={close}
        intro={<>
          <p>{changing
            ? `Set on ${formatPhraseDate(info?.phraseSetAt)}. Backups exported since then need it to restore.`
            : 'A pass-phrase protects your backups, and unlocks the wallet if you forget the PIN or this browser’s data is cleared.'}</p>
          <p>Day to day you still unlock with your PIN{info?.passkeys?.length ? ' or a passkey' : ''}. A pass-phrase can be changed, but not removed.</p>
          {info?.pin === 'pin' && <p className="phrase-note">This browser can’t keep a device key, so on this device the PIN alone protects the wallet. Backups still need the pass-phrase.</p>}
        </>}
      >
        <div className="dialog__actions">
          <button className="btn" onClick={close}>{changing ? 'Close' : 'Cancel'}</button>
          <button className="btn btn--p" onClick={() => setStep('pin')}>{title}</button>
        </div>
      </PassPhraseDialog>
    );
  }

  if (step === 'pin') {
    return (
      <PinDialog
        title={title}
        step="Step 1 of 3"
        onBack={() => setStep('about')}
        busy={pinBusy || instead.busy}
        status={pinBusy ? 'Checking…' : instead.status ?? (pinWrong ? 'Wrong PIN. Try again.' : pinFailed === 'newer' ? NEWER_VERSION_PIN_ERROR : pinFailed ? BROWSER_PIN_ERROR : 'Enter your current PIN.')}
        statusError={(instead.status ? instead.statusError : pinWrong || !!pinFailed) && !pinBusy}
        pin={pin}
        setPin={(v) => { setPin(v); if (v) { setPinWrong(false); setPinFailed(null); instead.clear(); } }}
        onAccept={checkPin}
        footer={instead.link}
      />
    );
  }

  if (step === 'words') {
    return (
      <PassPhraseDialog
        title="Write down your pass-phrase"
        step="Step 2 of 3"
        onBack={() => setStep('about')}
        intro={`Write these ${GENERATED_WORDS} words on paper, in this order, and keep it somewhere safe. With the words, anyone holding one of your backups can open it.`}
        status={wordsFailed ? "This browser couldn't make the words. Try again." : undefined}
        statusError={wordsFailed}
      >
        <div className={'phrase-reveal' + (revealed ? ' is-revealed' : '')}>
          <ol className="phrase-words" aria-label="Your pass-phrase" aria-busy={!words} aria-hidden={!revealed}>
            {(words ?? Array.from({ length: GENERATED_WORDS }, () => '')).map((w, i) => (
              // nothing of the words is on the page until they are revealed
              <li key={i}>{revealed && w ? w : '••••••'}</li>
            ))}
          </ol>
          {!revealed && (
            <button type="button" className="phrase-reveal__cover" onClick={() => setRevealed(true)} disabled={!words}>
              <b>Tap to reveal</b>
              <span>Make sure no one is watching your screen.</span>
            </button>
          )}
        </div>
        <div className="phrase-row">
          <button className="ghostbtn" onClick={newWords}>New words</button>
          <button className="pin-reset" onClick={() => setStep('own')}>Use my own pass-phrase</button>
        </div>
        <div className="dialog__actions">
          <button className="btn btn--p" disabled={!words || !revealed} onClick={() => { setMismatch(false); setSaveFailed(false); setStep('verify'); }}>I wrote them down</button>
        </div>
      </PassPhraseDialog>
    );
  }

  if (step === 'verify') {
    return (
      <PassPhraseDialog
        title="Check your words"
        step="Step 3 of 3"
        onBack={() => setStep('words')}
        busy={saving}
        intro={`From what you wrote down, type words ${positions.slice(0, 2).map((p) => p + 1).join(', ')} and ${positions[2] + 1}.`}
        status={saveStatus ?? (mismatch ? "These don't match. Check what you wrote down, or go back to see the words."
          : foreignLetters ? 'The words use English letters a–z: switch the keyboard to English.' : undefined)}
        statusError={(mismatch || saveFailed || foreignLetters) && !saving}
        warmUp
      >
        <div className="phrase-checks">
          {positions.map((p, i) => (
            <label key={p} className="phrase-check">
              <span>Word {p + 1}</span>
              <input
                ref={(el) => { checkFields.current[i] = el; }}
                value={answers[i]}
                onChange={(e) => {
                  // letters only, as the words are. Several words at once (a phone's suggestion or
                  // swipe typing, a paste) go into this field and the next ones; a space typed at the
                  // end goes on to the next field.
                  const typed = e.target.value;
                  setForeignLetters(hasForeignLetters(typed));
                  const parts = typed.toLowerCase().split(/\s+/u).map((p) => p.replace(/[^a-z]/gu, '')).filter(Boolean);
                  const next = [...answers];
                  if (parts.length === 0) next[i] = '';
                  parts.slice(0, positions.length - i).forEach((w, k) => { next[i + k] = w; });
                  setAnswers(next);
                  setMismatch(false);
                  const endsWithSpace = /\s$/u.test(typed) && parts.length > 0;
                  if (parts.length > 1 || endsWithSpace) {
                    const lastFilled = i + parts.length - 1;
                    checkFields.current[Math.min(endsWithSpace ? lastFilled + 1 : lastFilled, positions.length - 1)]?.focus();
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    if (i < positions.length - 1) { if (answers[i]) checkFields.current[i + 1]?.focus(); } else if (e.key === 'Enter') verify();
                  } else if (e.key === 'Backspace' && !answers[i] && i > 0) {
                    e.preventDefault();
                    checkFields.current[i - 1]?.focus();
                  }
                }}
                autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                autoFocus={i === 0} disabled={saving} aria-invalid={mismatch || undefined}
              />
            </label>
          ))}
        </div>
        <div className="dialog__actions">
          <button className="btn btn--p" disabled={!verifyReady || saving} onClick={verify}>Save pass-phrase</button>
        </div>
      </PassPhraseDialog>
    );
  }

  if (step === 'own') {
    const hint = ownHint(own, strength);
    return (
      <PassPhraseDialog
        title="Choose your pass-phrase"
        step="Step 2 of 3"
        onBack={() => setStep('words')}
        intro="Never use a crypto wallet’s recovery phrase here."
        status={hint.text}
        statusError={hint.error}
      >
        <PhraseInput value={own} onChange={setOwn} label="Pass-phrase" autoFocus invalid={hint.error}
                     onEnter={() => { if (strength?.ok) { setRepeat(''); setRepeatWrong(false); setSaveFailed(false); setStep('own-repeat'); } }} />
        <div className="phrase-meter" aria-hidden="true" data-ok={strength?.ok || undefined}>
          {[0, 1, 2, 3].map((i) => <span key={i} className={own && strength && strength.score > i ? 'on' : ''} />)}
        </div>
        <div className="phrase-row">
          <button className="pin-reset" onClick={() => setStep('words')}>Use generated words instead</button>
        </div>
        <div className="dialog__actions">
          <button className="btn btn--p" disabled={!strength?.ok}
                  onClick={() => { setRepeat(''); setRepeatWrong(false); setSaveFailed(false); setStep('own-repeat'); }}>Continue</button>
        </div>
      </PassPhraseDialog>
    );
  }

  if (step === 'own-repeat') {
    return (
      <PassPhraseDialog
        title="Type it again"
        step="Step 3 of 3"
        onBack={() => setStep('own')}
        busy={saving}
        intro="Type the same pass-phrase again to confirm it. Keep it somewhere safe: it can't be recovered."
        status={saveStatus ?? (repeatWrong ? "That doesn't match the first one." : undefined)}
        statusError={(repeatWrong || saveFailed) && !saving}
        warmUp
      >
        <PhraseInput value={repeat} onChange={(v) => { setRepeat(v); setRepeatWrong(false); }} label="Pass-phrase again"
                     autoFocus disabled={saving} invalid={repeatWrong} onEnter={confirmOwn} />
        <div className="dialog__actions">
          <button className="btn btn--p" disabled={!repeat.trim() || saving} onClick={confirmOwn}>Save pass-phrase</button>
        </div>
      </PassPhraseDialog>
    );
  }

  return (
    <PassPhraseDialog
      title={changing ? 'Pass-phrase changed' : 'Pass-phrase set'}
      intro={changing
        ? 'Backups exported before still open with the old pass-phrase, not this one. Export a new backup now.'
        : 'Backups exported before today are protected by the PIN alone. Export a new backup now: it opens with the pass-phrase.'}
    >
      <div className="dialog__actions">
        <button className="btn" onClick={close}>Done</button>
        <button className="btn btn--p" onClick={() => { close(); props.setImportOrExportSettingRequested('export'); }}>Export backup</button>
      </div>
      {/* the first pass-phrase lets the wallet have a passkey: often what the user came for */}
      {!changing && props.passkeysHere && !props.isDemoMode && (
        <button className="pin-reset" onClick={() => { close(); props.setPasskeySettingsRequested(true); }}>
          Add a passkey (Face ID, fingerprint) next
        </button>
      )}
    </PassPhraseDialog>
  );
}
