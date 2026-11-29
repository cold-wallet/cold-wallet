// components/passphrase/RepairPin.tsx — the wallet is open, but its PIN no longer opens it in this
// browser (the browser's key for it is gone, e.g. part of the site's data was cleared). The pass-phrase
// stands in for the PIN, then a PIN for this device is chosen, and the PIN works here again.
//
// Only the pass-phrase can do this: being in front of the open wallet is not enough, or anyone who
// found it open could clear that key on purpose and set a PIN and pass-phrase of their own. Without the
// pass-phrase, the screen says what that means and nothing changes.
import React, { useEffect, useRef, useState } from 'react';
import Props from '../Props';
import PinSetup from '../pin/PinSetup';
import { NEWER_VERSION_PIN_ERROR } from '../pin/PinDialog';
import PassPhraseEntry from './PassPhraseEntry';
import { BROWSER_PHRASE_ERROR } from './passPhraseText';
import { NewerFormatError } from '../../services/PinVault';
import type { PinCheck } from '../../services/UserDataService';

type Step = 'phrase' | 'pin' | 'forgot';

export default function RepairPin({ props, title, onBack, onDone }: {
  props: Props;
  title: string;
  /** leaves without changing anything */
  onBack: () => void;
  /** the PIN works here again; `check` is the pass-phrase's, for a step that follows */
  onDone: (check: PinCheck) => void;
}) {
  const { verifyPassPhrase, setWalletPin, passPhraseInfo } = props;
  const [step, setStep] = useState<Step>('phrase');
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState(0);
  const [error, setError] = useState<'wrong' | 'browser' | 'newer' | null>(null);
  const check = useRef<PinCheck | null>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  async function confirm(phrase: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    let result: PinCheck | null = null, failed: 'browser' | 'newer' | null = null;
    try {
      result = await verifyPassPhrase(phrase);
    } catch (e) {
      failed = e instanceof NewerFormatError ? 'newer' : 'browser';
    }
    if (!mounted.current) return;
    setBusy(false);
    if (result) { check.current = result; setStep('pin'); return; }
    if (failed) { setError(failed); return; }
    setError('wrong');
    setWrong((n) => n + 1);
  }

  async function choosePin(pin: string) {
    const proof = check.current;
    if (!proof) return;
    await setWalletPin(pin, proof); // rejects: PinSetup says nothing was saved
    if (mounted.current) onDone(proof);
  }

  if (step === 'pin') {
    return <PinSetup title={title} hasPassPhrase stepOffset={1}
                     intro="The pass-phrase was right. Choose the PIN that unlocks this wallet on this device (it may be the one you had)."
                     onBack={() => { check.current = null; setStep('phrase'); }}
                     onDone={choosePin} />;
  }

  if (step === 'forgot') {
    return (
      <div className="scrim" style={{ zIndex: 80 }}>
        <div className="dialog pin-dialog pin-reset-confirm" role="alertdialog" aria-labelledby="pin-repair-forgot">
          <h3 id="pin-repair-forgot">Without the pass-phrase</h3>
          <p className="data-desc">
            {"The PIN can't be put right in this browser without the pass-phrase. While this page stays open, "
              + "you can still see your holdings and settings: write down what you need. Once the page is closed or "
              + "reloaded, this wallet can't be opened here. A backup token opens only with the pass-phrase it was made with."}
          </p>
          <div className="dialog__actions">
            <button className="btn" onClick={() => setStep('phrase')}>Back</button>
            <button className="btn btn--p" onClick={onBack}>Close</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <PassPhraseEntry
      title={title}
      step="Step 1 of 3"
      onBack={onBack}
      kind={passPhraseInfo?.phraseKind ?? null}
      intro="This browser no longer has the key that lets your PIN open this wallet. Confirm with your pass-phrase, then choose a PIN for this device. If you close or reload the page first, you'll need the pass-phrase to unlock."
      busy={busy}
      shake={wrong}
      status={busy ? 'Checking…'
        : error === 'wrong' ? 'Wrong pass-phrase. Try again.'
        : error === 'newer' ? NEWER_VERSION_PIN_ERROR
        : error === 'browser' ? BROWSER_PHRASE_ERROR : undefined}
      statusError={!!error && !busy}
      submitLabel="Continue"
      onEdit={() => setError(null)}
      onSubmit={(p) => { void confirm(p); }}
      footer={<button className="pin-reset" disabled={busy} onClick={() => setStep('forgot')}>Forgot the pass-phrase?</button>}
    />
  );
}
