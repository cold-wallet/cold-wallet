// components/passkey/PasskeySettings.tsx — Settings → Passkeys: unlock with Face ID, Touch ID, Windows
// Hello, a fingerprint or a security key instead of typing the PIN. The list of the wallet's passkeys,
// each removable; adding one: current PIN (or another passkey) → make the passkey → done. The PIN and
// the pass-phrase keep working. Only a wallet with a pass-phrase can have a passkey: the pass-phrase is
// the way back in when a passkey is lost.
import React, { useEffect, useRef, useState } from 'react';
import Props from '../Props';
import PinDialog, { BROWSER_PIN_ERROR, NEWER_VERSION_PIN_ERROR } from '../pin/PinDialog';
import { PIN_MIN } from '../pin/PinPad';
import { NewerFormatError } from '../../services/PinVault';
import type { PinCheck } from '../../services/UserDataService';
import type { PasskeyInfo } from '../../services/KeyVault';
import PassPhraseDialog from '../passphrase/PassPhraseDialog';
import { formatPhraseDate } from '../passphrase/passPhraseText';
import { PasskeyIcon } from './PasskeyIcon';
import { PASSKEY_WAITING, passkeyErrorText } from './passkeyText';
import { forgetPasskey, PasskeyCancelledError, PasskeyNeedsUseError, type PasskeyCandidate } from '../../services/passkey';
import usePasskeyInstead from './usePasskeyInstead';

type Step = 'about' | 'pin' | 'create' | 'done' | 'remove';

export default function PasskeySettings({ props }: { props: Props }) {
  const close = () => props.setPasskeySettingsRequested(false);
  const [step, setStep] = useState<Step>('about');
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const info = props.passPhraseInfo;
  const passkeys = info?.passkeys ?? [];

  // current PIN (or a passkey the wallet has)
  const check = useRef<PinCheck | null>(null);
  const [pin, setPin] = useState<string | null>(null);
  const [pinBusy, setPinBusy] = useState(false);
  const [pinWrong, setPinWrong] = useState(0);
  const [pinFailed, setPinFailed] = useState<'wrong' | 'browser' | 'newer' | null>(null);
  const checked = (c: PinCheck) => { check.current = c; setCreateStatus(null); setStep('create'); };
  const instead = usePasskeyInstead(props, checked, pinBusy);
  async function checkPin() {
    if (pinBusy || !pin || pin.length < PIN_MIN) return;
    setPinBusy(true);
    instead.clear();
    let c: PinCheck | null = null, error: 'browser' | 'newer' | null = null;
    try {
      c = await props.verifyPin(pin);
    } catch (e) {
      error = e instanceof NewerFormatError ? 'newer' : 'browser'; // the PIN unusable here: the wallet has locked
    }
    if (!mounted.current) return;
    setPinBusy(false);
    setPin(null);
    if (c) { checked(c); return; }
    setPinFailed(error ?? 'wrong');
    if (!error) setPinWrong((n) => n + 1);
  }

  // making the passkey: must start right from the click (the browser makes one only then)
  const [creating, setCreating] = useState(false);
  const [createStatus, setCreateStatus] = useState<{ text: string; error: boolean } | null>(null);
  // made, but this browser gives its secret only when it is used: once more, from another click
  const pending = useRef<PasskeyCandidate | null>(null);
  const [needsUse, setNeedsUse] = useState(false);
  async function create() {
    if (creating || !check.current) return;
    setCreating(true);
    setCreateStatus({ text: PASSKEY_WAITING, error: false });
    try {
      await (pending.current ? props.addPasskey(check.current, pending.current) : props.addPasskey(check.current));
      pending.current = null;
      if (mounted.current) setStep('done');
    } catch (e) {
      if (e instanceof PasskeyNeedsUseError) {
        pending.current = e.pending;
        if (mounted.current) {
          setNeedsUse(true);
          setCreateStatus({ text: 'One more step: use the new passkey once, so it can unlock the wallet.', error: false });
        }
      } else {
        // the passkey made a moment ago is kept only for another try at using it (a cancelled prompt);
        // after anything else it was let go, or can't open the wallet: the next try makes a new one
        if (pending.current && !(e instanceof PasskeyCancelledError)) {
          forgetPasskey(pending.current.cred);
          pending.current = null;
          if (mounted.current) setNeedsUse(false);
        }
        if (mounted.current) setCreateStatus({ text: passkeyErrorText(e, 'go back and keep using the PIN', true), error: true });
      }
    } finally {
      if (mounted.current) setCreating(false);
    }
  }
  /** Leave adding: a passkey made but not used is let go. */
  function leaveCreate() {
    if (pending.current) forgetPasskey(pending.current.cred);
    pending.current = null;
    setNeedsUse(false);
    check.current = null;
    setStep('about');
  }
  useEffect(() => () => { if (pending.current) forgetPasskey(pending.current.cred); }, []);

  // removing one
  const [removing, setRemoving] = useState<PasskeyInfo | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeFailed, setRemoveFailed] = useState(false);
  async function remove() {
    if (!removing || removeBusy) return;
    setRemoveBusy(true);
    setRemoveFailed(false);
    try {
      await props.removePasskey(removing.cred);
      if (mounted.current) { setRemoving(null); setStep('about'); }
    } catch {
      if (mounted.current) setRemoveFailed(true);
    } finally {
      if (mounted.current) setRemoveBusy(false);
    }
  }

  if (step === 'pin') {
    return (
      <PinDialog
        title="Add a passkey"
        step="Step 1 of 2"
        onBack={() => setStep('about')}
        busy={pinBusy || instead.busy}
        shake={pinWrong}
        status={pinBusy ? 'Checking…' : instead.status ?? (pinFailed === 'wrong' ? 'Wrong PIN. Try again.' : pinFailed === 'newer' ? NEWER_VERSION_PIN_ERROR
          : pinFailed ? BROWSER_PIN_ERROR : 'Enter your current PIN.')}
        statusError={(instead.status ? instead.statusError : !!pinFailed) && !pinBusy}
        pin={pin}
        setPin={(v) => { setPin(v); if (v) { setPinFailed(null); instead.clear(); } }}
        onAccept={checkPin}
        footer={instead.link}
      />
    );
  }

  if (step === 'create') {
    return (
      <PassPhraseDialog
        title="Add a passkey"
        step="Step 2 of 2"
        mark={<span className="pin-dialog__chip"><PasskeyIcon /></span>}
        onBack={leaveCreate}
        busy={creating}
        intro={<>
          <p>Your device asks for Face ID, Touch ID, a fingerprint or its screen lock, and keeps the passkey in its password manager (for example iCloud Keychain or Google Password Manager).</p>
          <p>The passkey works only on this site. Keep your pass-phrase: it opens the wallet if the passkey is lost (also if it is removed from the password manager).</p>
        </>}
        status={createStatus?.text}
        statusError={!!createStatus?.error && !creating}
      >
        <div className="dialog__actions passkey-go">
          <button className="btn btn--p" disabled={creating} onClick={() => { void create(); }}>
            <PasskeyIcon />{needsUse ? 'Use the new passkey' : 'Create passkey'}
          </button>
        </div>
      </PassPhraseDialog>
    );
  }

  if (step === 'done') {
    return (
      <PassPhraseDialog
        title="Passkey added"
        mark={<span className="pin-dialog__chip"><PasskeyIcon /></span>}
        intro={<p>On the lock screen, choose “Unlock with a passkey”. The PIN and the pass-phrase keep working.</p>}
      >
        <div className="dialog__actions">
          <button className="btn btn--p" onClick={close}>Done</button>
        </div>
      </PassPhraseDialog>
    );
  }

  if (step === 'remove' && removing) {
    return (
      <PassPhraseDialog
        title="Remove passkey?"
        mark={<span className="pin-dialog__chip"><PasskeyIcon /></span>}
        onBack={() => { setRemoving(null); setStep('about'); }}
        busy={removeBusy}
        intro={<p>“{removing.label}”, added {formatPhraseDate(removing.at)}, will no longer unlock this wallet. Your password manager may still list it: you can delete it there.</p>}
        status={removeFailed ? "This browser couldn't save the change. Nothing was changed. Try again." : undefined}
        statusError={removeFailed}
      >
        <div className="dialog__actions">
          <button className="btn" disabled={removeBusy} onClick={() => { setRemoving(null); setStep('about'); }}>Cancel</button>
          <button className="btn btn--danger" disabled={removeBusy} onClick={() => { void remove(); }}>Remove</button>
        </div>
      </PassPhraseDialog>
    );
  }

  const canAdd = !!info && props.passkeysHere;
  return (
    <PassPhraseDialog
      title="Passkeys"
      mark={<span className="pin-dialog__chip"><PasskeyIcon /></span>}
      onBack={close}
      intro={<>
        <p>Unlock with Face ID, Touch ID, Windows Hello, a fingerprint or a security key instead of typing the PIN. The PIN and the pass-phrase keep working.</p>
        {!info && <p className="phrase-note">A passkey needs a pass-phrase first: it is how you get back in if the passkey is lost.</p>}
        {info && !props.passkeysHere && <p className="phrase-note">This browser can’t use passkeys. Open Cold Wallet in your device’s browser, such as Safari or Chrome.</p>}
      </>}
    >
      {passkeys.length > 0 && (
        <ul className="passkey-list" aria-label="Passkeys">
          {passkeys.map((p) => (
            <li key={p.cred}>
              <span className="passkey-list__name"><b>{p.label}</b><small>Added {formatPhraseDate(p.at)}</small></span>
              <button className="ghostbtn" onClick={() => { setRemoving(p); setRemoveFailed(false); setStep('remove'); }}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      <div className="dialog__actions">
        <button className="btn" onClick={close}>Close</button>
        {info
          ? <button className="btn btn--p" disabled={!canAdd} onClick={() => { setPin(null); setPinFailed(null); instead.clear(); setStep('pin'); }}>Add a passkey</button>
          : <button className="btn btn--p" onClick={() => { close(); props.setPassPhraseSettingsRequested(true); }}>Set a pass-phrase</button>}
      </div>
    </PassPhraseDialog>
  );
}
