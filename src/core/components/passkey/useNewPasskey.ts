// components/passkey/useNewPasskey.ts — making a passkey from a button: what it is doing, why it
// didn't work, and the second step some browsers need (the passkey just made gives its secret only
// when it is used: "Use the new passkey", from another click). Used wherever a passkey is made: a new
// wallet, a restored backup, the lock screen after the pass-phrase, Settings → Passkeys.
import { useEffect, useRef, useState } from 'react';
import { forgetPasskey, PasskeyCancelledError, PasskeyExistsError, PasskeyNeedsUseError, type PasskeyCandidate } from '../../services/passkey';
import { PASSKEY_WAITING, passkeyErrorText } from './passkeyText';

export const PASSKEY_ONE_MORE_STEP = 'One more step: use the new passkey once, so it can unlock the wallet.';

export interface NewPasskey {
    /** start making it (or using the one just made): call it right from the click */
    go: () => void;
    busy: boolean;
    status: string | null;
    statusError: boolean;
    /** the passkey is made: it must be used once more ("Use the new passkey") */
    needsUse: boolean;
    /** leave: a passkey made but not used yet is let go */
    leave: () => void;
    /** forget the last status */
    clear: () => void;
}

/**
 * `make` makes the passkey and puts it to use (with the one made a moment ago, `pending`, on the
 * second step); it resolves false when that no longer fits (the wallet changed meanwhile: `changed`
 * is then said). `fallback`: what else the user can do, for the error texts; `exists`: what to say
 * when this device already has a passkey for the wallet, where that calls for more than the usual.
 */
export default function useNewPasskey(
    make: (pending?: PasskeyCandidate) => Promise<void | boolean>,
    { fallback, changed, exists, onDone }: { fallback: string; changed?: string; exists?: string; onDone?: () => void },
): NewPasskey {
    const [busy, setBusy] = useState(false);
    const [status, setStatus] = useState<{ text: string; error: boolean } | null>(null);
    const pending = useRef<PasskeyCandidate | null>(null);
    const [needsUse, setNeedsUse] = useState(false);
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
            if (pending.current) forgetPasskey(pending.current.cred);
        };
    }, []);

    function letGo() {
        if (pending.current) forgetPasskey(pending.current.cred);
        pending.current = null;
        setNeedsUse(false);
    }

    async function go() {
        if (busy) return;
        setBusy(true);
        setStatus({ text: PASSKEY_WAITING, error: false });
        try {
            const ok = await (pending.current ? make(pending.current) : make());
            // used (or let go by `make`): either way, nothing is pending any more
            pending.current = null;
            if (!mounted.current) return;
            setNeedsUse(false);
            if (ok === false) { setStatus({ text: changed ?? passkeyErrorText(null, fallback, true), error: true }); return; }
            setStatus(null);
            onDone?.();
        } catch (e) {
            if (e instanceof PasskeyNeedsUseError) {
                // gone meanwhile: nothing will use it, and the unmount has already let go of what it knew
                if (!mounted.current) { forgetPasskey(e.pending.cred); return; }
                pending.current = e.pending;
                setNeedsUse(true);
                setStatus({ text: PASSKEY_ONE_MORE_STEP, error: false });
                return;
            }
            // the passkey made a moment ago is kept only for another try at using it (a cancelled
            // prompt); after anything else it was let go, or can't open the wallet: the next try makes
            // a new one
            if (!(e instanceof PasskeyCancelledError)) letGo();
            if (mounted.current) setStatus({ text: e instanceof PasskeyExistsError && exists ? exists : passkeyErrorText(e, fallback, true), error: true });
        } finally {
            if (mounted.current) setBusy(false);
        }
    }

    return {
        go: () => { void go(); },
        busy,
        status: status?.text ?? null,
        statusError: !!status?.error,
        needsUse,
        leave: () => { letGo(); setStatus(null); },
        clear: () => setStatus(null),
    };
}
