// utils/update.ts — whether the site has a newer version than this page, and reloading into it at most
// once for each version, so a reload that doesn't help is never repeated.
import { page } from './page';
import type { LockReason } from '../services/UserDataService';

/** What a start page says it is. */
interface Version {
    /** grows with every build (see vite.config.ts); 0: not said (a dev server, a page that isn't the app) */
    build: number;
    /** the built files it starts with; their names change with what is in them */
    files: string[];
}

function versionOf(doc: Document): Version {
    const build = Number(doc.querySelector('meta[name="build"]')?.getAttribute('content'));
    const files = [...doc.querySelectorAll('script[type="module"][src], link[rel="stylesheet"][href], link[rel="modulepreload"][href]')]
        .map((e) => e.getAttribute('src') ?? e.getAttribute('href') ?? '')
        .filter((url) => url.startsWith('/assets/'));
    return { build: Number.isSafeInteger(build) && build > 0 ? build : 0, files: files.sort() };
}

// read as the page starts: parts loaded later add files of their own
const here = typeof document === 'undefined' ? { build: 0, files: [] } : versionOf(document);

// kept in this tab only, gone when it closes
const TRIED_KEY = 'updatedTo';
const LOCK_KEY = 'lockedBeforeUpdate';
const PASSKEY_KEY = 'passkeyAskedBeforeUpdate';
const LOCK_REASONS: LockReason[] = ['idle', 'manual', 'elsewhere', 'outdated', 'device'];

/** The newest build this tab was reloaded for. Throws where that can't be read. */
const triedBuild = () => Number(sessionStorage.getItem(TRIED_KEY)) || 0;

const PAGE_TIMEOUT_MS = 10_000;
const FILES_TIMEOUT_MS = 60_000;

/** `read` gets what the site answers with at `url`. Rejects when it can't be had in time. */
async function load<T>(url: string, ms: number, read: (reply: Response) => Promise<T>, init?: RequestInit): Promise<T> {
    const abort = new AbortController();
    const timer = window.setTimeout(() => abort.abort(), ms);
    try {
        const reply = await fetch(url, { ...init, signal: abort.signal });
        if (!reply.ok) throw new Error(`the site answered ${reply.status}`);
        return await read(reply);
    } finally {
        window.clearTimeout(timer);
    }
}

/** The build on the site when it is newer than `current`, its files loaded already: a reload then finds
 *  them in the browser's cache, and a connection that breaks off leaves this page as it is, not an empty
 *  one. Null when there is none, or this tab was reloaded for it before. Rejects when the site, or one
 *  of the files, can't be reached. */
export async function newerBuild(current: Version = here): Promise<number | null> {
    if (!current.build) return null;
    const html = await load('/', PAGE_TIMEOUT_MS, (reply) => reply.text(), { cache: 'no-store' });
    const there = versionOf(new DOMParser().parseFromString(html, 'text/html'));
    // the same files: a build that changed nothing here
    const isNew = there.build > current.build && there.files.length > 0 && there.files.join() !== current.files.join();
    if (!isNew || there.build <= triedBuild()) return null;
    await Promise.all(there.files.map((url) => load(url, FILES_TIMEOUT_MS, (reply) => reply.blob())));
    return there.build;
}

/** Reload the page into `build`, unless this tab did so before or can't remember that it does (null).
 *  `lockReason`: why the wallet is locked, for the lock screen to say the same after it. `passkeyAsked`:
 *  the lock screen asked for the passkey by itself already, so the reloaded one doesn't again.
 *  The page goes on until the site answers, seconds on a slow connection: what is returned takes the
 *  reload back, as if it was never tried. */
export function reloadInto(build: number, lockReason: LockReason | null, passkeyAsked = false): (() => void) | null {
    let before: number;
    try {
        before = triedBuild();
        if (build <= before) return null;
        sessionStorage.setItem(TRIED_KEY, String(build));
        if (triedBuild() !== build) return null;
        if (lockReason) sessionStorage.setItem(LOCK_KEY, lockReason);
        if (passkeyAsked) sessionStorage.setItem(PASSKEY_KEY, '1');
    } catch {
        return null;
    }
    page.reload();
    return () => {
        page.stop();
        try {
            sessionStorage.setItem(TRIED_KEY, String(before));
            sessionStorage.removeItem(LOCK_KEY);
            sessionStorage.removeItem(PASSKEY_KEY);
        } catch {
            // not tried again in this tab, then
        }
    };
}

/** Why the wallet was locked before this page was reloaded by an update; null otherwise. Told once. */
export function lockReasonBeforeUpdate(): LockReason | null {
    try {
        const kept = sessionStorage.getItem(LOCK_KEY);
        if (kept !== null) sessionStorage.removeItem(LOCK_KEY);
        return LOCK_REASONS.find((reason) => reason === kept) ?? null;
    } catch {
        return null;
    }
}

/** Whether the lock screen asked for the passkey by itself before the page was reloaded by an update.
 *  Told once. */
export function passkeyAskedBeforeUpdate(): boolean {
    try {
        const kept = sessionStorage.getItem(PASSKEY_KEY) === '1';
        sessionStorage.removeItem(PASSKEY_KEY);
        return kept;
    } catch {
        return false;
    }
}
