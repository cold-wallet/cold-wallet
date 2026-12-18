// PinCodeOnLogin — the card of the lock screen (shown on the Vault's doors). It offers the ways the
// locked wallet can be opened here, the usual one first (a passkey where this browser can use one,
// else the PIN), and the others as links.
//
// A wallet with a pass-phrase: a forgotten PIN, a PIN this browser can no longer use (its site data
// was cleared), or a passkey that can't be used, is replaced after the pass-phrase: the pass-phrase,
// then a new passkey or a new PIN for this device. Where the PIN no longer works but a passkey does,
// a new PIN for this device is chosen after the passkey.
// When nothing else is left, "Forgot …?" explains that the wallet can't be opened and offers the
// start screen, where a new wallet can be created or one imported from a token. The locked wallet
// stays until one of those finishes.
import React, { useEffect, useRef, useState } from "react";
import PinDialog, { BROWSER_PIN_ERROR, CautionNote, NEWER_VERSION_PIN_ERROR } from "../../pin/PinDialog";
import PinSetup from "../../pin/PinSetup";
import PassPhraseEntry from "../../passphrase/PassPhraseEntry";
import { BROWSER_PHRASE_ERROR } from "../../passphrase/passPhraseText";
import { NewerFormatError } from "../../../services/PinVault";
import { DeviceKeyMissingError, type UnlockMethod } from "../../../services/KeyVault";
import { PasskeyCancelledError, PasskeyPrfUnsupportedError, type PasskeyCandidate } from "../../../services/passkey";
import type { LockReason, PassPhraseCheck, PasskeyCheck, PasskeyOnOpen, UnlockOptions } from "../../../services/UserDataService";
import { AUTO_LOCK_AFTER } from "../../../utils/useIdleLock";
import type { LockScreenState } from "../../../utils/useUpdate";
import VaultEmblem from "../../vault/VaultEmblem";
import PassPhraseDialog from "../../passphrase/PassPhraseDialog";
import { PasskeyIcon } from "../../passkey/PasskeyIcon";
import DeviceUnlockSetup from "../../passkey/DeviceUnlockSetup";
import { browserErrorName, passkeyBrowserErrorText, passkeyBrowsers, passkeyWays } from "../../passkey/passkeyText";
import useBackCloses from '../../../utils/useBackCloses';

type Step = 'unlock' | 'passkey' | 'phrase' | 'new-pin' | 'forgot';
/** why the pass-phrase is asked for: the PIN was forgotten, this browser can't use it any more, or
 *  the wallet has no PIN and its passkey can't be used */
type PhraseReason = 'forgot' | 'device' | 'passkey';
/** why a passkey didn't open the wallet */
type PasskeyFailure = 'cancelled' | 'no-prf' | 'wrong' | 'changed' | 'browser' | 'newer';

const LOCK_INTRO: Record<LockReason, string> = {
    manual: 'Your portfolio is locked.',
    idle: `Locked after ${Math.round(AUTO_LOCK_AFTER / 60_000)} minutes without activity.`,
    opened: 'Opened in another tab or window. Enter your PIN to use it here.',
    elsewhere: 'The wallet was changed in another tab. Enter its current PIN to unlock.',
    outdated: 'An older copy of Cold Wallet in another tab saved this wallet. Reload or close that tab, then enter your PIN.',
    device: 'This browser no longer has the key that lets your PIN open this wallet. Use your pass-phrase.',
    updated: 'Cold Wallet was updated. Enter your PIN.',
};

/** The same, above the passkey (only what isn't "it is locked"). */
const LOCK_INTRO_PASSKEY: Partial<Record<LockReason, string>> = {
    idle: LOCK_INTRO.idle,
    opened: 'Opened in another tab or window.',
    elsewhere: 'The wallet was changed in another tab.',
    outdated: 'An older copy of Cold Wallet in another tab saved this wallet. Reload or close that tab, then unlock.',
    updated: 'Cold Wallet was updated.',
};

/** The link that switches to each way of unlocking from another one. */
const OTHER_METHOD_LINK: Record<UnlockMethod, string> = {
    pin: 'Use the PIN instead',
    passkey: 'Unlock with a passkey',
    passphrase: 'Forgot PIN? Use your pass-phrase',
};

const DEVICE_INTRO_PASSKEY = 'This browser no longer has the key that lets your PIN open this wallet. Use a passkey or your pass-phrase.';
const DEVICE_INTRO_PASSKEY_ONLY = 'This browser no longer has the key that lets your PIN open this wallet. Use a passkey.';
const passkeyIntro = () => `Use a passkey of this wallet: ${passkeyWays()}.`;
/** in place of "saved by a newer version… reload", while the page loads that version to reload into it */
const UPDATING = 'Updating Cold Wallet…';

/** What to say when a passkey didn't open the wallet; `fallback`: the other way to try; `name`: the
 *  browser's name for what went wrong, when it failed in a way the wallet doesn't know. */
function passkeyFailureText(failure: PasskeyFailure, fallback: string, name: string | null): string {
    switch (failure) {
        case 'cancelled': return `No passkey was given, or it isn't on this device. Try again, or ${fallback}.`;
        case 'no-prf': return `This passkey can't unlock the wallet in this browser. ${fallback.charAt(0).toUpperCase() + fallback.slice(1)}.`;
        case 'wrong': return "This passkey doesn't open this wallet.";
        case 'changed': return 'The wallet was changed in another tab. Try again.';
        case 'newer': return NEWER_VERSION_PIN_ERROR;
        default: return passkeyBrowserErrorText(fallback, name);
    }
}

/** why the last PIN couldn't open it: this browser failed, the data is from a newer version, or the
 *  PIN can't open it here any more and nothing else can (its device key is gone) */
type Failure = 'browser' | 'newer' | 'device' | null;

/** The PIN can't open the wallet here any more, and nothing else opens it in this browser. */
const DEVICE_KEY_GONE = "This browser no longer has the key that lets your PIN open this wallet, and nothing else opens it here.";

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
            /** after a right pass-phrase: a new passkey (made right from the click) opens it on this device
             *  in place of a new PIN; false when it no longer fits. None where passkeys can't be made. */
            unlockWithNewPasskey?: (check: PassPhraseCheck, pending?: PasskeyCandidate) => Promise<boolean>,
            /** where the wallet's passkey is kept by this device itself (Face ID, Touch ID, a
             *  fingerprint, Windows Hello): it is asked for as the app opens, once per page load. None:
             *  only from the button. */
            passkeyOnOpen?: PasskeyOnOpen,
            /** told what a reload would take away here (see below): an update reloads the page only
             *  when nothing would be lost; `newer`: it says the wallet was saved by a newer version */
            onState?: (state: LockScreenState, newer: boolean) => void,
            /** the newer version asked for is being loaded, to reload into it: said in place of "reload" */
            updating?: boolean,
            /** a reload into a newer version is on its way: said, and nothing typed is taken meanwhile */
            reloading?: boolean,
        }
    }
) {
    const { unlock, lockReason, startOver, demo = false, unlockOptions, checkPassPhrase, unlockWithPassPhrase, checkPasskey, unlockWithPasskey, unlockWithNewPasskey, passkeyOnOpen, onState, updating = false, reloading = false } = props;
    const methods = unlockOptions?.methods ?? ['pin'];
    const hasPassPhrase = methods.includes('passphrase') && !!checkPassPhrase && !!unlockWithPassPhrase;
    const hasPasskey = methods.includes('passkey') && !!checkPasskey && !!unlockWithPasskey && !!unlockWithPassPhrase;
    // the wallet has a PIN at all (it may not work here); unknown: as if it has
    const walletHasPin = unlockOptions?.hasPin ?? true;
    // the PIN turned out unusable here (its device key is gone), whatever was worked out before
    const [pinFailedHere, setPinFailedHere] = useState(false);
    const pinUsable = methods.includes('pin') && !pinFailedHere;

    // the passkey first, where this browser can use one
    const [step, setStep] = useState<Step>(hasPasskey ? 'passkey' : 'unlock');
    // the step this screen settled on by itself (as the browser's answers came, or the PIN turned out
    // unusable here), not by a click: what a reload would open on
    const [opening, setOpening] = useState<Step>(step);
    const [phraseReason, setPhraseReason] = useState<PhraseReason>('forgot');
    // where Back on the pass-phrase returns to (the step it was opened from)
    const [phraseFrom, setPhraseFrom] = useState<Step | null>(null);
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
    // the browser's name for how its passkey prompt failed, with a 'browser' failure
    const [passkeyErrorName, setPasskeyErrorName] = useState<string | null>(null);
    // something is typed into the pass-phrase
    const [phraseTyped, setPhraseTyped] = useState(false);
    const mounted = useRef(true);
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

    // What a reload would take away (see LockScreenState): a digit, the pass-phrase being typed, an attempt
    // being checked, and a step someone went to with the passkey or the pass-phrase, a new PIN or passkey
    // after them, or "Forgot …" ('busy'); a pass-phrase left as it was tried, wrong or not taken, or the
    // PIN chosen instead with nothing typed ('left'); what was said about the last attempt ('message');
    // nothing ('pristine'). Data saved by a newer version, said on the step shown: a reload is what it
    // needs, once nothing typed is left.
    const newer = failed === 'newer' || phraseFailed === 'newer' || passkeyFailed === 'newer';
    const newerHere = step === 'unlock' ? failed === 'newer'
        : step === 'phrase' ? phraseFailed === 'newer'
        : step === 'passkey' && passkeyFailed === 'newer';
    const phraseLeft = step === 'phrase' && phraseTyped;
    const screenState: LockScreenState = checking || passkeyWaiting || entry ? 'busy'
        : phraseLeft ? (phraseWrong || phraseFailed ? 'left' : 'busy')
        : newerHere ? 'newer'
        : step !== opening ? (step === 'unlock' ? 'left' : 'busy')
        : wrong || !!failed || !!phraseWrong || !!phraseFailed || !!passkeyFailed ? 'message'
        : 'pristine';
    useEffect(() => { onState?.(screenState, newer); }, [screenState, newer, onState]);
    // "saved by a newer version" on the step shown, while the update it asks for is on its way
    const quietNewer = updating && newerHere;
    // a reload on its way as the page was shown: nothing typed is taken (it would go with the page)
    const blocked = checking || reloading;

    function askPassPhrase(reason: PhraseReason, from: Step | null = null) {
        setPasskeyFailed(null);
        setPhraseReason(reason);
        setPhraseFrom(from);
        setPhraseWrong(null);
        setPhraseFailed(null);
        setEntry(null);
        setPhraseTyped(false);
        setStep('phrase');
    }

    /** This browser can't use the PIN (any more): a passkey where there is one, else the pass-phrase.
     *  What a reload would open on now too. */
    function pinUnusable() {
        if (hasPasskey) { setPasskeyFailed(null); setStep('passkey'); setOpening('passkey'); }
        else if (hasPassPhrase) { askPassPhrase('device'); setOpening('phrase'); }
    }

    // The passkey turned out unusable here (the browser said so after all): the PIN, or the pass-phrase.
    useEffect(() => {
        if (step !== 'passkey' || hasPasskey) return;
        if (hasPassPhrase && !pinUsable) { askPassPhrase(walletHasPin ? 'device' : 'passkey'); setOpening('phrase'); }
        else { setStep('unlock'); setOpening('unlock'); }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [step, hasPasskey]);
    // A passkey that became usable after this opened (the browser's answer came later): it comes first.
    const passkeySeen = useRef(hasPasskey);
    useEffect(() => {
        if (!hasPasskey || passkeySeen.current) return;
        passkeySeen.current = true;
        if (step === 'unlock' && !checking && !entry) { setPasskeyFailed(null); setStep('passkey'); setOpening('passkey'); }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [hasPasskey]);
    // Opened (not locked by itself, by Lock or from another tab, where nobody may be there or it would
    // be unwanted): the passkey is asked for at once, once, where this device keeps it itself. A tab
    // opened in the background asks once it is shown. Cancelled: the button, quietly, and not by itself
    // again until used from it; failed: as always.
    // Used up only when asked: an answer dropped (the screen gone, React's dev re-run) leaves it.
    const passkeyAsked = useRef(false);
    const now = useRef({ hasPasskey, step, checking, reloading });
    now.current = { hasPasskey, step, checking, reloading };
    useEffect(() => {
        if (passkeyAsked.current || !passkeyOnOpen || lockReason || demo || !hasPasskey) return;
        let live = true;
        const ask = () => {
            const n = now.current;
            if (!live || passkeyAsked.current || !n.hasPasskey || n.step !== 'passkey' || n.checking || n.reloading) return;
            if (!passkeyOnOpen.claim()) return; // shown again (back from the start screen): not again
            passkeyAsked.current = true;
            void acceptPasskey(true);
        };
        const shown = () => document.visibilityState === 'visible' && document.hasFocus();
        const onShow = () => { if (shown()) { stopWaiting(); ask(); } };
        const stopWaiting = () => { document.removeEventListener('visibilitychange', onShow); window.removeEventListener('focus', onShow); };
        passkeyOnOpen.worthAsking().then((yes) => {
            if (!yes || !live) return;
            if (shown()) { ask(); return; }
            document.addEventListener('visibilitychange', onShow);
            window.addEventListener('focus', onShow);
        }, () => undefined);
        return () => { live = false; stopWaiting(); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [hasPasskey]);
    // A wallet without a PIN whose passkey can't be used here: the pass-phrase, where it has one.
    useEffect(() => {
        if (step === 'unlock' && !walletHasPin && !hasPasskey && hasPassPhrase && !methods.includes('pin')) { askPassPhrase('passkey'); setOpening('phrase'); }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [step, walletHasPin, hasPasskey, hasPassPhrase]);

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
        if (deviceGone) error = 'device'; // never "Wrong PIN": the right PIN can't open it here any more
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

    // Must start right from the click: the browser asks for a passkey only then. `byItself`: asked as the
    // app opened, where a cancelled prompt (or one the browser refused without a click) says nothing.
    async function acceptPasskey(byItself = false) {
        if (checking || !checkPasskey || !unlockWithPasskey) return;
        setChecking(true);
        setPasskeyWaiting(true);
        setPasskeyFailed(null);
        setWrong(false);
        setFailed(null);
        let check: PasskeyCheck | null = null, failure: PasskeyFailure | null = null, errorName: string | null = null;
        try {
            check = await checkPasskey();
            if (!check) failure = 'wrong';
        } catch (e) {
            failure = e instanceof PasskeyCancelledError ? 'cancelled' : e instanceof PasskeyPrfUnsupportedError ? 'no-prf'
                : e instanceof NewerFormatError ? 'newer' : 'browser';
            errorName = browserErrorName(e);
        }
        if (!mounted.current) return;
        setPasskeyWaiting(false);
        if (check && check.newPinNeeded) {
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
        // asked by itself and cancelled: quietly, and not by itself next time (the passkey may be gone
        // from this device, and the browser then shows a QR code or asks for a key on each load)
        if (byItself && failure === 'cancelled') passkeyOnOpen?.cancelled();
        setPasskeyFailed(byItself && failure === 'cancelled' ? null : failure);
        setPasskeyErrorName(errorName);
        if (failure === 'wrong') setWrongCount((n) => n + 1);
    }

    // after the pass-phrase: a new passkey for this device, in place of a new PIN (right from the click)
    async function chooseNewPasskey(pending?: PasskeyCandidate): Promise<void> {
        const check = phraseCheck.current;
        if (!check || !unlockWithNewPasskey) return;
        const ok = await (pending ? unlockWithNewPasskey(check, pending) : unlockWithNewPasskey(check)); // throws: the passkey screen says why
        if (!ok && mounted.current) {
            // the stored wallet changed meanwhile (another tab): its pass-phrase is asked for again
            phraseCheck.current = null;
            setPhraseWrong('changed');
            setStep('phrase');
        }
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
                setStep('passkey');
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
    // Back and Escape on "Forgot …?" go where its Cancel does; Tab stays in it
    const forgotBox = useRef<HTMLDivElement>(null);
    useBackCloses(step === 'forgot' && (() => setStep(forgotFrom)), false, forgotBox);

    if (step === 'phrase') {
        return <PassPhraseEntry
            title="Enter pass-phrase"
            mark={<VaultEmblem className="pin-dialog__mark" />}
            bare
            shake={wrongCount}
            intro={phraseReason === 'device'
                ? `This browser no longer has the key that lets your PIN open this wallet, for example because the site's data was cleared. Enter your pass-phrase, then choose ${unlockWithNewPasskey ? 'a passkey or a PIN' : 'a PIN'} for this device.`
                : phraseReason === 'passkey'
                ? `This browser can't use the wallet's passkey. Enter your pass-phrase, then choose ${unlockWithNewPasskey ? 'a passkey or a PIN' : 'a PIN'} for this device.`
                : `Enter your pass-phrase, then choose ${unlockWithNewPasskey ? 'a new passkey or a new PIN' : 'a new PIN'}.`}
            busy={blocked}
            status={checking ? 'Checking…' : reloading ? UPDATING
                : phraseWrong === 'wrong' ? 'Wrong pass-phrase. Try again.'
                : phraseWrong === 'changed' ? 'The wallet was changed in another tab. Enter its pass-phrase again.'
                : phraseFailed === 'newer' ? (quietNewer ? UPDATING : NEWER_VERSION_PIN_ERROR)
                : phraseFailed ? BROWSER_PHRASE_ERROR : undefined}
            statusError={(!!phraseWrong || !!phraseFailed) && !blocked && !quietNewer}
            onBack={phraseFrom === 'unlock' && pinUsable ? () => setStep('unlock')
                : hasPasskey ? () => { setPasskeyFailed(null); setStep('passkey'); }
                : pinUsable ? () => setStep('unlock') : undefined}
            submitLabel="Continue"
            kind={unlockOptions?.phraseKind ?? null}
            onEdit={() => { setPhraseWrong(null); setPhraseFailed(null); }}
            onTyped={setPhraseTyped}
            onSubmit={(p) => { setPhraseWrong(null); setPhraseFailed(null); void acceptPassPhrase(p); }}
            footer={
                <button className="pin-reset" disabled={blocked} onClick={() => forgot('phrase')}>
                    Forgot the pass-phrase too?
                </button>
            } />;
    }

    if (step === 'new-pin' && !newPinAfterPasskey) {
        const back = () => { phraseCheck.current = null; setStep('phrase'); };
        return <DeviceUnlockSetup
            title={phraseReason === 'forgot' ? (unlockWithNewPasskey ? 'Unlock from now on' : 'Choose a new PIN') : unlockWithNewPasskey ? 'Unlock on this device' : 'PIN for this device'}
            passkeyIntro={phraseReason === 'forgot'
                ? 'The pass-phrase was right. Create a passkey to unlock the wallet from now on, or choose a new PIN.'
                : 'The pass-phrase was right. Create a passkey to unlock the wallet on this device, or choose a PIN.'}
            pinIntro={phraseReason === 'forgot'
                ? 'The pass-phrase was right. Choose a new PIN for this wallet.'
                : 'The pass-phrase was right. Choose the PIN that unlocks the wallet on this device (it may be the one you had).'}
            passkeysHere={!!unlockWithNewPasskey}
            makePasskey={chooseNewPasskey}
            choosePin={chooseNewPin}
            // the wallet's own passkey is still on this device: it opens the wallet
            exists="This device already has a passkey for this wallet. Go back and unlock with it, or use a PIN instead."
            mark={<VaultEmblem className="pin-dialog__mark" />}
            bare
            hasPassPhrase
            onBack={back} />;
    }

    if (step === 'new-pin') {
        const what = 'The passkey was right.';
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
                setNewPinAfterPasskey(false);
                setStep('passkey');
            }}
            onDone={chooseNewPin} />;
    }

    // the other ways from the passkey: the PIN, the pass-phrase; with nothing else left, "Can't use …?"
    const passkeyFallback = pinUsable ? 'use the PIN' : hasPassPhrase ? 'use your pass-phrase' : 'try again';
    if (step === 'passkey') {
        const reasonIntro = lockReason ? LOCK_INTRO_PASSKEY[lockReason] : undefined;
        return <PassPhraseDialog
            title="Unlock with a passkey"
            mark={<VaultEmblem className="pin-dialog__mark" />}
            bare
            shake={wrongCount}
            busy={blocked}
            intro={!walletHasPin || pinUsable
                ? (reasonIntro ? `${reasonIntro} ${passkeyIntro()}` : passkeyIntro())
                : hasPassPhrase ? DEVICE_INTRO_PASSKEY : DEVICE_INTRO_PASSKEY_ONLY}
            status={passkeyWaiting ? 'Waiting for your passkey…' : checking ? 'Unlocking…' : quietNewer || reloading ? UPDATING
                : passkeyFailed ? passkeyFailureText(passkeyFailed, passkeyFallback, passkeyErrorName) : undefined}
            statusError={!!passkeyFailed && !blocked && !quietNewer}
            // one block: on a short landscape screen the dialog's footer is one grid cell
            footer={<div className="pin-dialog__links">
                {pinUsable && (
                    <button className="pin-reset" disabled={blocked} onClick={() => { setPasskeyFailed(null); setStep('unlock'); }}>
                        {OTHER_METHOD_LINK.pin}
                    </button>
                )}
                {hasPassPhrase && (
                    <button className="pin-reset" disabled={blocked} onClick={() => askPassPhrase(pinUsable ? 'forgot' : walletHasPin ? 'device' : 'passkey', 'passkey')}>
                        {pinUsable ? 'Forgot PIN? Use your pass-phrase' : 'Use your pass-phrase'}
                    </button>
                )}
                {!hasPassPhrase && !pinUsable && (
                    <button className="pin-reset" disabled={blocked} onClick={() => forgot('passkey')}>
                        Can’t use the passkey?
                    </button>
                )}
            </div>}>
            <div className="dialog__actions passkey-go">
                <button className="btn btn--p" disabled={blocked} onClick={() => { void acceptPasskey(); }}>
                    <PasskeyIcon />Use passkey
                </button>
            </div>
        </PassPhraseDialog>;
    }

    if (step === 'unlock' && !methods.includes('pin') && !walletHasPin) {
        // no PIN, and its passkey can't be used in this browser (nor a pass-phrase, or it would be asked for)
        return <PassPhraseDialog
            title="Unlock with a passkey"
            mark={<VaultEmblem className="pin-dialog__mark" />}
            bare
            intro={<CautionNote>This wallet unlocks with a passkey, and this browser can’t use passkeys. Open Cold Wallet in the browser where you made the passkey, such as {passkeyBrowsers()}.</CautionNote>}>
            {/* where the passkey button of the other passkey screens is (and their look on a phone on its side) */}
            <div className="dialog__actions passkey-go">
                <button className="btn" onClick={() => forgot('unlock')}>Can’t use the passkey?</button>
            </div>
        </PassPhraseDialog>;
    }

    if (step === 'unlock') {
        const others = methods.filter((m) => m !== 'pin' && (m !== 'passphrase' || hasPassPhrase) && (m !== 'passkey' || hasPasskey));
        // a PIN whose device key is gone, and nothing else that opens it here: said at once
        const intro = deviceKeyMissing && !hasPasskey && !hasPassPhrase ? DEVICE_KEY_GONE
            : lockReason !== 'device' ? LOCK_INTRO[lockReason ?? 'manual']
            : hasPasskey ? (hasPassPhrase ? DEVICE_INTRO_PASSKEY : DEVICE_INTRO_PASSKEY_ONLY)
            : hasPassPhrase ? LOCK_INTRO.device : DEVICE_KEY_GONE;
        return <PinDialog title="Enter PIN"
                          mark={<VaultEmblem className="pin-dialog__mark" />}
                          bare
                          shake={wrongCount}
                          intro={intro}
                          busy={blocked}
                          status={passkeyWaiting ? 'Waiting for your passkey…' : checking ? 'Unlocking…' : reloading ? UPDATING
                              : wrong ? 'Wrong PIN. Try again.'
                              : passkeyFailed ? passkeyFailureText(passkeyFailed, 'use the PIN', passkeyErrorName)
                              : failed === 'newer' ? (quietNewer ? UPDATING : NEWER_VERSION_PIN_ERROR)
                              : failed === 'device' ? DEVICE_KEY_GONE
                              : failed ? (hasPassPhrase ? BROWSER_PIN_ERROR_OR_PHRASE : BROWSER_PIN_ERROR) : undefined}
                          statusError={(wrong || !!failed || !!passkeyFailed) && !blocked && !quietNewer}
                          pin={entry}
                          setPin={(v) => { setEntry(v); if (v) { setWrong(false); setFailed(null); setPasskeyFailed(null); } }}
                          onAccept={acceptPinCode}
                          // one block: on a short landscape screen the dialog's footer is one grid cell
                          footer={<div className="pin-dialog__links">
                              {others.map((m) => (
                                  <button key={m} className="pin-reset" disabled={blocked}
                                          onClick={() => {
                                              setWrong(false);
                                              if (m === 'passkey') { setStep('passkey'); void acceptPasskey(); }
                                              else askPassPhrase('forgot', 'unlock');
                                          }}>
                                      {OTHER_METHOD_LINK[m]}
                                  </button>
                              ))}
                              {/* without a pass-phrase, nothing else replaces a forgotten PIN */}
                              {!hasPassPhrase && (
                                  <button className="pin-reset" disabled={blocked} onClick={() => forgot('unlock')}>
                                      Forgot PIN?
                                  </button>
                              )}
                          </div>} />;
    }

    // what still opens the wallet here, as "Without …"
    // (a PIN this browser can no longer use isn't one of them)
    const ways = [hasPasskey && 'a passkey', pinUsable && 'its PIN', hasPassPhrase && 'its pass-phrase'].filter((w): w is string => !!w);
    const without = ways.length > 1 ? `${ways.slice(0, -1).join(', ')} or ${ways[ways.length - 1]}` : ways[0] ?? 'its passkey';
    const offerPasskey = hasPasskey && !demo && forgotFrom !== 'passkey';
    return (
        <div className="scrim" style={{ zIndex: 80 }}>
            <div className="dialog pin-dialog pin-reset-confirm" ref={forgotBox} tabIndex={-1} role="alertdialog" aria-labelledby="pin-reset-title">
                <h3 id="pin-reset-title">{hasPassPhrase ? 'Forgot the pass-phrase too?' : forgotFrom === 'passkey' || !walletHasPin ? 'Can’t use the passkey?' : 'Forgot the PIN?'}</h3>
                {offerPasskey && (
                    <p className="data-desc">A passkey of this wallet still opens it ({passkeyWays()}).</p>
                )}
                <p className="data-desc">
                    {demo
                        ? "This is the demo: nothing in it is kept. A new demo starts, with new sample holdings."
                        : !hasPasskey && !hasPassPhrase && walletHasPin
                        ? "Without its PIN, the wallet on this device can't be opened. On the start screen you can "
                            + "create a new wallet or import one from a token. The locked wallet stays until you do, "
                            + "then it's permanently deleted from this device. Only its backup token, with the PIN of "
                            + "that token, can bring it back."
                        : `Without ${without}, the wallet on this device can't be opened. On the start screen you can `
                            + "create a new wallet or import one from a token. The locked wallet stays until you do, then it's "
                            + "permanently deleted from this device. Only a backup token, with what protects that token, can bring it back."}
                </p>
                <div className="dialog__actions">
                    {offerPasskey && (
                        <button className="btn btn--p passkey-first" onClick={() => { setPasskeyFailed(null); setStep('passkey'); }}>
                            <PasskeyIcon />Use a passkey
                        </button>
                    )}
                    <button className="btn" onClick={() => setStep(forgotFrom)}>Cancel</button>
                    <button className={offerPasskey ? 'btn' : 'btn btn--p'} onClick={startOver}>{demo ? 'Start a new demo' : 'Go to start screen'}</button>
                </div>
            </div>
        </div>
    );
}
