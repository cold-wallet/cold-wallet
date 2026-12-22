// components/passkey/PasskeySettings.tsx — Settings → Passkeys: unlock with Face ID, Touch ID, Windows
// Hello, a fingerprint or a security key instead of typing the PIN. The list of the wallet's passkeys,
// each removable unless it is the only way in left; adding one: confirm the wallet (another passkey,
// the PIN or the pass-phrase) → make the passkey → "Passkey added", whose Done closes Settings. Whatever
// else the wallet opens with keeps working. No pass-phrase is needed for it; without one, a note says
// what it is good for.
import React, { useEffect, useId, useRef, useState } from 'react';
import { CautionNote } from '../pin/PinDialog';
import type { SettingsProps } from '../dialogs/settingsNav';
import type { ConfirmWalletProps } from './ConfirmWallet';

export type PasskeySettingsProps = ConfirmWalletProps
  & Pick<SettingsProps, 'addPasskey' | 'removePasskey' | 'closeSettings' | 'setPasskeySettingsRequested'>;
import type { PinCheck } from '../../services/UserDataService';
import type { PasskeyInfo } from '../../services/KeyVault';
import { passkeysKeptHere } from '../../services/passkey';
import PassPhraseDialog from '../passphrase/PassPhraseDialog';
import { formatPhraseDate } from '../passphrase/passPhraseText';
import NewPasskeyCard from './NewPasskeyCard';
import { PasskeyMark } from './PasskeyIcon';
import { PASSKEY_WAITING, PASSKEY_WRONG, newPasskeyText, otherPasskeyPlaces, passkeyBrowsers, passkeyErrorText, passkeyWays } from './passkeyText';
import useNewPasskey from './useNewPasskey';
import ConfirmWallet from './ConfirmWallet';
import { confirmWays } from './walletWays';

/** Said where this device already keeps one of the wallet's passkeys. */
const ANOTHER_PLACE = 'This device already has a passkey for this wallet.';

type Step = 'about' | 'confirm' | 'create' | 'added' | 'remove';

export default function PasskeySettings({ props }: { props: PasskeySettingsProps }) {
  const close = () => props.setPasskeySettingsRequested(false);
  const [step, setStep] = useState<Step>('about');
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const info = props.vaultInfo;
  const passkeys = info?.passkeys ?? [];
  const ways = confirmWays(props);
  const hasPhrase = !!info?.hasPassPhrase;
  // the wallet's passkeys this device keeps itself (as last seen here): another one in the same
  // password manager would be refused, so another is for somewhere else
  const keptHere = new Set(passkeysKeptHere(passkeys.map((p) => p.cred)));
  const oneHere = props.passkeysHere && keptHere.size > 0;
  // the wallet as it was when adding started: the PIN (and with it the fallback text) may go meanwhile
  const fallback = ways.pin ? 'go back and keep using the PIN' : 'go back and try again later';

  // confirming the wallet, then making the passkey (it must start right from the click)
  const check = useRef<PinCheck | null>(null);
  const passkey = useNewPasskey(
    (pending) => (!check.current ? Promise.resolve(false) : pending ? props.addPasskey(check.current, pending) : props.addPasskey(check.current)),
    { fallback, changed: 'The wallet changed meanwhile. Nothing was added. Go back and try again.', onDone: () => { check.current = null; setStep('added'); } },
  );
  /** Leave adding: a passkey made but not used is let go. */
  function leaveCreate() {
    passkey.leave();
    check.current = null;
    setStep('about');
  }

  // removing one
  const [removing, setRemoving] = useState<PasskeyInfo | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  // what went wrong removing it (the passkey asked for first, or saving)
  const [removeFailed, setRemoveFailed] = useState<string | null>(null);
  const [removeWaiting, setRemoveWaiting] = useState(false);
  // the one just removed (its name): said on the list until something else is done here
  const [justRemoved, setJustRemoved] = useState<string | null>(null);
  const cantUseId = useId(); // the note on why "Add a passkey" can't be used here
  const elsewhereId = useId(); // the note on where another passkey goes
  // Passkeys alone left after a removal (no PIN, no pass-phrase): one of them is asked for first, so
  // that the wallet keeps one that still works (a passkey deleted from the password manager, or on a
  // lost key, is still listed here). Must start right from the click.
  const proofNeeded = !ways.pin && !hasPhrase && passkeys.length > 1;
  async function remove() {
    if (!removing || removeBusy) return;
    const target = removing;
    setRemoveBusy(true);
    setRemoveFailed(null);
    try {
      if (proofNeeded) {
        setRemoveWaiting(true);
        let check: PinCheck | null;
        try {
          check = await props.verifyPasskey([target.cred]);
        } catch (e) {
          if (mounted.current) setRemoveFailed(passkeyErrorText(e, 'cancel'));
          return;
        } finally {
          if (mounted.current) setRemoveWaiting(false);
        }
        if (!check) { if (mounted.current) setRemoveFailed(PASSKEY_WRONG); return; }
      }
      await props.removePasskey(target.cred);
      if (mounted.current) { setJustRemoved(target.label); setRemoving(null); setStep('about'); }
    } catch {
      if (mounted.current) setRemoveFailed("This browser couldn't save the change. Nothing was changed. Try again.");
    } finally {
      if (mounted.current) setRemoveBusy(false);
    }
  }

  if (step === 'confirm') {
    return <ConfirmWallet props={props} title="Add a passkey" step="Step 1 of 2" onBack={() => setStep('about')}
                          onChecked={(c) => { check.current = c; passkey.clear(); setStep('create'); }} />;
  }

  if (step === 'create') {
    return (
      <NewPasskeyCard
        title="Add a passkey"
        step="Step 2 of 2"
        onBack={leaveCreate}
        passkey={passkey}
        intro={<>
          {oneHere
            ? <p>{ANOTHER_PLACE} In your browser’s prompt, choose {otherPasskeyPlaces()}, if it offers one.</p>
            : <p>{newPasskeyText()}</p>}
          {hasPhrase
            ? <p>Keep your pass-phrase: it opens the wallet if the passkey is lost (also if it is removed from the password manager).</p>
            : <p>A pass-phrase (Settings → Pass-phrase) gets you back in if the passkey is lost, and protects backups.</p>}
        </>}
      />
    );
  }

  // not back to the list: its note that this device already has a passkey, meant for adding another,
  // would read as if this one hadn't been needed
  if (step === 'added') {
    const others = [ways.pin && 'the PIN', hasPhrase && 'the pass-phrase'].filter(Boolean).join(' and ');
    return (
      <PassPhraseDialog
        title="Passkey added"
        mark={<PasskeyMark />}
        intro={<p>The lock screen asks for a passkey first.{others && ` ${others.charAt(0).toUpperCase() + others.slice(1)} ${ways.pin && hasPhrase ? 'keep' : 'keeps'} working.`}</p>}
      >
        <div className="dialog__actions passkey-go">
          <button className="btn btn--p" autoFocus onClick={() => props.closeSettings()}>Done</button>
        </div>
      </PassPhraseDialog>
    );
  }

  if (step === 'remove' && removing) {
    return (
      <PassPhraseDialog
        title="Remove passkey?"
        mark={<PasskeyMark />}
        onBack={() => { setRemoving(null); setStep('about'); }}
        busy={removeBusy}
        intro={<>
          <p>“{removing.label}”, added {formatPhraseDate(removing.at)}, will no longer unlock this wallet. Your password manager may still list it: you can delete it there.</p>
          {proofNeeded && <p className="phrase-note">{passkeys.length > 2
            ? 'Then only your other passkeys unlock this wallet, so Remove asks for one of them first: it must still work.'
            : `Then only “${passkeys.find((p) => p.cred !== removing.cred)?.label ?? 'your other passkey'}” unlocks this wallet, so Remove asks for it first: it must still work.`}</p>}
        </>}
        status={removeWaiting ? PASSKEY_WAITING : removeFailed ?? undefined}
        statusError={!!removeFailed && !removeWaiting}
      >
        <div className="dialog__actions">
          <button className="btn" disabled={removeBusy} onClick={() => { setRemoving(null); setStep('about'); }}>Cancel</button>
          <button className="btn btn--danger" disabled={removeBusy} onClick={() => { void remove(); }}>Remove</button>
        </div>
      </PassPhraseDialog>
    );
  }

  // the only way in this browser (no PIN, no other passkey) can't be removed; nor one whose removal
  // needs another passkey asked for first, where this browser can't ask for one now
  const onlyWayIn = !ways.pin && passkeys.length === 1;
  const pushAdd = justRemoved === null && !oneHere;
  const cantRemove = onlyWayIn || (proofNeeded && !props.passkeysHere);
  return (
    <PassPhraseDialog
      title="Passkeys"
      mark={<PasskeyMark />}
      onBack={close}
      status={justRemoved !== null ? `“${justRemoved}” removed. If your password manager still lists it, you can delete it there.` : undefined}
      intro={<>
        {/* just removed the last one: not an offer of a new one, what the wallet unlocks with now */}
        {justRemoved !== null && passkeys.length === 0
          ? <p>This wallet has no passkeys now: it unlocks with the PIN{hasPhrase ? ' or the pass-phrase' : ''}.</p>
          : <p>Unlock with {passkeyWays()}{ways.pin && ' instead of this wallet’s PIN'}.</p>}
        {!props.passkeysHere && <CautionNote id={cantUseId}>This browser can’t use passkeys. Open Cold Wallet in your device’s browser, such as {passkeyBrowsers()}.</CautionNote>}
        {onlyWayIn && <p className="phrase-note">Your passkey is the only way to unlock this wallet here, so it can’t be removed. Set a PIN or add another passkey first.</p>}
      </>}
    >
      {passkeys.length > 0 && (
        <ul className="passkey-list" aria-label="Passkeys">
          {passkeys.map((p) => (
            <li key={p.cred}>
              <span className="passkey-list__name">
                <b>{p.label}</b>
                <small>Added {formatPhraseDate(p.at)}{keptHere.has(p.cred) && <> · <span className="passkey-list__here">This device</span></>}</small>
              </span>
              <button className="ghostbtn" disabled={cantRemove} onClick={() => { setRemoving(p); setRemoveFailed(null); setJustRemoved(null); setStep('remove'); }}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      {oneHere && <p className="phrase-note passkey-elsewhere" id={elsewhereId}>{ANOTHER_PLACE} Another one is for somewhere else: {otherPasskeyPlaces()}, if your browser offers them.</p>}
      <div className="dialog__actions passkey-actions">
        {/* right after removing one, or with one on this device already, nothing pushes to make another */}
        <button className={pushAdd ? 'btn' : 'btn btn--p'} onClick={close}>Close</button>
        <button className={pushAdd ? 'btn btn--p' : 'btn'} disabled={!props.passkeysHere} aria-describedby={!props.passkeysHere ? cantUseId : oneHere ? elsewhereId : undefined} onClick={() => { check.current = null; setJustRemoved(null); setStep('confirm'); }}>Add a passkey</button>
      </div>
    </PassPhraseDialog>
  );
}
