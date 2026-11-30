// components/passkey/DeviceUnlockSetup.tsx — how the wallet will be unlocked on this device: a passkey
// first where this browser can make one ("Create passkey"), or a PIN ("Use a PIN instead", then the
// PIN twice). Used for a new wallet, a backup being restored, and on the lock screen after the
// pass-phrase. Nothing is saved here: the caller makes the wallet with what was chosen.
import React, { useState, type ReactNode } from 'react';
import PinSetup from '../pin/PinSetup';
import type { PasskeyCandidate } from '../../services/passkey';
import NewPasskeyCard from './NewPasskeyCard';
import { NEW_PASSKEY_TEXT } from './passkeyText';
import useNewPasskey from './useNewPasskey';

export default function DeviceUnlockSetup({ title, pinIntro, passkeyIntro, passkeyNote, passkeysHere, makePasskey, choosePin, onBack, mark, bare, hasPassPhrase, demo, changed, exists }: {
    title: string;
    /** what the PIN screen says (why a PIN is being asked for) */
    pinIntro: string;
    /** what the passkey screen says first (why it is being asked for) */
    passkeyIntro: string;
    /** what it says last (what comes after, what to keep) */
    passkeyNote?: ReactNode;
    /** this browser can make a passkey: it comes first */
    passkeysHere: boolean;
    /** make a passkey and put it to use (right from the click); false: it no longer fits (`changed` is said) */
    makePasskey: (pending?: PasskeyCandidate) => Promise<void | boolean>;
    /** the PIN, confirmed: may return a promise (the keypad waits); rejects when the browser couldn't */
    choosePin: (pin: string) => void | Promise<void>;
    /** Back from the first screen; none when there is nowhere to go back to */
    onBack?: () => void;
    mark?: ReactNode;
    bare?: boolean;
    /** the wallet has a pass-phrase: a forgotten PIN isn't the end of it */
    hasPassPhrase?: boolean;
    demo?: boolean;
    changed?: string;
    /** what to say when this device already has a passkey for the wallet */
    exists?: string;
}) {
    const [usePin, setUsePin] = useState(!passkeysHere);
    const passkey = useNewPasskey(makePasskey, { fallback: 'use a PIN instead', changed, exists });

    if (usePin || !passkeysHere) {
        return <PinSetup
            title={title}
            intro={pinIntro}
            mark={mark}
            bare={bare}
            hasPassPhrase={hasPassPhrase}
            demo={demo}
            // back to the passkey, where this browser can make one
            onBack={passkeysHere ? () => setUsePin(false) : onBack}
            onDone={choosePin} />;
    }
    return <NewPasskeyCard
        title={title}
        mark={mark}
        bare={bare}
        onBack={onBack ? () => { passkey.leave(); onBack(); } : undefined}
        passkey={passkey}
        intro={<>
            <p>{passkeyIntro}</p>
            <p>{NEW_PASSKEY_TEXT}</p>
            {passkeyNote}
        </>}
        footer={
            <button className="pin-reset" disabled={passkey.busy} onClick={() => { passkey.leave(); setUsePin(true); }}>
                Use a PIN instead
            </button>
        } />;
}
