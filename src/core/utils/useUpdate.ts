// useUpdate — brings a page left open up to date: when someone comes back to it, or when the wallet
// locked itself with nobody there, it asks the site for a newer version and reloads into it. Only while
// nothing can be lost by that (`safe`) and nobody has touched the page since.
import { useEffect, useRef } from 'react';
import { newerVersion, reloadInto } from './update';
import { passkeyPromptOpen } from '../services/passkey';
import type { LockReason } from '../services/UserDataService';

/** The site is asked at most this often. */
export const UPDATE_CHECK_EVERY = 5 * 60_000;
/** A lock this soon after a click or a key was asked for by someone who is there. */
const JUST_USED = 30_000;

// click and input too: a screen reader or autofill may send nothing else
const INPUT = ['pointerdown', 'keydown', 'touchstart', 'click', 'input'] as const;

export default function useUpdate({ safe, lockReason, nothingToLose }: {
    /** the lock screen or the empty start screen is shown */
    safe: boolean;
    lockReason: LockReason | null;
    /** asked right before reloading: what this page holds is stored */
    nothingToLose: () => boolean;
}) {
    const now = useRef({ lockReason, nothingToLose });
    now.current = { lockReason, nothingToLose };
    const checked = useRef(Date.now()); // a page just loaded is the newest
    const used = useRef(-Infinity);
    useEffect(() => {
        const onInput = () => { used.current = Date.now(); };
        INPUT.forEach((e) => window.addEventListener(e, onInput, { passive: true, capture: true }));
        return () => INPUT.forEach((e) => window.removeEventListener(e, onInput, { capture: true }));
    }, []);

    useEffect(() => {
        if (!safe) return;
        let live = true, asking = false, touched = false;
        const onInput = () => { touched = true; };
        const ready = () => live && !touched && !passkeyPromptOpen() && now.current.nothingToLose();
        const check = async () => {
            if (asking || !ready() || Date.now() - checked.current < UPDATE_CHECK_EVERY) return;
            asking = true;
            try {
                const version = await newerVersion();
                checked.current = Date.now();
                if (version && ready()) reloadInto(version, now.current.lockReason);
            } catch {
                // offline (a phone just woken up often is): asked again at the next return
            } finally {
                asking = false;
            }
        };
        const onShown = () => { if (document.visibilityState === 'visible') void check(); };
        if (Date.now() - used.current > JUST_USED) void check();
        INPUT.forEach((e) => window.addEventListener(e, onInput, { passive: true, capture: true }));
        document.addEventListener('visibilitychange', onShown);
        window.addEventListener('focus', onShown);
        window.addEventListener('pageshow', onShown);
        return () => {
            live = false;
            INPUT.forEach((e) => window.removeEventListener(e, onInput, { capture: true }));
            document.removeEventListener('visibilitychange', onShown);
            window.removeEventListener('focus', onShown);
            window.removeEventListener('pageshow', onShown);
        };
    }, [safe]);
}
