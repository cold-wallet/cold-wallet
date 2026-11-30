// PinCodeOnLogin — the card of the lock screen (shown on the Vault's doors). It offers the ways the
// locked wallet can be opened here, the usual one first (the PIN), and the others as links.
//
// A wallet with a pass-phrase: a forgotten PIN, or a PIN this browser can no longer use (its site data
// was cleared), is replaced after the pass-phrase: the pass-phrase, then a new PIN for this device.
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
import type { LockReason, PassPhraseCheck, UnlockOptions } from "../../../services/UserDataService";
import { AUTO_LOCK_AFTER } from "../../../utils/useIdleLock";
import VaultEmblem from "../../vault/VaultEmblem";

type Step = 'unlock' | 'phrase' | 'new-pin' | 'forgot';
/** why the pass-phrase is asked for: the PIN was forgotten, or this browser can't use it any more */
type PhraseReason = 'forgot' | 'device';

const LOCK_INTRO: Record<LockReason, string> = {
    manual: 'Your portfolio is locked.',
    idle: `Locked after ${Math.round(AUTO_LOCK_AFTER / 60_000)} minutes without activity.`,
    elsewhere: 'The wallet was changed in another tab. Enter its current PIN to unlock.',
    outdated: 'An older copy of Cold Wallet in another tab saved this wallet. Reload or close that tab, then enter your PIN.',
    device: 'This browser no longer has the key that lets your PIN open this wallet. Use your pass-phrase.',
};

/** The link that switches to each way of unlocking from another one. A later way (a passkey) adds
 *  its own here. */
const OTHER_METHOD_LINK: Record<UnlockMethod, string> = {
    pin: 'Use the PIN instead',
    passphrase: 'Forgot PIN? Use your pass-phrase',
};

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
            /** after a right pass-phrase: lock with a new PIN and open; false when it no longer fits */
            unlockWithPassPhrase?: (check: PassPhraseCheck, pin: string) => Promise<boolean>,
        }
    }
) {
    const { unlock, lockReason, startOver, demo = false, unlockOptions, checkPassPhrase, unlockWithPassPhrase } = props;
    const methods = unlockOptions?.methods ?? ['pin'];
    const hasPassPhrase = methods.includes('passphrase') && !!checkPassPhrase && !!unlockWithPassPhrase;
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
    const mounted = useRef(true);
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

    function askPassPhrase(reason: PhraseReason) {
        setPhraseReason(reason);
        setPhraseWrong(null);
        setPhraseFailed(null);
        setEntry(null);
        setStep('phrase');
    }

    // This browser can't use the PIN any more (found when the lock screen opened): the pass-phrase first.
    const deviceKeyMissing = !!unlockOptions?.deviceKeyMissing && !pinUsable;
    useEffect(() => {
        if (deviceKeyMissing && hasPassPhrase && step === 'unlock') askPassPhrase('device');
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [deviceKeyMissing, hasPassPhrase]);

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
        if (deviceGone && hasPassPhrase) { askPassPhrase('device'); return; }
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
            setStep('new-pin');
        } else if (!error) {
            setPhraseWrong('wrong');
            setWrongCount((n) => n + 1);
        }
    }

    async function chooseNewPin(pin: string) {
        const check = phraseCheck.current;
        if (!check || !unlockWithPassPhrase) return;
        const ok = await unlockWithPassPhrase(check, pin); // throws: PinSetup says the browser failed
        if (!ok && mounted.current) {
            // the stored wallet changed meanwhile (another tab): its pass-phrase is asked for again
            phraseCheck.current = null;
            setPhraseWrong('changed');
            setStep('phrase');
        }
    }

    function forgot(from: Step) {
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
            onBack={pinUsable ? () => setStep('unlock') : undefined}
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
        return <PinSetup
            title={phraseReason === 'device' ? 'PIN for this device' : 'Choose a new PIN'}
            intro={phraseReason === 'device'
                ? 'The pass-phrase was right. Choose the PIN that unlocks the wallet on this device (it may be the one you had).'
                : 'The pass-phrase was right. Choose a new PIN for this wallet.'}
            mark={<VaultEmblem className="pin-dialog__mark" />}
            bare
            hasPassPhrase
            onBack={() => { phraseCheck.current = null; setStep('phrase'); }}
            onDone={chooseNewPin} />;
    }

    if (step === 'unlock') {
        const others = methods.filter((m) => m !== 'pin' && (m !== 'passphrase' || hasPassPhrase));
        return <PinDialog title="Enter PIN"
                          mark={<VaultEmblem className="pin-dialog__mark" />}
                          bare
                          shake={wrongCount}
                          intro={LOCK_INTRO[lockReason ?? 'manual']}
                          busy={checking}
                          status={checking ? 'Unlocking…' : wrong ? 'Wrong PIN. Try again.' : failed === 'newer' ? NEWER_VERSION_PIN_ERROR
                              : failed ? (hasPassPhrase ? BROWSER_PIN_ERROR_OR_PHRASE : BROWSER_PIN_ERROR) : undefined}
                          statusError={(wrong || !!failed) && !checking}
                          pin={entry}
                          setPin={(v) => { setEntry(v); if (v) { setWrong(false); setFailed(null); } }}
                          onAccept={acceptPinCode}
                          footer={others.length
                              ? others.map((m) => (
                                  <button key={m} className="pin-reset" disabled={checking}
                                          onClick={() => { setWrong(false); askPassPhrase('forgot'); }}>
                                      {OTHER_METHOD_LINK[m]}
                                  </button>
                              ))
                              : (
                                  <button className="pin-reset" disabled={checking} onClick={() => forgot('unlock')}>
                                      Forgot PIN?
                                  </button>
                              )} />;
    }

    return (
        <div className="scrim" style={{ zIndex: 80 }}>
            <div className="dialog pin-dialog pin-reset-confirm" role="alertdialog" aria-labelledby="pin-reset-title">
                <h3 id="pin-reset-title">{hasPassPhrase ? 'Forgot the pass-phrase too?' : 'Forgot the PIN?'}</h3>
                <p className="data-desc">
                    {demo
                        ? "This is the demo: nothing in it is kept. A new demo starts, with new sample holdings."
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
                    <button className="btn" onClick={() => setStep(forgotFrom)}>Cancel</button>
                    <button className="btn btn--p" onClick={startOver}>{demo ? 'Start a new demo' : 'Go to start screen'}</button>
                </div>
            </div>
        </div>
    );
}
