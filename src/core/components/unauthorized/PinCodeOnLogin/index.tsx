// PinCodeOnLogin — the card of the lock screen (shown on the Vault's doors). It offers the ways the
// locked wallet can be opened here, the usual one first (the PIN), and the others as links.
//
// A wallet with a pass-phrase: a forgotten PIN, or a PIN this browser can no longer use (its site data
// was cleared), is replaced after the pass-phrase: the pass-phrase, then a new PIN for this device.
// A wallet with a passkey opens with it too ("Unlock with a passkey"); where the PIN no longer works,
// the passkey is offered first, and a new PIN for this device is chosen after it.
// Without a pass-phrase, or when both are forgotten, "Forgot …?" explains that the wallet can't be
// opened and offers the start screen, where a new wallet can be created or one imported from a token.
// The locked wallet stays until one of those finishes.
import React, { useEffect, useRef, useState } from "react";
import PinDialog, { BROWSER_PIN_ERROR, NEWER_VERSION_PIN_ERROR } from "../../pin/PinDialog";
import PinSetup from "../../pin/PinSetup";
import PassPhraseEntry from "../../passphrase/PassPhraseEntry";
import { BROWSER_PHRASE_ERROR } from "../../passphrase/passPhraseText";
import { NewerFormatError } from "../../../services/PinVault";
import { DeviceKeyMissingError, type UnlockMethod } from "../../../services/KeyVault";
import { PasskeyCancelledError, PasskeyPrfUnsupportedError } from "../../../services/passkey";
import type { LockReason, PassPhraseCheck, PasskeyCheck, UnlockOptions } from "../../../services/UserDataService";
import { AUTO_LOCK_AFTER } from "../../../utils/useIdleLock";
import VaultEmblem from "../../vault/VaultEmblem";
import PassPhraseDialog from "../../passphrase/PassPhraseDialog";
import { PasskeyIcon } from "../../passkey/PasskeyIcon";

type Step = 'unlock' | 'passkey' | 'phrase' | 'new-pin' | 'forgot';
/** why the pass-phrase is asked for: the PIN was forgotten, or this browser can't use it any more */
type PhraseReason = 'forgot' | 'device';
/** why a passkey didn't open the wallet */
type PasskeyFailure = 'cancelled' | 'no-prf' | 'wrong' | 'changed' | 'browser' | 'newer';

const LOCK_INTRO: Record<LockReason, string> = {
    manual: 'Your portfolio is locked.',
    idle: `Locked after ${Math.round(AUTO_LOCK_AFTER / 60_000)} minutes without activity.`,
    elsewhere: 'The wallet was changed in another tab. Enter its current PIN to unlock.',
    outdated: 'An older copy of Cold Wallet in another tab saved this wallet. Reload or close that tab, then enter your PIN.',
    device: 'This browser no longer has the key that lets your PIN open this wallet. Use your pass-phrase.',
};

/** The link that switches to each way of unlocking from another one. */
const OTHER_METHOD_LINK: Record<UnlockMethod, string> = {
    pin: 'Use the PIN instead',
    passkey: 'Unlock with a passkey',
    passphrase: 'Forgot PIN? Use your pass-phrase',
};

const DEVICE_INTRO_PASSKEY = 'This browser no longer has the key that lets your PIN open this wallet. Use a passkey or your pass-phrase.';
const PASSKEY_INTRO = 'Use a passkey of this wallet: Face ID, Touch ID, a fingerprint or a security key.';

/** What to say when a passkey didn't open the wallet; `fallback`: the other way to try. */
function passkeyFailureText(failure: PasskeyFailure, fallback: string): string {
    switch (failure) {
        case 'cancelled': return `No passkey was given, or it isn't on this device. Try again, or ${fallback}.`;
        case 'no-prf': return `This passkey can't unlock the wallet in this browser. ${fallback.charAt(0).toUpperCase() + fallback.slice(1)}.`;
        case 'wrong': return "This passkey doesn't open this wallet.";
        case 'changed': return 'The wallet was changed in another tab. Try again.';
        case 'newer': return NEWER_VERSION_PIN_ERROR;
        default: return `This browser couldn't use a passkey. Nothing was changed. Try again, or ${fallback}.`;
    }
}

type Failure = 'browser' | 'newer' | null;

/** The PIN couldn't be checked (e.g. this browser's key store can't be read now), for a wallet that
 *  the pass-phrase can open too. */
const BROWSER_PIN_ERROR_OR_PHRASE = "This browser couldn't check the PIN. Nothing was changed. Try again, or unlock with your pass-phrase.";

export default function PinCodeOnLogin(
    { props }: {
        props: {
            /** resolves false on a wrong PIN */
            unlock: (pin: string) => Promise<boolean>,
            /** why an open wallet was locked; none after a reload */
            lockReason?: LockReason | null,
            /** show the start screen (create or import a wallet) in place of this one */
            startOver: () => void,
            /** the demo: a forgotten PIN starts a new demo, nothing is lost */
            demo?: boolean,
            /** how the wallet can be opened here; unknown yet (or no pass-phrase): the PIN */
            unlockOptions?: UnlockOptions | null,
            /** null on a wrong pass-phrase */
            checkPassPhrase?: (phrase: string) => Promise<PassPhraseCheck | null>,
            /** after a right pass-phrase (or passkey): lock with a new PIN and open; false when it no longer fits */
            unlockWithPassPhrase?: (check: PassPhraseCheck, pin: string) => Promise<boolean>,
            /** ask for a passkey (called right from the click) and check it: null when it doesn't open the wallet */
            checkPasskey?: () => Promise<PasskeyCheck | null>,
            /** after a right passkey: open; false when it no longer fits */
            unlockWithPasskey?: (check: PasskeyCheck) => Promise<boolean>,
        }
    }
) {
    const { unlock, lockReason, startOver, demo = false, unlockOptions, checkPassPhrase, unlockWithPassPhrase, checkPasskey, unlockWithPasskey } = props;
    const methods = unlockOptions?.methods ?? ['pin'];
    const hasPassPhrase = methods.includes('passphrase') && !!checkPassPhrase && !!unlockWithPassPhrase;
    const hasPasskey = methods.includes('passkey') && !!checkPasskey && !!unlockWithPasskey && !!unlockWithPassPhrase;
    // the PIN turned out unusable here (its device key is gone), whatever was worked out before
    const [pinFailedHere, setPinFailedHere] = useState(false);
    const pinUsable = methods.includes('pin') && !pinFailedHere;

    const [step, setStep] = useState<Step>('unlock');
    const [phraseReason, setPhraseReason] = useState<PhraseReason>('forgot');
    // where Cancel on "Forgot …?" returns to
    const [forgotFrom, setForgotFrom] = useState<Step>('unlock');
    const [entry, setEntry] = useState<string | null>(null);
    const [checking, setChecking] = useState(false);
    const [wrong, setWrong] = useState(false);
    // why the last attempt couldn't be checked: this browser failed, or the data is from a newer version
    const [failed, setFailed] = useState<Failure>(null);
    // counts wrong PINs / pass-phrases: each one shakes the card
    const [wrongCount, setWrongCount] = useState(0);
    const [phraseWrong, setPhraseWrong] = useState<'wrong' | 'changed' | null>(null);
    const [phraseFailed, setPhraseFailed] = useState<Failure>(null);
    const phraseCheck = useRef<PassPhraseCheck | null>(null);
    // the new PIN comes after a passkey (not the pass-phrase)
    const [newPinAfterPasskey, setNewPinAfterPasskey] = useState(false);
    const [passkeyWaiting, setPasskeyWaiting] = useState(false);
    const [passkeyFailed, setPasskeyFailed] = useState<PasskeyFailure | null>(null);
    const mounted = useRef(true);
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

    function askPassPhrase(reason: PhraseReason) {
        setPasskeyFailed(null);
        setPhraseReason(reason);
        setPhraseWrong(null);
        setPhraseFailed(null);
        setEntry(null);
        setStep('phrase');
    }

    /** This browser can't use the PIN (any more): a passkey where there is one, else the pass-phrase. */
    function pinUnusable() {
        if (hasPasskey) { setPasskeyFailed(null); setStep('passkey'); }
        else if (hasPassPhrase) askPassPhrase('device');
    }

    // The passkey turned out unusable here (the browser said so after all): the pass-phrase, or the PIN.
    useEffect(() => {
        if (step !== 'passkey' || hasPasskey) return;
        if (hasPassPhrase && !pinUsable) askPassPhrase('device');
        else setStep('unlock');
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [step, hasPasskey]);

    // This browser can't use the PIN any more (found when the lock screen opened).
    const deviceKeyMissing = !!unlockOptions?.deviceKeyMissing && !pinUsable;
    useEffect(() => {
        if (deviceKeyMissing && (hasPassPhrase || hasPasskey) && step === 'unlock') pinUnusable();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [deviceKeyMissing, hasPassPhrase, hasPasskey]);

    async function acceptPinCode() {
        if (checking || !entry) return;
        setChecking(true);
        let ok = false, error: Failure = null, deviceGone = false;
        try {
            ok = await unlock(entry);
        } catch (e) {
            if (e instanceof DeviceKeyMissingError) deviceGone = true;
            else error = e instanceof NewerFormatError ? 'newer' : 'browser';
        }
        if (!mounted.current) return; // unlocked: this screen is gone
        setChecking(false);
        setEntry(null);
        if (deviceGone) setPinFailedHere(true);
        if (deviceGone && (hasPassPhrase || hasPasskey)) { pinUnusable(); return; }
        setWrong(!ok && !error);
        if (!ok && !error) setWrongCount((n) => n + 1);
        setFailed(error);
    }

    async function acceptPassPhrase(phrase: string) {
        if (checking || !checkPassPhrase) return;
        setChecking(true);
        let check: PassPhraseCheck | null = null, error: Failure = null;
        try {
            check = await checkPassPhrase(phrase);
        } catch (e) {
            error = e instanceof NewerFormatError ? 'newer' : 'browser';
        }
        if (!mounted.current) return;
        setChecking(false);
        setPhraseFailed(error);
        if (check) {
            phraseCheck.current = check;
            setNewPinAfterPasskey(false);
            setStep('new-pin');
        } else if (!error) {
            setPhraseWrong('wrong');
            setWrongCount((n) => n + 1);
        }
    }

    // Must start right from the click: the browser asks for a passkey only then.
    async function acceptPasskey() {
        if (checking || !checkPasskey || !unlockWithPasskey) return;
        setChecking(true);
        setPasskeyWaiting(true);
        setPasskeyFailed(null);
        setWrong(false);
        setFailed(null);
        let check: PasskeyCheck | null = null, failure: PasskeyFailure | null = null;
        try {
            check = await checkPasskey();
            if (!check) failure = 'wrong';
        } catch (e) {
            failure = e instanceof PasskeyCancelledError ? 'cancelled' : e instanceof PasskeyPrfUnsupportedError ? 'no-prf'
                : e instanceof NewerFormatError ? 'newer' : 'browser';
        }
        if (!mounted.current) return;
        setPasskeyWaiting(false);
        if (check && !check.pinWorksHere) {
            // the PIN no longer opens it here: a PIN for this device first
            setChecking(false);
            setPinFailedHere(true);
            phraseCheck.current = check;
            setNewPinAfterPasskey(true);
            setPhraseReason('device');
            setStep('new-pin');
            return;
        }
        if (check) {
            let ok = false;
            try {
                ok = await unlockWithPasskey(check);
            } catch (e) {
                failure = e instanceof NewerFormatError ? 'newer' : 'browser';
            }
            if (!mounted.current) return; // unlocked: this screen is gone
            if (!ok && !failure) failure = 'changed';
        }
        setChecking(false);
        setPasskeyFailed(failure);
        if (failure === 'wrong') setWrongCount((n) => n + 1);
    }

    async function chooseNewPin(pin: string) {
        const check = phraseCheck.current;
        if (!check || !unlockWithPassPhrase) return;
        const ok = await unlockWithPassPhrase(check, pin); // throws: PinSetup says the browser failed
        if (!ok && mounted.current) {
            // the stored wallet changed meanwhile (another tab): it is asked for again
            phraseCheck.current = null;
            if (newPinAfterPasskey) {
                setPasskeyFailed('changed');
                setStep(pinUsable ? 'unlock' : 'passkey');
            } else {
                setPhraseWrong('changed');
                setStep('phrase');
            }
        }
    }

    function forgot(from: Step) {
        setPasskeyFailed(null);
        setEntry(null);
        setWrong(false);
        setForgotFrom(from);
        setStep('forgot');
    }

    if (step === 'phrase') {
        return <PassPhraseEntry
            title="Enter pass-phrase"
            mark={<VaultEmblem className="pin-dialog__mark" />}
            bare
            shake={wrongCount}
            intro={phraseReason === 'device'
                ? "This browser no longer has the key that lets your PIN open this wallet, for example because the site's data was cleared. Enter your pass-phrase, then choose a PIN for this device."
                : 'Enter your pass-phrase, then choose a new PIN.'}
            busy={checking}
            status={checking ? 'Checking…'
                : phraseWrong === 'wrong' ? 'Wrong pass-phrase. Try again.'
                : phraseWrong === 'changed' ? 'The wallet was changed in another tab. Enter its pass-phrase again.'
                : phraseFailed === 'newer' ? NEWER_VERSION_PIN_ERROR
                : phraseFailed ? BROWSER_PHRASE_ERROR : undefined}
            statusError={(!!phraseWrong || !!phraseFailed) && !checking}
            onBack={pinUsable ? () => setStep('unlock') : hasPasskey ? () => { setPasskeyFailed(null); setStep('passkey'); } : undefined}
            submitLabel="Continue"
            kind={unlockOptions?.phraseKind ?? null}
            onEdit={() => { setPhraseWrong(null); setPhraseFailed(null); }}
            onSubmit={(p) => { setPhraseWrong(null); setPhraseFailed(null); void acceptPassPhrase(p); }}
            footer={
                <button className="pin-reset" disabled={checking} onClick={() => forgot('phrase')}>
                    Forgot the pass-phrase too?
                </button>
            } />;
    }

    if (step === 'new-pin') {
        const what = newPinAfterPasskey ? 'The passkey was right.' : 'The pass-phrase was right.';
        return <PinSetup
            title={phraseReason === 'device' ? 'PIN for this device' : 'Choose a new PIN'}
            intro={phraseReason === 'device'
                ? `${what} Choose the PIN that unlocks the wallet on this device (it may be the one you had).`
                : `${what} Choose a new PIN for this wallet.`}
            mark={<VaultEmblem className="pin-dialog__mark" />}
            bare
            hasPassPhrase
            onBack={() => {
                phraseCheck.current = null;
                if (newPinAfterPasskey) { setNewPinAfterPasskey(false); setStep(pinUsable ? 'unlock' : 'passkey'); }
                else setStep('phrase');
            }}
            onDone={chooseNewPin} />;
    }

    if (step === 'passkey') {
        return <PassPhraseDialog
            title="Unlock with a passkey"
            mark={<VaultEmblem className="pin-dialog__mark" />}
            bare
            shake={wrongCount}
            busy={checking}
            intro={pinUsable ? PASSKEY_INTRO : DEVICE_INTRO_PASSKEY}
            onBack={pinUsable ? () => setStep('unlock') : undefined}
            status={passkeyWaiting ? 'Waiting for your passkey…' : checking ? 'Unlocking…'
                : passkeyFailed ? passkeyFailureText(passkeyFailed, hasPassPhrase ? 'use your pass-phrase' : 'use the PIN') : undefined}
            statusError={!!passkeyFailed && !checking}
            footer={<>
                {hasPassPhrase && (
                    <button className="pin-reset" disabled={checking} onClick={() => askPassPhrase(pinUsable ? 'forgot' : 'device')}>
                        Use your pass-phrase
                    </button>
                )}
                <button className="pin-reset" disabled={checking} onClick={() => forgot('passkey')}>
                    {hasPassPhrase ? 'Forgot the pass-phrase too?' : 'Forgot PIN?'}
                </button>
            </>}>
            <div className="dialog__actions passkey-go">
                <button className="btn btn--p" disabled={checking} onClick={() => { void acceptPasskey(); }}>
                    <PasskeyIcon />Use passkey
                </button>
            </div>
        </PassPhraseDialog>;
    }

    if (step === 'unlock') {
        const others = methods.filter((m) => m !== 'pin' && (m !== 'passphrase' || hasPassPhrase) && (m !== 'passkey' || hasPasskey));
        const intro = lockReason === 'device' && hasPasskey ? DEVICE_INTRO_PASSKEY : LOCK_INTRO[lockReason ?? 'manual'];
        return <PinDialog title="Enter PIN"
                          mark={<VaultEmblem className="pin-dialog__mark" />}
                          bare
                          shake={wrongCount}
                          intro={intro}
                          busy={checking}
                          status={passkeyWaiting ? 'Waiting for your passkey…' : checking ? 'Unlocking…' : wrong ? 'Wrong PIN. Try again.'
                              : passkeyFailed ? passkeyFailureText(passkeyFailed, 'use the PIN')
                              : failed === 'newer' ? NEWER_VERSION_PIN_ERROR
                              : failed ? (hasPassPhrase ? BROWSER_PIN_ERROR_OR_PHRASE : BROWSER_PIN_ERROR) : undefined}
                          statusError={(wrong || !!failed || !!passkeyFailed) && !checking}
                          pin={entry}
                          setPin={(v) => { setEntry(v); if (v) { setWrong(false); setFailed(null); setPasskeyFailed(null); } }}
                          onAccept={acceptPinCode}
                          // one block: on a short landscape screen the dialog's footer is one grid cell
                          footer={<div className="pin-dialog__links">
                              {others.length
                                  ? others.map((m) => (
                                      <button key={m} className="pin-reset" disabled={checking}
                                              onClick={() => {
                                                  setWrong(false);
                                                  if (m === 'passkey') void acceptPasskey();
                                                  else askPassPhrase('forgot');
                                              }}>
                                          {OTHER_METHOD_LINK[m]}
                                      </button>
                                  ))
                                  : (
                                      <button className="pin-reset" disabled={checking} onClick={() => forgot('unlock')}>
                                          Forgot PIN?
                                      </button>
                                  )}
                          </div>} />;
    }

    return (
        <div className="scrim" style={{ zIndex: 80 }}>
            <div className="dialog pin-dialog pin-reset-confirm" role="alertdialog" aria-labelledby="pin-reset-title">
                <h3 id="pin-reset-title">{hasPassPhrase ? 'Forgot the pass-phrase too?' : 'Forgot the PIN?'}</h3>
                {hasPasskey && !demo && (
                    <p className="data-desc">A passkey of this wallet still opens it (Face ID, Touch ID, a fingerprint or a security key).</p>
                )}
                <p className="data-desc">
                    {demo
                        ? "This is the demo: nothing in it is kept. A new demo starts, with new sample holdings."
                        : hasPasskey
                        ? "Without a passkey, its PIN or its pass-phrase, the wallet on this device can't be opened. On the start screen you can "
                            + "create a new wallet or import one from a token. The locked wallet stays until you do, then it's "
                            + "permanently deleted from this device. Only a backup token, with what protects that token, can bring it back."
                        : hasPassPhrase
                        ? "Without its PIN or its pass-phrase, the wallet on this device can't be opened. On the start screen you can "
                            + "create a new wallet or import one from a token. The locked wallet stays until you do, then it's "
                            + "permanently deleted from this device. Only a backup token, with what protects that token, can bring it back."
                        : "Without its PIN, the wallet on this device can't be opened. On the start screen you can "
                            + "create a new wallet or import one from a token. The locked wallet stays until you do, "
                            + "then it's permanently deleted from this device. Only its backup token, with the PIN of "
                            + "that token, can bring it back."}
                </p>
                <div className="dialog__actions">
                    {hasPasskey && !demo && (
                        <button className="btn btn--p passkey-first" onClick={() => { setPasskeyFailed(null); setStep('passkey'); }}>
                            <PasskeyIcon />Use a passkey
                        </button>
                    )}
                    <button className="btn" onClick={() => setStep(forgotFrom)}>Cancel</button>
                    <button className={hasPasskey && !demo ? 'btn' : 'btn btn--p'} onClick={startOver}>{demo ? 'Start a new demo' : 'Go to start screen'}</button>
                </div>
            </div>
        </div>
    );
}
