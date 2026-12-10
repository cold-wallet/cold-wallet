// components/passphrase/WordGridInput.tsx — a generated pass-phrase typed word by word, one numbered field
// per word, the way it was written down. Space or Enter goes on to the next word, Backspace in an empty
// field goes back. Only the letters a–z are taken (the words are made of nothing else; capitals become
// small letters). Pasting the whole phrase fills the fields in order, also from a numbered list. A word
// that isn't one of the words pass-phrases are made of is pointed out, so a typo shows where it is.
// The words are hidden except in the field being typed in, unless shown with the button.
import React, { useEffect, useRef, useState } from 'react';
import { GENERATED_WORDS, hasForeignLetters, loadGeneratedWordSet } from '../../services/passPhrase';

/** Hidden with CSS where the browser can (no password manager or "save password" prompts); as a
 *  password field elsewhere. */
const cssMasking = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('-webkit-text-security', 'disc');

const lettersOf = (text: string) => text.toLowerCase().split(/[^a-z]+/u).filter(Boolean);

export default function WordGridInput({ count = GENERATED_WORDS, onSubmit, busy = false, submitLabel = 'Continue', invalid = false, autoFocus = true, onEdit }: {
  count?: number;
  /** the words, joined by single spaces */
  onSubmit: (phrase: string) => void;
  busy?: boolean;
  submitLabel?: string;
  /** the last try was wrong: the fields are marked */
  invalid?: boolean;
  autoFocus?: boolean;
  /** a word changed (the caller clears its "wrong" message); `typed`: any field has something in it */
  onEdit?: (typed: boolean) => void;
}) {
  const [words, setWords] = useState<string[]>(() => Array.from({ length: count }, () => ''));
  const [focused, setFocused] = useState<number | null>(null);
  const [visible, setVisible] = useState(false);
  const [known, setKnown] = useState<Set<string> | null>(null);
  // the last thing typed had letters of another keyboard layout, which were left out
  const [foreign, setForeign] = useState(false);
  const fields = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    let live = true;
    loadGeneratedWordSet().then((set) => { if (live) setKnown(set); }, () => undefined);
    return () => { live = false; };
  }, []);
  useEffect(() => { if (autoFocus) fields.current[0]?.focus(); }, [autoFocus]);

  const focus = (i: number) => fields.current[Math.max(0, Math.min(count - 1, i))]?.focus();

  function update(next: string[]) {
    setWords(next);
    onEdit?.(next.some(Boolean));
  }

  /** Put `parts` into the fields from `from` on, then go to the first empty field after them. */
  function spread(from: number, parts: string[]) {
    const next = [...words];
    parts.slice(0, count - from).forEach((w, k) => { next[from + k] = w; });
    update(next);
    const after = next.findIndex((w, k) => k >= from + parts.length && !w);
    focus(after === -1 ? Math.min(from + parts.length, count - 1) : after);
  }

  function change(i: number, raw: string) {
    setForeign(hasForeignLetters(raw));
    // typed: words are split at spaces only, and anything but letters is dropped (a digit typed
    // into a word doesn't split it); pasted text goes through `paste`
    const parts = raw.toLowerCase().split(/\s+/u).map((p) => p.replace(/[^a-z]/gu, '')).filter(Boolean);
    if (parts.length > 1) { spread(i, parts); return; } // "word word": typed on a phone, or pasted
    const next = [...words];
    next[i] = parts[0] ?? '';
    update(next);
    // a space typed on a phone keyboard (no key event for it there): on to the next word
    if (parts.length === 1 && /\s$/u.test(raw) && i < count - 1) focus(i + 1);
  }

  const complete = words.every(Boolean);
  const unknown = known ? words.map((w, i) => !!w && !known.has(w) && i !== focused) : words.map(() => false);
  const firstUnknown = unknown.indexOf(true);
  const ready = complete && !busy && firstUnknown === -1;
  const submit = () => { if (ready) onSubmit(words.join(' ')); };

  function keyDown(i: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (e.key === 'Enter' && complete) { submit(); return; }
      if (words[i] && i < count - 1) focus(i + 1);
    } else if (e.key === 'Backspace' && !words[i] && i > 0) {
      e.preventDefault();
      focus(i - 1);
    }
  }

  function paste(i: number, e: React.ClipboardEvent<HTMLInputElement>) {
    const parts = lettersOf(e.clipboardData.getData('text'));
    if (parts.length < 2) return; // one word: pasted as usual
    e.preventDefault();
    spread(parts.length >= count ? 0 : i, parts);
    // don't leave the pass-phrase on the clipboard (where the browser allows it)
    try { void navigator.clipboard?.writeText('').catch(() => undefined); } catch { /* not allowed */ }
  }

  return (
    <div className="phrase-grid-wrap">
      <ol className="phrase-grid" aria-label="Pass-phrase, word by word">
        {words.map((w, i) => (
          <li key={i} className={(unknown[i] || (invalid && w) ? 'is-bad' : '')}>
            <span className="phrase-grid__n" aria-hidden="true">{i + 1}</span>
            <input
              ref={(el) => { fields.current[i] = el; }}
              type={!visible && focused !== i && !cssMasking ? 'password' : 'text'}
              className={!visible && focused !== i ? 'is-masked' : ''}
              aria-label={`Word ${i + 1}`}
              value={w}
              onChange={(e) => change(i, e.target.value)}
              onKeyDown={(e) => keyDown(i, e)}
              onPaste={(e) => paste(i, e)}
              onFocus={() => setFocused(i)}
              onBlur={() => setFocused((f) => (f === i ? null : f))}
              autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
              enterKeyHint={i === count - 1 ? 'go' : 'next'}
              disabled={busy}
              aria-invalid={unknown[i] || undefined}
            />
          </li>
        ))}
      </ol>
      <div className="phrase-row">
        <p className={'phrase-grid__hint' + (firstUnknown !== -1 || foreign ? ' is-error' : '')} aria-live="polite">
          {foreign ? 'The words use English letters a–z: switch the keyboard to English.'
            : firstUnknown !== -1 ? `Word ${firstUnknown + 1} isn't one of the pass-phrase words. Check what you wrote down.` : ''}
        </p>
        <button type="button" className="pin-reset" onClick={() => setVisible((v) => !v)} aria-pressed={visible}>
          {visible ? 'Hide words' : 'Show words'}
        </button>
      </div>
      <button className="btn btn--p phrase-submit" disabled={!ready} onClick={submit}>{submitLabel}</button>
    </div>
  );
}
