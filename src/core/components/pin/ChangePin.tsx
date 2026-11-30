// components/pin/ChangePin.tsx — Settings → Change PIN, in the same compact dialog as every other
// PIN screen: current PIN first (step 1 of 3), then the new one twice (PinSetup). The wallet is
// locked with the new PIN only after it is confirmed; Back on any step returns to Settings unchanged.
import React, { useEffect, useRef, useState } from 'react';
import Props from '../Props';
import PinDialog, { BROWSER_PIN_ERROR, NEWER_VERSION_PIN_ERROR } from './PinDialog';
import { NewerFormatError } from '../../services/PinVault';
import PinSetup from './PinSetup';
import type { PinCheck } from '../../services/UserDataService';
import { PIN_MIN } from './PinPad';
import usePasskeyInstead from '../passkey/usePasskeyInstead';

export default function ChangePin({ props }: { props: Props }) {
  const hasPin = props.userDataHolder.pinCodeEncrypted;
  const [verified, setVerified] = useState(!hasPin);
  // what checking the current PIN gave (a wallet with a pass-phrase needs it to change the PIN)
  const check = useRef<PinCheck | null>(null);
  const [entry, setEntry] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  const [checking, setChecking] = useState(false);
  const [failed, setFailed] = useState<'browser' | 'newer' | null>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const back = () => props.setPinCodeSettingsRequested(false);
  const title = hasPin ? 'Change PIN' : 'Set a PIN';
  const instead = usePasskeyInstead(props, (c) => { check.current = c; setVerified(true); }, checking);

  async function checkCurrent() {
    if (checking || !entry || entry.length < PIN_MIN) return;
    setChecking(true);
    instead.clear();
    let ok = false, error: 'browser' | 'newer' | null = null;
    try {
      check.current = await props.verifyPin(entry);
      ok = !!check.current;
    } catch (e) {
      error = e instanceof NewerFormatError ? 'newer' : 'browser'; // the PIN unusable here: the wallet has locked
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

  if (!verified) {
    return (
      <PinDialog
        title={title}
        step="Step 1 of 3"
        onBack={back}
        busy={checking || instead.busy}
        status={checking ? 'Checking…' : instead.status ?? (wrong ? 'Wrong PIN. Try again.' : failed === 'newer' ? NEWER_VERSION_PIN_ERROR : failed ? BROWSER_PIN_ERROR : 'Enter your current PIN.')}
        statusError={(instead.status ? instead.statusError : wrong || !!failed) && !checking}
        pin={entry}
        setPin={(v) => { setEntry(v); if (v) { setWrong(false); setFailed(null); instead.clear(); } }}
        onAccept={checkCurrent}
        footer={instead.link}
      />
    );
  }
  return <PinSetup title={title} onBack={back} onDone={save} stepOffset={hasPin ? 1 : 0} hasPassPhrase={!!props.passPhraseInfo} demo={props.demoPage} />;
}
