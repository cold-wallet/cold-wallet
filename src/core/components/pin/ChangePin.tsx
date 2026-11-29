// components/pin/ChangePin.tsx — Settings → Change PIN, in the same compact dialog as every other
// PIN screen: current PIN first (step 1 of 3), then the new one twice (PinSetup). The wallet is
// locked with the new PIN only after it is confirmed; Back on any step returns to Settings unchanged.
import React, { useEffect, useRef, useState } from 'react';
import Props from '../Props';
import PinDialog, { BROWSER_PIN_ERROR, NEWER_VERSION_PIN_ERROR } from './PinDialog';
import RepairPin from '../passphrase/RepairPin';
import { DeviceKeyMissingError } from '../../services/KeyVault';
import { NewerFormatError } from '../../services/PinVault';
import PinSetup from './PinSetup';
import type { PinCheck } from '../../services/UserDataService';
import { PIN_MIN } from './PinPad';

export default function ChangePin({ props }: { props: Props }) {
  const hasPin = props.userDataHolder.pinCodeEncrypted;
  const [verified, setVerified] = useState(!hasPin);
  // what checking the current PIN gave (a wallet with a pass-phrase needs it to change the PIN)
  const check = useRef<PinCheck | null>(null);
  const [entry, setEntry] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  const [checking, setChecking] = useState(false);
  const [failed, setFailed] = useState<'browser' | 'newer' | 'device' | null>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const back = () => props.setPinCodeSettingsRequested(false);
  const title = hasPin ? 'Change PIN' : 'Set a PIN';

  async function checkCurrent() {
    if (checking || !entry || entry.length < PIN_MIN) return;
    setChecking(true);
    let ok = false, error: 'browser' | 'newer' | 'device' | null = null;
    try {
      check.current = await props.verifyPin(entry);
      ok = !!check.current;
    } catch (e) {
      error = e instanceof NewerFormatError ? 'newer' : e instanceof DeviceKeyMissingError ? 'device' : 'browser';
    }
    if (!mounted.current) return;
    setChecking(false);
    setEntry(null);
    if (ok) setVerified(true);
    else if (error) setFailed(error);
    else setWrong(true);
  }

  async function save(pin: string) {
    await props.setWalletPin(pin, check.current);
    // Settings then says what this means for older backups (a pass-phrase opens those: they stay as they are)
    if (hasPin && !props.passPhraseInfo) props.setPinChanged(true);
    props.setPinCodeSettingsRequested(false);
  }

  // The PIN no longer opens the wallet in this browser: the pass-phrase stands in for it, and the PIN
  // chosen after it is the new PIN.
  if (failed === 'device') {
    return <RepairPin props={props} title={title} onBack={back} onDone={back} />;
  }

  if (!verified) {
    return (
      <PinDialog
        title={title}
        step="Step 1 of 3"
        onBack={back}
        busy={checking}
        status={checking ? 'Checking…' : wrong ? 'Wrong PIN. Try again.' : failed === 'newer' ? NEWER_VERSION_PIN_ERROR : failed ? BROWSER_PIN_ERROR : 'Enter your current PIN.'}
        statusError={(wrong || !!failed) && !checking}
        pin={entry}
        setPin={(v) => { setEntry(v); if (v) { setWrong(false); setFailed(null); } }}
        onAccept={checkCurrent}
      />
    );
  }
  return <PinSetup title={title} onBack={back} onDone={save} stepOffset={hasPin ? 1 : 0} hasPassPhrase={!!props.passPhraseInfo} />;
}
