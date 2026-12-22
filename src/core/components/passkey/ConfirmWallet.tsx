// components/passkey/ConfirmWallet.tsx — "is it you?" while the wallet is open, before something that
// needs it (show saved keys, change the PIN or the pass-phrase, add a passkey). Any way the wallet
// opens with will do: a passkey first where this browser can use one, else the PIN; the others are
// links ("Use the PIN instead", "Use a passkey instead", "Use your pass-phrase instead"). The
// pass-phrase also stands in for a forgotten PIN.
import React, { useEffect, useRef, useState } from 'react';
import type Props from '../Props';
import type { PinCheck } from '../../services/UserDataService';
import PinDialog, { BROWSER_PIN_ERROR, CautionNote, NEWER_VERSION_PIN_ERROR } from '../pin/PinDialog';
import { PIN_MIN } from '../pin/PinPad';
import { NewerFormatError } from '../../services/PinVault';
import PassPhraseDialog from '../passphrase/PassPhraseDialog';
import PassPhraseEntry from '../passphrase/PassPhraseEntry';
import { BROWSER_PHRASE_ERROR } from '../passphrase/passPhraseText';
import { PasskeyIcon, PasskeyMark } from './PasskeyIcon';
import { PASSKEY_WAITING, PASSKEY_WRONG, passkeyErrorText, passkeyWays } from './passkeyText';

import { confirmWays, type Way, type WalletWaysProps } from './walletWays';

/** What ConfirmWallet reads of the app. */
export type ConfirmWalletProps = WalletWaysProps & Pick<Props, 'verifyPin' | 'verifyPassPhrase' | 'verifyPasskey'>;

const LINK: Record<Way, string> = {
    pin: 'Use the PIN instead',
    passkey: 'Use a passkey instead',
    phrase: 'Use your pass-phrase instead',
};

export default function ConfirmWallet({ props, title, step, purpose, onBack, onChecked }: {
    props: ConfirmWalletProps;
    title: string;
    step?: string;
    /** what it is for, said on every way ("to show the Binance keys"); otherwise the PIN screen's status
     *  line asks for the current PIN */
    purpose?: string;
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

    // Nothing it opens with can be used here: only a wallet with passkeys alone, in a browser that says it
    // can't use them (it is always locked with something when this is asked for). No keypad: there is no PIN.
    if (!ways.passkey && !ways.pin && !ways.phrase) {
        return (
            <PassPhraseDialog
                title={title}
                mark={<PasskeyMark />}
                onBack={onBack}
                intro={<CautionNote>This wallet is confirmed with its passkey, and this browser says it can’t use passkeys right now. Reload the page and try again.</CautionNote>}
            >
                <div className="dialog__actions">
                    <button className="btn" onClick={onBack}>Close</button>
                </div>
            </PassPhraseDialog>
        );
    }

    if (way === 'passkey') {
        return (
            <PassPhraseDialog
                title={title}
                step={step}
                mark={<PasskeyMark />}
                onBack={onBack}
                busy={busy}
                shake={shake}
                intro={<p>Confirm with a passkey of this wallet{purpose ? ` ${purpose}` : ''}: {passkeyWays()}.</p>}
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
                intro={`Enter your pass-phrase${purpose ? ` ${purpose}` : ''}.`}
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
            intro={purpose ? `Enter your PIN ${purpose}.` : undefined}
            onBack={onBack}
            busy={busy}
            shake={shake}
            status={waiting ? PASSKEY_WAITING : busy ? 'Checking…' : failure?.text ?? (purpose ? undefined : 'Enter your current PIN.')}
            statusError={!!failure && !busy}
            pin={pin}
            setPin={(v) => { setPin(v); if (v) setFailure(null); }}
            onAccept={() => { void checkPin(); }}
            footer={links}
        />
    );
}
