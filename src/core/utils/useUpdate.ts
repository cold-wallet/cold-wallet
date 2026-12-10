// useUpdate — brings a page left open up to date on the lock screen: it asks the site for a newer version
// and reloads into it, only where nothing would be lost and nobody is in the middle of anything.
//
// When it asks: as the wallet locks itself, as the page is left, every few minutes while it stays locked
// with nobody there, and each time someone comes back to it (then at once: a version that came out a
// minute after the last look isn't left for minutes more). A page just loaded is the newest for a moment.
// When it reloads: no passkey prompt is open, the wallet here is the stored one, and
// - the page is hidden: nobody can see it or be typing in it (the best time: back, it is new already),
//   with nothing typed or being checked on the lock screen (what was said about the last attempt may go:
//   nobody is reading it; a pass-phrase left as it was tried, or the PIN chosen and left with nothing
//   typed, once nobody has touched the page for minutes), or
// - it is shown, the lock screen is as a reload would show it, and nothing was begun since it was shown
//   (a digit of the PIN, the passkey button): what someone has begun is never interrupted. A newer version
//   found then waits, its files loaded, for the next time the page is left. One that waited for its time
//   (see below) and reloads by itself, at no event of the page, also waits for a page untouched a moment.
// - Data saved by a newer version (the lock screen says so, and to reload): at once, shown or not, once
//   nothing typed is left; the lock screen after it says the app was updated.
// Never more than once for each version in a tab (see update.ts), and not within minutes of a reload
// this tab can't remember (it asks, the reload waits): no reload can follow another for ever.
import { useEffect, useRef, useState } from 'react';
import { newerBuild, reloadedUnremembered, reloadInto } from './update';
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

/** What a reload would take away on the lock screen: 'busy' — something being typed (a digit, the
 *  pass-phrase), an attempt being checked, a step someone went to with the passkey or the pass-phrase (a
 *  new PIN or passkey after them, "Forgot …" too); 'left' — something left as it was, which someone may
 *  come back to: a pass-phrase in its field as it was tried (wrong, or not taken), there to fix a typo, or
 *  the PIN chosen instead of what it opened on, with nothing typed; 'message' — only what was said about the last attempt ("Wrong PIN"); 'pristine' — nothing;
 *  'newer' — the wallet was saved by a newer version, which a reload brings, and nothing typed is left. */
export type LockScreenState = 'pristine' | 'message' | 'left' | 'busy' | 'newer';

export default function useUpdate({ locked, lockReason, nothingToLose, screen = () => 'pristine', newerShown = () => false, passkeyAsked = () => false }: {
    /** the lock screen is shown */
    locked: boolean;
    lockReason: LockReason | null;
    /** asked right before reloading: what this page holds is stored */
    nothingToLose: () => boolean;
    /** asked right before reloading: what a reload would take away on the lock screen */
    screen?: () => LockScreenState;
    /** the lock screen says the wallet was saved by a newer version (also under a pass-phrase left as
     *  it was tried): the page after the reload says it was updated */
    newerShown?: () => boolean;
    /** the passkey was asked for by itself on this page already: the reloaded page doesn't again */
    passkeyAsked?: () => boolean;
}) {
    const now = useRef({ lockReason, nothingToLose, screen, newerShown, passkeyAsked });
    now.current = { lockReason, nothingToLose, screen, newerShown, passkeyAsked };
    // a page just loaded is the newest, for a moment
    const [loadedAt] = useState(Date.now);
    const checked = useRef({ at: loadedAt, failed: false });
    // reloaded with nothing remembered (by hand, or by an update the browser forgot): it asks as usual,
    // but doesn't reload before this; if that reload brought nothing new, it isn't repeated at each return
    const [reloadAfter] = useState(() => reloadedUnremembered() ? loadedAt + UPDATE_CHECK_EVERY : 0);
    // asks now, where it may (see the lock screen's 'newer')
    const checkNow = useRef<() => void>(() => undefined);
    // a newer version was found when the page couldn't be reloaded: the next chance doesn't wait
    const waiting = useRef(false);
    // an update asked for now (checkNow) is on its way: being looked for, asked again after a failed try,
    // or reloading into. Not while a version found waits out the minutes after a reload this tab can't
    // remember: a reload by hand brings it at once then (its files are loaded), so the screen says that.
    const [updating, setUpdating] = useState(false);
    const used = useRef(-Infinity);
    useEffect(() => {
        const onInput = () => { used.current = Date.now(); };
        INPUT.forEach((e) => window.addEventListener(e, onInput, { passive: true, capture: true }));
        return () => INPUT.forEach((e) => window.removeEventListener(e, onInput, { capture: true }));
    }, []);

    useEffect(() => {
        if (!locked) return;
        // begun: something was typed or pressed since the page was last shown (or since it locked)
        // wanted: asked for now (checkNow), to be done once the check on its way ends, or the pause allows
        let live = true, asking = false, begun = false, wanted = false;
        let takeBack: (() => void) | null = null; // while the page is being reloaded
        let later: ReturnType<typeof setTimeout> | undefined;
        const untouched = () => Date.now() - used.current > JUST_USED;
        const begin = () => {
            begun = true;
            if (takeBack) setUpdating(false);
            takeBack?.();
            takeBack = null;
        };
        const onInput = (e: Event) => { if (beginsSomething(e)) begin(); };
        // byItself: not at an event of the page (a return, the page left, the newer-version screen), but
        // when a version waited for its time: shown, it isn't reloaded within moments of a touch either
        const ready = (byItself = false) => {
            if (!live || passkeyPromptOpen() || !now.current.nothingToLose()) return false;
            const state = now.current.screen();
            return state === 'newer'
                || (state === 'message' && isHidden())
                || (state === 'left' && isHidden() && Date.now() - used.current >= UPDATE_CHECK_EVERY)
                || (state === 'pristine' && (isHidden() || (!begun && (!byItself || untouched()))));
        };
        // how long until it may ask again (0: now)
        const wait = (gap: number) => {
            const { at, failed } = checked.current;
            const passed = Date.now() - at;
            if (passed < 0) return 0; // the clock was set back
            // a version found already: asked again right away, but not before it may reload
            if (waiting.current) return Math.max(0, reloadAfter - Date.now());
            return Math.max(0, (failed ? Math.max(gap, UPDATE_RETRY_AFTER) : gap) - passed);
        };
        const check = async (gap: number, byItself = false) => {
            if (asking) return; // `wanted` is taken up as it ends
            if (!ready(byItself)) { wanted = false; setUpdating(false); return; }
            const left = wait(gap);
            if (left > 0) {
                if (wanted && later === undefined) later = setTimeout(() => { later = undefined; void check(0, true); }, left);
                if (waiting.current) setUpdating(false);
                return;
            }
            wanted = false;
            asking = true;
            try {
                const build = await newerBuild();
                checked.current = { at: Date.now(), failed: false };
                waiting.current = false;
                if (!build) { setUpdating(false); return; }
                const reloadIn = reloadAfter - Date.now();
                // into the version that saved the wallet: the lock screen after it says why it is shown again
                const reason = now.current.screen() === 'newer' || now.current.newerShown() ? 'updated' : now.current.lockReason;
                if (ready(byItself) && reloadIn <= 0) {
                    takeBack = reloadInto(build, reason, now.current.passkeyAsked());
                    if (!takeBack) setUpdating(false);
                } else {
                    waiting.current = true;
                    if (reloadIn > 0) wanted = true; // tried again as soon as it may reload
                    setUpdating(false);
                }
            } catch {
                // offline (a phone just woken up often is), or it broke off: asked again a little later, also
                // for a version found before (the next answer finds it again)
                checked.current = { at: Date.now(), failed: true };
                waiting.current = false;
                if (!wanted) setUpdating(false); // asked for meanwhile: tried again after the pause, still on its way
            } finally {
                asking = false;
                if (wanted) void check(0);
            }
        };
        const onShown = () => {
            if (isHidden()) {
                // left: what stays is what is on the screen (see LockScreenState), not what was pressed
                begun = false;
                void check(UPDATE_CHECK_EVERY);
            } else {
                void check(RETURN_CHECK_GAP);
            }
        };
        // nobody there for a while: the page hidden, or nobody touching it
        const onTick = () => { if (isHidden() || untouched()) void check(UPDATE_CHECK_EVERY); };
        if (untouched()) void check(UPDATE_CHECK_EVERY);
        INPUT.forEach((e) => window.addEventListener(e, onInput, { passive: true, capture: true }));
        // it may be asked for without a click; what is done with it, the page isn't told
        const noPrompt = onPasskeyPrompt(begin);
        document.addEventListener('visibilitychange', onShown);
        window.addEventListener('focus', onShown);
        window.addEventListener('pageshow', onShown);
        const timer = setInterval(onTick, UPDATE_CHECK_EVERY);
        checkNow.current = () => { wanted = true; setUpdating(true); void check(0); };
        return () => {
            live = false;
            setUpdating(false);
            clearTimeout(later);
            checkNow.current = () => undefined;
            begin(); // opened, or left for the start screen
            noPrompt();
            clearInterval(timer);
            INPUT.forEach((e) => window.removeEventListener(e, onInput, { capture: true }));
            document.removeEventListener('visibilitychange', onShown);
            window.removeEventListener('focus', onShown);
            window.removeEventListener('pageshow', onShown);
        };
    }, [locked, reloadAfter]); // reloadAfter: fixed as the page starts

    /** Asks the site now, where nothing is in the way (data saved by a newer version: the lock screen asks
     *  for a reload): once the check on its way ends, or the pause after a failed try is over. The same
     *  function each time. */
    const [askNow] = useState(() => () => checkNow.current());
    /** `updating`: what checkNow asked for is on its way (the lock screen says so in place of "reload") */
    return { checkNow: askNow, updating };
}
