// components/passkey/ConfirmWallet.tsx — "is it you?" while the wallet is open, before something that
// needs it (show saved keys, change the PIN or the pass-phrase, add a passkey). Any way the wallet
// opens with will do: a passkey first where this browser can use one, else the PIN; the others are
// links ("Use the PIN instead", "Use a passkey instead", "Use your pass-phrase instead"). The
// pass-phrase also stands in for a forgotten PIN.
import React, { useEffect, useRef, useState } from 'react';
import type Props from '../Props';
import type { PinCheck } from '../../services/UserDataService';
import PinDialog, { BROWSER_PIN_ERROR, NEWER_VERSION_PIN_ERROR } from '../pin/PinDialog';
import { PIN_MIN } from '../pin/PinPad';
import { NewerFormatError } from '../../services/PinVault';
import PassPhraseDialog from '../passphrase/PassPhraseDialog';
import PassPhraseEntry from '../passphrase/PassPhraseEntry';
import { BROWSER_PHRASE_ERROR } from '../passphrase/passPhraseText';
import { PasskeyIcon } from './PasskeyIcon';
import { PASSKEY_MARK } from './NewPasskeyCard';
import { PASSKEY_WAITING, PASSKEY_WRONG, passkeyErrorText } from './passkeyText';

type Way = 'pin' | 'passkey' | 'phrase';

/** The ways the open wallet can be confirmed with in this browser. */
export function confirmWays(props: Pick<Props, 'vaultInfo' | 'userDataHolder' | 'passkeysHere'>): Record<Way, boolean> {
    const info = props.vaultInfo;
    return {
        passkey: props.passkeysHere && !!info?.passkeys.length,
        pin: info ? !!info.pin : props.userDataHolder.pinCodeEncrypted,
        phrase: !!info?.hasPassPhrase,
    };
}

const LINK: Record<Way, string> = {
    pin: 'Use the PIN instead',
    passkey: 'Use a passkey instead',
    phrase: 'Use your pass-phrase instead',
};

export default function ConfirmWallet({ props, title, step, pinIntro, onBack, onChecked }: {
    props: Props;
    title: string;
    step?: string;
    /** what the PIN screen says above the keypad (otherwise its status line asks for the current PIN) */
    pinIntro?: string;
    onBack: () => void;
    onChecked: (check: PinCheck) => void;
}) {
    const ways = confirmWays(props);
    const [way, setWay] = useState<Way>(ways.passkey ? 'passkey' : ways.pin ? 'pin' : ways.phrase ? 'phrase' : 'pin');
    const [busy, setBusy] = useState(false);
    // why the last try didn't work: wrong, or this browser / a newer version (the text says which)
    const [failure, setFailure] = useState<{ text: string; wrong: boolean } | null>(null);
    const [waiting, setWaiting] = useState(false);
    const [shake, setShake] = useState(0);
    const [pin, setPin] = useState<string | null>(null);
    const mounted = useRef(true);
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

    function done(check: PinCheck | null, failed: string | null, wrongText: string) {
        if (!mounted.current) return;
        setBusy(false);
        setWaiting(false);
        if (check) { setFailure(null); onChecked(check); return; }
        setFailure(failed ? { text: failed, wrong: false } : { text: wrongText, wrong: true });
        if (!failed) setShake((n) => n + 1);
    }

    // Must start right from the click: the browser asks for a passkey only then.
    async function askPasskey() {
        if (busy) return;
        setWay('passkey');
        setBusy(true);
        setWaiting(true);
        setFailure(null);
        let check: PinCheck | null = null, failed: string | null = null;
        try {
            check = await props.verifyPasskey();
        } catch (e) {
            failed = passkeyErrorText(e, ways.pin ? 'use the PIN' : ways.phrase ? 'use your pass-phrase' : 'try again later');
        }
        done(check, failed, PASSKEY_WRONG);
    }

    async function checkPin() {
        if (busy || !pin || pin.length < PIN_MIN) return;
        setBusy(true);
        setFailure(null);
        let check: PinCheck | null = null, failed: string | null = null;
        try {
            check = await props.verifyPin(pin);
        } catch (e) {
            // the PIN unusable here: the wallet has locked
            failed = e instanceof NewerFormatError ? NEWER_VERSION_PIN_ERROR : BROWSER_PIN_ERROR;
        }
        if (mounted.current) setPin(null);
        done(check, failed, 'Wrong PIN. Try again.');
    }

    async function checkPhrase(phrase: string) {
        if (busy) return;
        setBusy(true);
        setFailure(null);
        let check: PinCheck | null = null, failed: string | null = null;
        try {
            check = await props.verifyPassPhrase(phrase);
        } catch (e) {
            failed = e instanceof NewerFormatError ? NEWER_VERSION_PIN_ERROR : BROWSER_PHRASE_ERROR;
        }
        done(check, failed, 'Wrong pass-phrase. Try again.');
    }

    function switchTo(next: Way) {
        if (next === 'passkey') { void askPasskey(); return; }
        setFailure(null);
        setPin(null);
        setWay(next);
    }
    const links = (
        <div className="pin-dialog__links">
            {(['passkey', 'pin', 'phrase'] as Way[]).filter((w) => w !== way && ways[w]).map((w) => (
                <button key={w} className="pin-reset" disabled={busy} onClick={() => switchTo(w)}>{LINK[w]}</button>
            ))}
        </div>
    );

    if (way === 'passkey') {
        return (
            <PassPhraseDialog
                title={title}
                step={step}
                mark={PASSKEY_MARK}
                onBack={onBack}
                busy={busy}
                shake={shake}
                intro={<p>Confirm with a passkey of this wallet: Face ID, Touch ID, a fingerprint or a security key.</p>}
                status={waiting ? PASSKEY_WAITING : busy ? 'Checking…' : failure?.text}
                statusError={!!failure && !busy}
                footer={links}
            >
                <div className="dialog__actions passkey-go">
                    <button className="btn btn--p" disabled={busy} onClick={() => { void askPasskey(); }}>
                        <PasskeyIcon />Use passkey
                    </button>
                </div>
            </PassPhraseDialog>
        );
    }

    if (way === 'phrase') {
        return (
            <PassPhraseEntry
                title={title}
                step={step}
                onBack={onBack}
                busy={busy}
                shake={shake}
                intro="Enter your pass-phrase."
                status={busy ? 'Checking…' : failure?.text}
                statusError={!!failure && !busy}
                kind={props.vaultInfo?.phraseKind ?? null}
                onEdit={() => setFailure(null)}
                onSubmit={(p) => { void checkPhrase(p); }}
                footer={links}
            />
        );
    }

    return (
        <PinDialog
            title={title}
            step={step}
            intro={pinIntro}
            onBack={onBack}
            busy={busy}
            shake={shake}
            status={waiting ? PASSKEY_WAITING : busy ? 'Checking…' : failure?.text ?? (pinIntro ? undefined : 'Enter your current PIN.')}
            statusError={!!failure && !busy}
            pin={pin}
            setPin={(v) => { setPin(v); if (v) setFailure(null); }}
            onAccept={() => { void checkPin(); }}
            footer={links}
        />
    );
}
