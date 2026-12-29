// useUpdate — brings a page left open up to date on the lock screen: it asks the site for a newer version
// and reloads into it, only where nothing would be lost and nobody is in the middle of anything.
//
// When it asks: as the wallet locks itself, as the page is left, every few minutes while it stays locked
// with nobody there, and each time someone comes back to it (also told by a timer that comes late: the
// device slept) (then at once: a version that came out a
// minute after the last look isn't left for minutes more). A page just loaded is the newest for a moment.
// The lock screen waits for the site before it shows the PIN or asks for the passkey (`cover`: only the shield is
// shown): as the page opens, as someone comes back to it and as the wallet locks. For a second at most, and not
// where there is nothing to wait for (asked a moment ago, offline, a page just reloaded, something begun on the
// lock screen). A newer version found in that time is reloaded into at once: there is nothing to type on yet, so
// nothing typed can be lost. Not found in time: the PIN, and no reload under it; the version waits, and is
// reloaded into at the next return without looking for it first. A key pressed meanwhile (a digit counts) shows
// the PIN at once, and the version waits too.
// When it reloads: no passkey prompt is open, the wallet here is the stored one, and
// - the page is hidden: nobody can see it or be typing in it (the best time: back, it is new already),
//   with nothing typed or being checked on the lock screen (what was said about the last attempt may go:
//   nobody is reading it; a pass-phrase left as it was tried, or the PIN chosen and left with nothing
//   typed, once nobody has touched the page for minutes), or
// - it is shown, the lock screen is as a reload would show it, and nobody has come back to it or touched
//   it for minutes (a tab left open on a screen nobody looks at), or
// - it is shown with only the shield (see above). Not once the PIN is there: someone is about to type it, and a reload on its way can't be taken back for sure (window.stop() doesn't
//   always stop it on a phone, on a slow connection it takes seconds, and the page reloads under the PIN
//   just typed). A newer version found then waits, its files loaded, for the page to be left or come back to.
//   A reload begun while the page was hidden (a phone may hold it back until the page is shown again) and
//   still on its way as it is shown is left to come: the lock screen says it is updating and takes nothing
//   typed meanwhile, so no PIN is typed into a page about to go. Taken back only if it hasn't come in a
//   few seconds.
// - Data saved by a newer version (the lock screen says so, and to reload): at once, shown or not, once
//   nothing typed is left; the lock screen after it says the app was updated.
// Never more than once for each version in a tab (see update.ts), and not within minutes of a reload
// this tab can't remember (it asks, the reload waits): no reload can follow another for ever.
import { useEffect, useRef, useState } from 'react';
import { hasVersion, newerBuild, openedNotReloaded, reloadedUnremembered, reloadInto } from './update';
import { onPasskeyPrompt, passkeyPromptOpen } from '../services/passkey';
import type { LockReason } from '../services/storedWallet';

/** The site is asked at most this often while the page stays as it is (locked, with nobody there). */
export const UPDATE_CHECK_EVERY = 5 * 60_000;
/** ...and at most this often as someone comes back to it: the events of one return come together, and a
 *  tab switched to and from again and again doesn't ask each time. */
export const RETURN_CHECK_GAP = 15_000;
/** It, or one of the new files, couldn't be had: not again sooner than this. */
export const UPDATE_RETRY_AFTER = 30_000;
/** A click or a key this recent: someone is there (a lock this soon after one was asked for by them). */
const JUST_USED = 30_000;
/** A shown page is reloaded only once nobody has come back to it, or touched it, for this long. */
export const SHOWN_QUIET = UPDATE_CHECK_EVERY;
/** A timer this late on a shown page: the device slept (a phone put away, a laptop shut), and someone
 *  is back now. A hidden page's timers may be held back a minute anyway. */
const SLEPT_AFTER = 60_000;
/** A reload on its way as the page is shown: this long for it to come, before it is taken back. */
export const RELOAD_LANDS_IN = 10_000;
/** The PIN (or the passkey) waits at most this long for the site to say whether there is a newer version. */
export const CHECK_WAITS = 1_000;
/** ...with nothing said about it for this long: the answer usually comes sooner. */
export const CHECK_SAID_AFTER = 300;
/** ...and for the files of one found, at most this long. */
export const FILES_WAIT = 5_000;

/** What the lock screen shows in place of the PIN: only the shield ('quiet'), and what is being done. */
export type UpdateCover = 'quiet' | 'checking' | 'updating';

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

export default function useUpdate({ locked, locking = false, lockReason, nothingToLose, screen = () => 'pristine', newerShown = () => false, passkeyAsked = () => false }: {
    /** the lock screen is shown */
    locked: boolean;
    /** the doors are closing, it is about to be: the site is asked meanwhile */
    locking?: boolean;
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
    const [loadedAt] = useState(Date.now);
    // a page just reloaded is the newest, for a moment; one opened may be an old copy
    const [checkedAt] = useState(() => openedNotReloaded() ? -Infinity : loadedAt);
    const checked = useRef({ at: checkedAt, failed: false });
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
    // a reload begun while the page was hidden, on its way as it is shown: the lock screen waits for it
    const [landing, setLanding] = useState(false);
    // this browser can't remember a reload: none is made, and the PIN doesn't wait for one
    const unable = useRef(!hasVersion());
    // asked as the doors were closing: taken up once locked
    const early = useRef<Promise<number | null> | null>(null);
    // a newer version was found, its files are on their way
    const filesComing = useRef(false);
    const onFound = useRef<() => void>(() => undefined);
    const [ask] = useState(() => () => {
        filesComing.current = false;
        return newerBuild(undefined, () => { filesComing.current = true; onFound.current(); });
    });
    // how long until the site may be asked again (0: now)
    const wait = (gap: number) => {
        const { at, failed } = checked.current;
        const passed = Date.now() - at;
        if (passed < 0) return 0; // the clock was set back
        // a version found already: asked again right away, but not before it may reload
        if (waiting.current) return Math.max(0, reloadAfter - Date.now());
        return Math.max(0, (failed ? Math.max(gap, UPDATE_RETRY_AFTER) : gap) - passed);
    };
    // whether the PIN is worth holding back: there is something to ask, and a reload may follow
    const worthWaiting = () => !unable.current && navigator.onLine !== false && reloadAfter <= Date.now()
        && (!!early.current || wait(RETURN_CHECK_GAP) === 0);
    const waitNow = useRef({ wait, worthWaiting });
    waitNow.current = { wait, worthWaiting };
    // Decided with the render that locks, so the PIN isn't there for a frame first.
    const coverAsLocked = (): UpdateCover | null => !locked || !worthWaiting() ? null : waiting.current ? 'updating' : 'quiet';
    const [cover, setCover] = useState<UpdateCover | null>(coverAsLocked);
    const [wasLocked, setWasLocked] = useState(locked);
    if (locked !== wasLocked) {
        setWasLocked(locked);
        setCover(coverAsLocked());
    }
    const used = useRef(-Infinity);
    useEffect(() => {
        const onInput = () => { used.current = Date.now(); };
        INPUT.forEach((e) => window.addEventListener(e, onInput, { passive: true, capture: true }));
        return () => INPUT.forEach((e) => window.removeEventListener(e, onInput, { capture: true }));
    }, []);

    useEffect(() => {
        const { worthWaiting: worth } = waitNow.current;
        if (!locking || waiting.current || early.current || !worth()) return;
        const asked = ask();
        early.current = asked;
        asked.catch(() => undefined); // taken up as it locks
    }, [locking, ask]);

    useEffect(() => {
        if (!locked) return;
        // begun: something was typed or pressed since the page was last shown (or since it locked)
        // wanted: asked for now (checkNow), to be done once the check on its way ends, or the pause allows
        let live = true, asking = false, begun = false, wanted = false;
        let takeBack: (() => void) | null = null; // while the page is being reloaded
        let later: ReturnType<typeof setTimeout> | undefined;
        // while a reload on its way as the page was shown is waited for
        let lands: ReturnType<typeof setTimeout> | undefined;
        // when someone last came back to the page (it was shown, or the window brought to the front; or
        // it was loaded). Not as it locks: one that locks itself nobody is looking at
        let shownAt = loadedAt;
        // the PIN is held back on a page someone looks at, until the site answers
        let holding = false;
        // only the shield is shown (also left like that, for the next return)
        let covered = false;
        let saidIn: ReturnType<typeof setTimeout> | undefined;
        let holdEnds: ReturnType<typeof setTimeout> | undefined;
        let drawn = 0;
        const show = (what: UpdateCover | null) => { covered = what !== null; setCover(what); };
        const stopHolding = () => { holding = false; clearTimeout(saidIn); clearTimeout(holdEnds); };
        const uncover = () => { stopHolding(); show(null); };
        const untouched = () => Date.now() - used.current > JUST_USED;
        const quiet = () => Date.now() - Math.max(used.current, shownAt) >= SHOWN_QUIET;
        const stopReload = () => {
            if (takeBack) setUpdating(false);
            takeBack?.();
            takeBack = null;
            clearTimeout(lands);
            lands = undefined;
            setLanding(false);
        };
        const begin = () => {
            begun = true;
            // (waited for: nothing typed is taken meanwhile)
            if (lands !== undefined) return;
            stopReload();
            if (covered) uncover();
        };
        const onInput = (e: Event) => { if (beginsSomething(e)) begin(); };
        // whether it may ask the site (a version found then waits, its files loaded), or reload (`reload`)
        const ready = (reload = false) => {
            if (!live || passkeyPromptOpen() || !now.current.nothingToLose()) return false;
            const state = now.current.screen();
            return state === 'newer'
                || (state === 'message' && isHidden())
                || (state === 'left' && isHidden() && Date.now() - used.current >= UPDATE_CHECK_EVERY)
                || (state === 'pristine' && (isHidden() || (!begun && (!reload || holding || quiet()))));
        };
        // a reload on its way on a page someone sees: nothing typed is taken meanwhile; one that doesn't come
        // is taken back, and the version waits for the next time the page is left
        const land = () => {
            stopHolding();
            setLanding(true);
            show('updating');
            lands = setTimeout(() => { lands = undefined; stopReload(); waiting.current = true; uncover(); }, RELOAD_LANDS_IN);
        };
        const sayUpdating = () => {
            clearTimeout(saidIn);
            clearTimeout(holdEnds);
            show('updating');
            holdEnds = setTimeout(uncover, FILES_WAIT);
        };
        /** Holds the PIN back until the site answers, where that is worth it; else the PIN is shown. */
        const hold = () => {
            if (holding || takeBack) return;
            const { worthWaiting: worth } = waitNow.current;
            if (now.current.screen() !== 'pristine' || !ready() || !(asking || worth())) { uncover(); return; }
            holding = true;
            if (waiting.current || filesComing.current) sayUpdating();
            else {
                show('quiet');
                saidIn = setTimeout(() => show('checking'), CHECK_SAID_AFTER);
                holdEnds = setTimeout(uncover, CHECK_WAITS);
            }
            void check(RETURN_CHECK_GAP);
            if (!asking && !takeBack) uncover();
        };
        /** Left: the shield alone is what whoever comes back sees first, not a keypad that goes. */
        const coverLeft = () => {
            if (lands !== undefined) return;
            stopHolding();
            if (!unable.current && now.current.screen() === 'pristine' && now.current.nothingToLose() && !passkeyPromptOpen()) {
                show('quiet');
                cancelAnimationFrame(drawn);
                drawn = requestAnimationFrame(onDrawn);
            }
        };
        // A page is drawn only while someone can see it: back, also where the browser doesn't say so (an app's own
        // may not), so the shield is never left there with nothing coming after it
        const onDrawn = () => {
            if (!live || !covered || holding) return;
            if (isHidden()) drawn = requestAnimationFrame(onDrawn);
            else cameBack();
        };
        onFound.current = () => { if (holding) sayUpdating(); };
        const check = async (gap: number) => {
            // (a reload on its way: nothing to ask, and its take-back is kept)
            if (asking || takeBack) return; // `wanted` is taken up as it ends
            if (!ready()) { wanted = false; setUpdating(false); return; }
            const left = early.current ? 0 : waitNow.current.wait(gap);
            if (left > 0) {
                if (wanted && later === undefined) later = setTimeout(() => { later = undefined; void check(0); }, left);
                if (waiting.current) setUpdating(false);
                return;
            }
            wanted = false;
            asking = true;
            try {
                const asked = early.current ?? ask();
                early.current = null;
                const build = await asked;
                checked.current = { at: Date.now(), failed: false };
                waiting.current = false;
                if (!build) { setUpdating(false); return; }
                const reloadIn = reloadAfter - Date.now();
                // into the version that saved the wallet: the lock screen after it says why it is shown again
                // (also where "Updating…" was seen)
                const newer = now.current.screen() === 'newer' || now.current.newerShown();
                const before = now.current.lockReason;
                if (ready(true) && reloadIn <= 0) {
                    // the page after it asks for the passkey by itself only where this one, just opened, would have
                    const asked = now.current.passkeyAsked() || newer || (holding && before !== null);
                    takeBack = reloadInto(build, newer || holding ? 'updated' : before, asked);
                    if (!takeBack) {
                        setUpdating(false);
                        unable.current = true;
                    } else if (holding) land();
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
                filesComing.current = false;
                if (live && holding && !takeBack) uncover();
                if (wanted) void check(0);
            }
        };
        const onShown = () => {
            if (isHidden()) {
                // left: what stays is what is on the screen (see LockScreenState), not what was pressed
                begun = false;
                coverLeft();
                void check(UPDATE_CHECK_EVERY);
            } else {
                cameBack();
            }
        };
        // someone is back: a reload begun while nobody saw the page, still on its way, is waited for
        const cameBack = () => {
            shownAt = Date.now();
            if (takeBack && lands === undefined && now.current.screen() !== 'newer') land();
            // (a window only brought to the front had its PIN shown all along: it stays)
            if (covered) hold();
            void check(RETURN_CHECK_GAP);
        };
        // nobody there for a while: the page hidden, or nobody touching it
        // A tick that comes late on a shown page: the device slept, and this is someone back (a browser may
        // not say so: an app's own browser, as MetaMask's, may send no event as it is brought back)
        let tickedAt = Date.now();
        const onTick = () => {
            const late = Date.now() - tickedAt > UPDATE_CHECK_EVERY + SLEPT_AFTER;
            tickedAt = Date.now();
            if (late && !isHidden()) cameBack();
            else if (isHidden() || untouched()) void check(UPDATE_CHECK_EVERY);
        };
        if (isHidden()) coverLeft(); else hold();
        if (untouched()) void check(UPDATE_CHECK_EVERY);
        early.current = null; // not taken up: old by the next time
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
            clearTimeout(lands);
            lands = undefined;
            checkNow.current = () => undefined;
            stopHolding();
            cancelAnimationFrame(drawn);
            begin(); // opened, or left for the start screen
            onFound.current = () => undefined;
            noPrompt();
            clearInterval(timer);
            INPUT.forEach((e) => window.removeEventListener(e, onInput, { capture: true }));
            document.removeEventListener('visibilitychange', onShown);
            window.removeEventListener('focus', onShown);
            window.removeEventListener('pageshow', onShown);
        };
    }, [locked, reloadAfter, loadedAt, ask]); // all but locked: fixed as the page starts

    /** Asks the site now, where nothing is in the way (data saved by a newer version: the lock screen asks
     *  for a reload): once the check on its way ends, or the pause after a failed try is over. The same
     *  function each time. */
    const [askNow] = useState(() => () => checkNow.current());
    /** `updating`: what checkNow asked for is on its way (the lock screen says so in place of "reload");
     *  `landing`: a reload is on its way as the page is shown (the lock screen says it is updating and
     *  takes nothing typed);
     *  `cover`: only the shield is to be shown, with neither the PIN nor the passkey asked for (null: they are) */
    return { checkNow: askNow, updating, landing, cover: locked ? cover : null };
}
