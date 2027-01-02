// utils/update.ts — whether the site has a newer version than this page, and reloading into it at most
// once for each version, so a reload that doesn't help is never repeated.
import { page } from './page';
import type { LockReason } from '../services/storedWallet';

/** What a start page says it is. */
interface Version {
    /** grows with every build (see vite.config.mts); 0: not said (a dev server, a page that isn't the app) */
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

// What a reload is to remember, kept in this tab only (gone when it closes), in two places: the tab's
// session storage, and the tab's name (window.name stays over a reload of the same site and isn't
// storage at all). The one a browser loses (session storage off, cleared, or not kept over a reload by an
// in-app browser) the other still holds: a reload that doesn't bring the newer version is never repeated.
const TRIED_KEY = 'updatedTo';
const LOCK_KEY = 'lockedBeforeUpdate';
const PASSKEY_KEY = 'passkeyAskedBeforeUpdate';
const LOCK_REASONS: LockReason[] = ['idle', 'manual', 'opened', 'elsewhere', 'outdated', 'device', 'updated'];
const NAME_PREFIX = 'cold-wallet-update:';

/** How this page was opened: a reload of it, something else, or the browser doesn't say. */
function navigation(): 'reload' | 'other' | 'unknown' {
    try {
        const nav = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined;
        if (nav) return nav.type === 'reload' ? 'reload' : 'other';
        const old = (performance as { navigation?: { type: number } }).navigation; // older engines
        if (old) return old.type === 1 ? 'reload' : 'other';
    } catch {
        // not said
    }
    return 'unknown';
}

/** What the tab's name keeps; null where it is used for something else (left alone then). */
function inName(): Record<string, string> | null {
    const name = window.name;
    if (name === '') return {};
    if (!name.startsWith(NAME_PREFIX)) return null;
    try {
        const kept: unknown = JSON.parse(name.slice(NAME_PREFIX.length));
        return kept && typeof kept === 'object' ? kept as Record<string, string> : null;
    } catch {
        return null;
    }
}

function read(key: string): string[] {
    const found: string[] = [];
    try {
        const v = sessionStorage.getItem(key);
        if (v !== null) found.push(v);
    } catch {
        // not there
    }
    const v = inName()?.[key];
    if (typeof v === 'string') found.push(v);
    return found;
}

function keepInName(key: string, value: string | null) {
    try {
        const kept = inName();
        if (!kept || (value === null && !(key in kept))) return;
        if (value === null) delete kept[key]; else kept[key] = value;
        window.name = Object.keys(kept).length ? NAME_PREFIX + JSON.stringify(kept) : '';
    } catch {
        // session storage, then
    }
}

/** Keeps `value` (or forgets it: null) in both places, as far as each can. */
function keep(key: string, value: string | null) {
    try {
        if (value === null) sessionStorage.removeItem(key); else sessionStorage.setItem(key, value);
    } catch {
        // the tab's name, then
    }
    keepInName(key, value);
}

/** The newest build this tab was reloaded for, as either place remembers it. A build is the time it was
 *  made, in seconds: the name's saying a later one than now is taken for something it never kept (this
 *  page's clock may be behind, but session storage, which only this site writes, still holds then). */
function triedBuild(): number {
    let kept = 0;
    try {
        kept = Number(sessionStorage.getItem(TRIED_KEY)) || 0;
    } catch {
        // not there
    }
    const named = Number(inName()?.[TRIED_KEY]) || 0;
    return Math.max(0, kept, named <= Date.now() / 1000 ? named : 0);
}

/** Told once: read, then forgotten in both places. */
function takeOut(key: string): string[] {
    const found = read(key);
    if (found.length) keep(key, null);
    return found;
}

/** As the page starts. The tab's name is ours only over a reload of this page: opened any other way, the
 *  name may come from the site open in this tab before (an older engine keeps it from one site to the
 *  next), and what it says is forgotten. A reload that brought the version it was for (or a newer one)
 *  needs no record there any more (session storage keeps it); one that brought an older one keeps it, so
 *  it isn't repeated. The name goes with the tab to where it is taken next. */
export function arrived(current: Version = here) {
    if (navigation() === 'other') {
        [TRIED_KEY, LOCK_KEY, PASSKEY_KEY].forEach((key) => keepInName(key, null));
        return;
    }
    if (!current.build) return;
    const named = Number(inName()?.[TRIED_KEY]) || 0;
    if (named && current.build >= named) keepInName(TRIED_KEY, null);
}
if (typeof document !== 'undefined') arrived();

/** This page was loaded by a reload, and no reload into a version is remembered in this tab: a reload
 *  by hand, or one by an update whose record the browser lost. An update doesn't come too soon after it
 *  (see useUpdate): a reload that brings nothing new isn't repeated each time someone comes back. */
export function reloadedUnremembered(): boolean {
    return navigation() === 'reload' && triedBuild() === 0;
}

/** This page can be compared with the site's: it is a build (not a dev server's page). */
export const hasVersion = () => here.build > 0;

/** This page was opened, not reloaded: what is shown may still be an old copy the browser kept (a tab brought
 *  back after a restart). One reloaded came from the site a moment ago. */
export const openedNotReloaded = () => navigation() !== 'reload';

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

/** The version on the site, when it is newer than `current`. */
async function newerThere(current: Version): Promise<Version | null> {
    if (!current.build) return null;
    const html = await load('/', PAGE_TIMEOUT_MS, (reply) => reply.text(), { cache: 'no-store' });
    const there = versionOf(new DOMParser().parseFromString(html, 'text/html'));
    // the same files: a build that changed nothing here
    const isNew = there.build > current.build && there.files.length > 0 && there.files.join() !== current.files.join();
    return isNew ? there : null;
}

/** The build on the site when it is newer than `current`, whether or not this tab was reloaded for it. Rejects
 *  when the site can't be reached. */
export const newerOnSite = async (current: Version = here): Promise<number | null> => (await newerThere(current))?.build ?? null;

/** The build on the site when it is newer than `current`, its files loaded already: a reload then finds
 *  them in the browser's cache, and a connection that breaks off leaves this page as it is, not an empty
 *  one. Null when there is none, or this tab was reloaded for it before. Rejects when the site, or one
 *  of the files, can't be reached. `onFound`: told as there is one, before its files are loaded. */
export async function newerBuild(current: Version = here, onFound?: () => void): Promise<number | null> {
    const there = await newerThere(current);
    if (!there || there.build <= triedBuild()) return null;
    onFound?.();
    await Promise.all(there.files.map((url) => load(url, FILES_TIMEOUT_MS, (reply) => reply.blob())));
    return there.build;
}

/** Reload the page into `build`, unless this tab did so before or can't remember that it does (null).
 *  `lockReason`: why the wallet is locked, for the lock screen to say the same after it. `passkeyAsked`:
 *  the lock screen asked for the passkey by itself already, so the reloaded one doesn't again.
 *  The page goes on until the site answers, seconds on a slow connection: what is returned takes the
 *  reload back, as if it was never tried. */
export function reloadInto(build: number, lockReason: LockReason | null, passkeyAsked = false): (() => void) | null {
    const before = triedBuild();
    if (build <= before) return null;
    keep(TRIED_KEY, String(build));
    // neither place could keep it: a reload that doesn't help would be repeated
    if (triedBuild() !== build) return null;
    keep(LOCK_KEY, lockReason);
    keep(PASSKEY_KEY, passkeyAsked ? '1' : null);
    page.reload();
    return () => {
        page.stop();
        keep(TRIED_KEY, before ? String(before) : null);
        keep(LOCK_KEY, null);
        keep(PASSKEY_KEY, null);
    };
}

/** The newer version, asked for with a click in an open wallet: also when a reload for it before didn't bring it. */
export function updateTo(build: number) {
    // (the passkey isn't asked for by itself after it)
    if (!reloadInto(build, 'updated', true)) page.reload();
}

/** Why the wallet was locked before this page was reloaded by an update; null otherwise. Told once. */
export function lockReasonBeforeUpdate(): LockReason | null {
    const kept = takeOut(LOCK_KEY);
    return LOCK_REASONS.find((reason) => kept.includes(reason)) ?? null;
}

/** Whether the lock screen asked for the passkey by itself before the page was reloaded by an update.
 *  Told once. */
export function passkeyAskedBeforeUpdate(): boolean {
    return takeOut(PASSKEY_KEY).includes('1');
}
