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
import React from "react";
import PinDialog, { BROWSER_PIN_ERROR, CautionNote, NEWER_VERSION_PIN_ERROR } from "../../pin/PinDialog";
import PinSetup from "../../pin/PinSetup";
import PassPhraseEntry from "../../passphrase/PassPhraseEntry";
import { BROWSER_PHRASE_ERROR } from "../../passphrase/passPhraseText";
import VaultEmblem from "../../vault/VaultEmblem";
import PassPhraseDialog from "../../passphrase/PassPhraseDialog";
import { PasskeyIcon } from "../../passkey/PasskeyIcon";
import DeviceUnlockSetup from "../../passkey/DeviceUnlockSetup";
import { passkeyBrowsers, passkeyWays } from "../../passkey/passkeyText";
import useUnlockFlow, { type LockScreenProps } from "./useUnlockFlow";
import { BROWSER_PIN_ERROR_OR_PHRASE, DEVICE_INTRO_PASSKEY, DEVICE_INTRO_PASSKEY_ONLY, DEVICE_KEY_GONE, LOCK_INTRO, LOCK_INTRO_PASSKEY,
    OTHER_METHOD_LINK, passkeyFailureText, passkeyIntro, UPDATING } from "./lockScreenText";

export default function PinCodeOnLogin({ props }: { props: LockScreenProps }) {
    const {
        step, setStep, phraseReason, phraseFrom, forgotFrom, entry, setEntry, checking, wrong, setWrong, failed,
        setFailed, wrongCount, phraseWrong, setPhraseWrong, phraseFailed, setPhraseFailed, newPinAfterPasskey,
        setNewPinAfterPasskey, passkeyWaiting, passkeyFailed, setPasskeyFailed, passkeyErrorName, setPhraseTyped,
        methods, hasPassPhrase, hasPasskey, walletHasPin, pinUsable, phraseCheck, quietNewer, blocked,
        deviceKeyMissing, forgotBox, askPassPhrase, acceptPinCode, acceptPassPhrase, acceptPasskey,
        chooseNewPasskey, chooseNewPin, forgot, lockReason, startOver, demo, unlockOptions, unlockWithNewPasskey,
        reloading
    } = useUnlockFlow(props);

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
