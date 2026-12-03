// useUpdate — brings a page left open up to date: when someone comes back to it, or when the wallet
// locked itself with nobody there, it asks the site for a newer version and reloads into it. Only while
// the wallet is locked and nobody has done anything there yet: once someone has (a digit of the PIN, the
// passkey button), not until it is locked again, and a reload the site hasn't answered yet is taken back.
import { useEffect, useRef } from 'react';
import { newerBuild, reloadInto } from './update';
import { onPasskeyPrompt, passkeyPromptOpen } from '../services/passkey';
import type { LockReason } from '../services/UserDataService';

/** The site is asked at most this often. */
export const UPDATE_CHECK_EVERY = 5 * 60_000;
/** It, or one of the new files, couldn't be had: not again sooner than this. */
export const UPDATE_RETRY_AFTER = 30_000;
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

export default function useUpdate({ locked, lockReason, nothingToLose }: {
    /** the lock screen is shown */
    locked: boolean;
    lockReason: LockReason | null;
    /** asked right before reloading: what this page holds is stored */
    nothingToLose: () => boolean;
}) {
    const now = useRef({ lockReason, nothingToLose });
    now.current = { lockReason, nothingToLose };
    // a page just loaded is the newest
    const checked = useRef({ at: Date.now(), wait: UPDATE_CHECK_EVERY });
    const used = useRef(-Infinity);
    useEffect(() => {
        const onInput = () => { used.current = Date.now(); };
        INPUT.forEach((e) => window.addEventListener(e, onInput, { passive: true, capture: true }));
        return () => INPUT.forEach((e) => window.removeEventListener(e, onInput, { capture: true }));
    }, []);

    useEffect(() => {
        if (!locked) return;
        let live = true, asking = false, touched = false;
        let takeBack: (() => void) | null = null; // while the page is being reloaded
        const begun = () => {
            touched = true;
            takeBack?.();
            takeBack = null;
        };
        const onInput = (e: Event) => { if (beginsSomething(e)) begun(); };
        const ready = () => live && !touched && !passkeyPromptOpen() && now.current.nothingToLose();
        const due = () => {
            const passed = Date.now() - checked.current.at;
            return passed >= checked.current.wait || passed < 0; // the clock was set back
        };
        const check = async () => {
            if (asking || !ready() || !due()) return;
            asking = true;
            try {
                const build = await newerBuild();
                checked.current = { at: Date.now(), wait: UPDATE_CHECK_EVERY };
                if (build && ready()) takeBack = reloadInto(build, now.current.lockReason);
            } catch {
                // offline (a phone just woken up often is), or it broke off: asked again at a later return
                checked.current = { at: Date.now(), wait: UPDATE_RETRY_AFTER };
            } finally {
                asking = false;
            }
        };
        const onShown = () => { if (document.visibilityState === 'visible') void check(); };
        if (Date.now() - used.current > JUST_USED) void check();
        INPUT.forEach((e) => window.addEventListener(e, onInput, { passive: true, capture: true }));
        // it may be asked for without a click; what is done with it, the page isn't told
        const noPrompt = onPasskeyPrompt(begun);
        document.addEventListener('visibilitychange', onShown);
        window.addEventListener('focus', onShown);
        window.addEventListener('pageshow', onShown);
        return () => {
            live = false;
            begun(); // opened, or left for the start screen
            noPrompt();
            INPUT.forEach((e) => window.removeEventListener(e, onInput, { capture: true }));
            document.removeEventListener('visibilitychange', onShown);
            window.removeEventListener('focus', onShown);
            window.removeEventListener('pageshow', onShown);
        };
    }, [locked]);
}
