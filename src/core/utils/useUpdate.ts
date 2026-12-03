// useUpdate — brings a page left open up to date: when someone comes back to it, or when the wallet
// locked itself with nobody there, it asks the site for a newer version and reloads into it. Only while
// nothing can be lost by that (`safe`) and nobody has begun anything there since.
import { useEffect, useRef } from 'react';
import { newerBuild, reloadInto } from './update';
import { passkeyPromptOpen } from '../services/passkey';
import type { LockReason } from '../services/UserDataService';

/** The site is asked at most this often. */
export const UPDATE_CHECK_EVERY = 5 * 60_000;
/** A lock this soon after a click or a key was asked for by someone who is there. */
const JUST_USED = 30_000;

// click and input too: a screen reader or autofill may send nothing else
const INPUT = ['pointerdown', 'keydown', 'touchstart', 'click', 'input'] as const;
const CONTROLS = 'button, a, input, textarea, select, label, summary, [role="button"], [contenteditable]';
const MODIFIERS = ['Meta', 'Control', 'Alt', 'AltGraph', 'Shift', 'CapsLock'];

/** Something was begun by this, which a reload would take away. Not by the keys that switch to another
 *  window or tab (Cmd+Tab: the page gets them as it is left), nor by a click next to everything, as one
 *  that only brings the window to the front. */
function beginsSomething(e: Event): boolean {
    if (e instanceof KeyboardEvent) return !e.metaKey && !e.ctrlKey && !e.altKey && !MODIFIERS.includes(e.key);
    return e.type === 'input' || (e.target instanceof Element && !!e.target.closest(CONTROLS));
}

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
        const onInput = (e: Event) => { if (beginsSomething(e)) touched = true; };
        const ready = () => live && !touched && !passkeyPromptOpen() && now.current.nothingToLose();
        const check = async () => {
            if (asking || !ready() || Date.now() - checked.current < UPDATE_CHECK_EVERY) return;
            asking = true;
            try {
                const build = await newerBuild();
                checked.current = Date.now();
                if (build && ready()) reloadInto(build, now.current.lockReason);
            } catch {
                // offline (a phone just woken up often is), or it broke off: asked again at the next return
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
