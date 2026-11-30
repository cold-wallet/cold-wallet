// components/passkey/NewPasskeyCard.tsx — the screen with the "Create passkey" button (then "Use the
// new passkey", when the browser needs that second step), in the look of the PIN and pass-phrase
// screens. What it does with the passkey is the caller's (see useNewPasskey).
import React, { type ReactNode } from 'react';
import PassPhraseDialog from '../passphrase/PassPhraseDialog';
import { PasskeyIcon, PasskeyMark } from './PasskeyIcon';
import type { NewPasskey } from './useNewPasskey';

export default function NewPasskeyCard({ title, step, intro, passkey, onBack, mark = <PasskeyMark />, bare, footer, busy }: {
    title: string;
    step?: string;
    intro: ReactNode;
    passkey: NewPasskey;
    onBack?: () => void;
    mark?: ReactNode;
    bare?: boolean;
    footer?: ReactNode;
    /** something else is under way (the screen around it) */
    busy?: boolean;
}) {
    const working = passkey.busy || !!busy;
    return (
        <PassPhraseDialog
            title={title}
            step={step}
            mark={mark}
            bare={bare}
            onBack={onBack}
            busy={working}
            intro={intro}
            status={passkey.status ?? undefined}
            statusError={passkey.statusError && !passkey.busy}
            footer={footer}
        >
            <div className="dialog__actions passkey-go">
                <button className="btn btn--p" disabled={working} onClick={passkey.go}>
                    <PasskeyIcon />{passkey.needsUse ? 'Use the new passkey' : 'Create passkey'}
                </button>
            </div>
        </PassPhraseDialog>
    );
}
