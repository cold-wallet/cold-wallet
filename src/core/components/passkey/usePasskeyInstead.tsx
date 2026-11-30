// components/passkey/usePasskeyInstead.tsx — "Use a passkey instead" under a PIN asked for while the
// wallet is open (to show saved keys, change the PIN or the pass-phrase, add a passkey): a passkey of
// the wallet stands in for the PIN.
import React, { useEffect, useRef, useState } from 'react';
import type Props from '../Props';
import type { PinCheck } from '../../services/UserDataService';
import { PASSKEY_WAITING, PASSKEY_WRONG, passkeyErrorText } from './passkeyText';

export interface PasskeyInstead {
    /** the link, when the wallet has a passkey this browser can use */
    link: React.ReactNode;
    /** what the passkey is doing or why it didn't work, for the status line */
    status: string | null;
    statusError: boolean;
    busy: boolean;
    /** forget the last status (the PIN is being typed) */
    clear: () => void;
}

export default function usePasskeyInstead(props: Props, onCheck: (check: PinCheck) => void, disabled = false): PasskeyInstead {
    const [busy, setBusy] = useState(false);
    const [status, setStatus] = useState<{ text: string; error: boolean } | null>(null);
    const mounted = useRef(true);
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
    const usable = props.passkeysHere && !!props.passPhraseInfo?.passkeys.length;

    // Must start right from the click: the browser asks for a passkey only then.
    async function use() {
        if (busy) return;
        setBusy(true);
        setStatus({ text: PASSKEY_WAITING, error: false });
        let check: PinCheck | null = null, error: unknown = null, failed = false;
        try {
            check = await props.verifyPasskey();
        } catch (e) {
            error = e;
            failed = true;
        }
        if (!mounted.current) return;
        setBusy(false);
        if (check) { setStatus(null); onCheck(check); return; }
        setStatus({ text: failed ? passkeyErrorText(error) : PASSKEY_WRONG, error: true });
    }

    return {
        link: usable
            ? <button className="pin-reset" disabled={busy || disabled} onClick={() => { void use(); }}>Use a passkey instead</button>
            : null,
        status: status?.text ?? null,
        statusError: !!status?.error,
        busy,
        clear: () => setStatus(null),
    };
}
