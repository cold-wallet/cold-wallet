// PinCodeOnLogin/useUnlockFlow.ts — the lock screen's steps: which way of unlocking it shows, what each
// attempt left, and where Back, Cancel and the links go (see PinCodeOnLogin).
import { useEffect, useRef, useState } from "react";
import { NewerFormatError } from "../../../services/PinVault";
import { DeviceKeyMissingError } from "../../../services/KeyVault";
import { PasskeyCancelledError, PasskeyPrfUnsupportedError, type PasskeyCandidate } from "../../../services/passkey";
import type { LockReason, PassPhraseCheck, PasskeyCheck, PasskeyOnOpen, UnlockOptions } from "../../../services/storedWallet";
import type { LockScreenState } from "../../../utils/useUpdate";
import { browserErrorName } from "../../passkey/passkeyText";
import useBackCloses from '../../../utils/useBackCloses';

type Step = 'unlock' | 'passkey' | 'phrase' | 'new-pin' | 'forgot';
/** why the pass-phrase is asked for: the PIN was forgotten, this browser can't use it any more, or
 *  the wallet has no PIN and its passkey can't be used */
type PhraseReason = 'forgot' | 'device' | 'passkey';
/** why a passkey didn't open the wallet */
export type PasskeyFailure = 'cancelled' | 'no-prf' | 'wrong' | 'changed' | 'browser' | 'newer';

/** why the last PIN couldn't open it: this browser failed, the data is from a newer version, or the
 *  PIN can't open it here any more and nothing else can (its device key is gone) */
type Failure = 'browser' | 'newer' | 'device' | null;

/** what the lock screen is given (see PinCodeOnLogin) */
export type LockScreenProps = {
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
    /** the site is asked for a newer version, this screen isn't seen yet: no passkey is asked for by itself */
    covered?: boolean,
};

export default function useUnlockFlow(props: LockScreenProps) {
    const { unlock, lockReason, startOver, demo = false, unlockOptions, checkPassPhrase, unlockWithPassPhrase, checkPasskey, unlockWithPasskey, unlockWithNewPasskey, passkeyOnOpen, onState, updating = false, reloading = false, covered = false } = props;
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
    // Opened (also by an update made as it opened; not locked by itself, by Lock or from another tab, where nobody
    // may be there or it would be unwanted): the passkey is asked for at once, once, where this device keeps it
    // itself; not before the site was asked for a newer version (`covered`). A tab opened
    // in the background asks once it is shown. Cancelled: the button, quietly, and not by itself again until
    // used from it; failed: as always.
    // Used up only when asked: an answer dropped (the screen gone, React's dev re-run) leaves it.
    const passkeyAsked = useRef(false);
    const now = useRef({ hasPasskey, step, checking, reloading });
    now.current = { hasPasskey, step, checking, reloading };
    useEffect(() => {
        if (passkeyAsked.current || !passkeyOnOpen || (lockReason && lockReason !== 'updated') || demo || !hasPasskey || covered) return;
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
    }, [hasPasskey, covered]);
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
    return { step, setStep, phraseReason, phraseFrom, forgotFrom, entry, setEntry, checking, wrong, setWrong,
        failed, setFailed, wrongCount, phraseWrong, setPhraseWrong, phraseFailed, setPhraseFailed,
        newPinAfterPasskey, setNewPinAfterPasskey, passkeyWaiting, passkeyFailed, setPasskeyFailed,
        passkeyErrorName, setPhraseTyped, methods, hasPassPhrase, hasPasskey, walletHasPin, pinUsable, phraseCheck,
        quietNewer, blocked, deviceKeyMissing, forgotBox, askPassPhrase, acceptPinCode, acceptPassPhrase,
        acceptPasskey, chooseNewPasskey, chooseNewPin, forgot, lockReason, startOver, demo, unlockOptions,
        unlockWithNewPasskey, reloading
    };
}
