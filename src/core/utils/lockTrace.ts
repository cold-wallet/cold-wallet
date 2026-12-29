// utils/lockTrace.ts — on the dev site only: why an open wallet was found locked, said on the lock screen itself (a
// phone has no console). A page loaded anew locks the wallet as well and can't tell of itself what ended the one
// before, so each page keeps a word of how it is doing for the next one: whether its wallet was open, when it was last
// alive, and whether it was left (a reload, a link) or just ended (the browser closed it, or it crashed). Kept in this
// tab only, with nothing of the wallet in it: times, and what happened.
import { useEffect, useRef, useState } from 'react';
import type { LockReason } from '../services/storedWallet';
import { askedToLeave } from './page';
import { pageOpening } from './pageOpening';

const KEY = 'lockTrace';
/** a page alive says so this often */
export const ALIVE_EVERY = 5_000;

interface Kept {
    /** the wallet was open */
    open: boolean;
    /** when it was last alive, and whether nobody could see it then */
    seen: number;
    hidden: boolean;
    /** left in order at (a reload, a link, the tab closed), and whether the app itself asked for it */
    left?: number;
    byApp?: boolean;
    /** what happened since the wallet was last open: the first, which locked it, and the last after it */
    log: string[];
}

const LOCKED_BY: Record<LockReason, string> = {
    manual: 'the lock button', idle: 'no activity', opened: 'opened in another tab', elsewhere: 'changed in another tab',
    outdated: 'saved by an older copy of the app', device: 'the browser lost its key', updated: 'an update',
};

const time = (at: number) => new Date(at).toLocaleTimeString('en-GB');

function read(): Kept | null {
    try {
        const kept = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Kept | null;
        return kept && typeof kept.seen === 'number' && Array.isArray(kept.log) ? kept : null;
    } catch {
        return null;
    }
}

/** What this page says of how it was opened, and of the end of the one before it in this tab. */
export function loadedAnew(before: Kept | null, now: number): string {
    const { how, discarded, hidden } = pageOpening();
    const line = [`${time(now)} page loaded: ${how}`, ...(discarded ? ['discarded to save memory'] : []), ...(hidden ? ['in the background'] : [])].join(', ');
    if (!before) return `${line}; none known before it`;
    const end = before.left === undefined
        ? `closed by the browser or crashed, last alive ${time(before.seen)}${before.hidden ? ' in the background' : ''}`
        : `left ${time(before.left)} ${before.byApp ? 'by the app' : 'not by the app'}`;
    return `${line}; the one before (${before.open ? 'open' : 'locked'}) ${end}`;
}

/** What is kept of this page; null until it is first asked for. */
let mine: Kept | null = null;

function keep(change: Partial<Kept> = {}) {
    if (!mine) return;
    mine = { ...mine, seen: Date.now(), hidden: document.visibilityState === 'hidden', ...change };
    try { sessionStorage.setItem(KEY, JSON.stringify(mine)); } catch { /* (then nothing is known next time) */ }
}
const add = (log: string[], line: string) => [...log.slice(0, 1), line];

/** Once for a page: takes what the one before kept. */
function begin() {
    if (mine) return;
    const before = read(), now = Date.now();
    mine = { open: false, seen: now, hidden: false, log: add(before?.log ?? [], loadedAnew(before, now)) };
    keep();
}

/** What happened since the wallet was last open, for the lock screen (none of it where not `on`). */
export default function useLockTrace({ on, open, locked, reason }: {
    on: boolean;
    /** the wallet is open; it is locked (neither: there is none, or it isn't known yet) */
    open: boolean;
    locked: boolean;
    reason: LockReason | null;
}): string[] {
    const [said, setSaid] = useState<string[]>([]);
    /** open in this very component: the app started anew on the same page would not know */
    const seenOpen = useRef(false);

    useEffect(() => {
        if (!on) return;
        begin();
        keep();
        const alive = () => keep();
        const left = () => keep({ left: Date.now(), byApp: askedToLeave() });
        // (back as it was left, from the browser's back-forward cache)
        const back = () => keep({ left: undefined, byApp: undefined });
        const timer = window.setInterval(alive, ALIVE_EVERY);
        document.addEventListener('visibilitychange', alive);
        window.addEventListener('pagehide', left);
        window.addEventListener('pageshow', back);
        return () => {
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', alive);
            window.removeEventListener('pagehide', left);
            window.removeEventListener('pageshow', back);
        };
    }, [on]);

    useEffect(() => {
        if (!on) return;
        if (open) {
            seenOpen.current = true;
            keep({ open: true, log: [] });
        } else if (locked) {
            if (mine?.open) {
                const what = seenOpen.current ? `locked by ${reason ? LOCKED_BY[reason] : 'something unknown'}` : 'the app started anew';
                keep({ open: false, log: add(mine.log, `${time(Date.now())} ${what}, same page`) });
            }
            setSaid(mine?.log ?? []);
        }
    }, [on, open, locked, reason]);

    return on && locked ? said : [];
}

/** For tests only: as a page loaded anew. */
export function forgetTraceForTests() { mine = null; }
