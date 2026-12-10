// useUpdate — brings a page left open up to date on the lock screen: it asks the site for a newer version
// and reloads into it, only where nothing would be lost and nobody is in the middle of anything.
//
// When it asks: as the wallet locks itself, as the page is left, every few minutes while it stays locked
// with nobody there, and each time someone comes back to it (then at once: a version that came out a
// minute after the last look isn't left for minutes more). A page just loaded is the newest for a moment.
// When it reloads: the lock screen is as a reload would show it (no digit, no pass-phrase, nothing said
// about an attempt, none being checked), no passkey prompt is open, the wallet here is the stored one, and
// - the page is hidden: nobody can see it or be typing in it (the best time: back, it is new already), or
// - it is shown, and nothing was begun since it was (a digit of the PIN, the passkey button): what someone
//   has begun is never interrupted. A newer version found then waits, its files loaded, for the next time
//   the page is left (or nobody touches it for a while).
// Never more than once for each version in a tab (see update.ts): no reload can follow another for ever.
import { useEffect, useRef } from 'react';
import { newerBuild, reloadInto } from './update';
import { onPasskeyPrompt, passkeyPromptOpen } from '../services/passkey';
import type { LockReason } from '../services/UserDataService';

/** The site is asked at most this often while the page stays as it is (locked, with nobody there). */
export const UPDATE_CHECK_EVERY = 5 * 60_000;
/** ...and at most this often as someone comes back to it: the events of one return come together, and a
 *  tab switched to and from again and again doesn't ask each time. */
export const RETURN_CHECK_GAP = 15_000;
/** It, or one of the new files, couldn't be had: not again sooner than this. */
export const UPDATE_RETRY_AFTER = 30_000;
/** A click or a key this recent: someone is there (a lock this soon after one was asked for by them; a
 *  shown page touched this recently isn't reloaded under their hands). */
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

const isHidden = () => document.visibilityState === 'hidden';

export default function useUpdate({ locked, lockReason, nothingToLose, pristine = () => true, passkeyAsked = () => false }: {
    /** the lock screen is shown */
    locked: boolean;
    lockReason: LockReason | null;
    /** asked right before reloading: what this page holds is stored */
    nothingToLose: () => boolean;
    /** asked right before reloading: the lock screen is as a reload would show it */
    pristine?: () => boolean;
    /** the passkey was asked for by itself on this page already: the reloaded page doesn't again */
    passkeyAsked?: () => boolean;
}) {
    const now = useRef({ lockReason, nothingToLose, pristine, passkeyAsked });
    now.current = { lockReason, nothingToLose, pristine, passkeyAsked };
    // a page just loaded is the newest, for a moment
    const checked = useRef({ at: Date.now(), failed: false });
    // a newer version was found when the page couldn't be reloaded: the next chance doesn't wait
    const waiting = useRef(false);
    const used = useRef(-Infinity);
    useEffect(() => {
        const onInput = () => { used.current = Date.now(); };
        INPUT.forEach((e) => window.addEventListener(e, onInput, { passive: true, capture: true }));
        return () => INPUT.forEach((e) => window.removeEventListener(e, onInput, { capture: true }));
    }, []);

    useEffect(() => {
        if (!locked) return;
        // begun: something was typed or pressed since the page was last shown (or since it locked)
        let live = true, asking = false, begun = false;
        let takeBack: (() => void) | null = null; // while the page is being reloaded
        const begin = () => {
            begun = true;
            takeBack?.();
            takeBack = null;
        };
        const onInput = (e: Event) => { if (beginsSomething(e)) begin(); };
        const ready = () => live && !passkeyPromptOpen() && now.current.pristine() && now.current.nothingToLose()
            && (isHidden() || !begun);
        const due = (gap: number) => {
            if (waiting.current) return true;
            const passed = Date.now() - checked.current.at;
            const wait = checked.current.failed ? Math.max(gap, UPDATE_RETRY_AFTER) : gap;
            return passed >= wait || passed < 0; // the clock was set back
        };
        const check = async (gap: number) => {
            if (asking || !ready() || !due(gap)) return;
            asking = true;
            try {
                const build = await newerBuild();
                checked.current = { at: Date.now(), failed: false };
                waiting.current = false;
                if (!build) return;
                if (ready()) takeBack = reloadInto(build, now.current.lockReason, now.current.passkeyAsked());
                else waiting.current = true;
            } catch {
                // offline (a phone just woken up often is), or it broke off: asked again a little later
                checked.current = { at: Date.now(), failed: true };
            } finally {
                asking = false;
            }
        };
        const onShown = () => {
            if (isHidden()) {
                // left: what stays is what is on the screen (see pristine), not what was pressed
                begun = false;
                void check(UPDATE_CHECK_EVERY);
            } else {
                void check(RETURN_CHECK_GAP);
            }
        };
        // nobody there for a while: the page hidden, or nobody touching it
        const onTick = () => { if (isHidden() || Date.now() - used.current > JUST_USED) void check(UPDATE_CHECK_EVERY); };
        if (Date.now() - used.current > JUST_USED) void check(UPDATE_CHECK_EVERY);
        INPUT.forEach((e) => window.addEventListener(e, onInput, { passive: true, capture: true }));
        // it may be asked for without a click; what is done with it, the page isn't told
        const noPrompt = onPasskeyPrompt(begin);
        document.addEventListener('visibilitychange', onShown);
        window.addEventListener('focus', onShown);
        window.addEventListener('pageshow', onShown);
        const timer = setInterval(onTick, UPDATE_CHECK_EVERY);
        return () => {
            live = false;
            begin(); // opened, or left for the start screen
            noPrompt();
            clearInterval(timer);
            INPUT.forEach((e) => window.removeEventListener(e, onInput, { capture: true }));
            document.removeEventListener('visibilitychange', onShown);
            window.removeEventListener('focus', onShown);
            window.removeEventListener('pageshow', onShown);
        };
    }, [locked]);
}
