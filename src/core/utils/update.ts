// utils/update.ts — whether the site has a newer version than this page, and reloading into it at most
// once for each version, so a reload that doesn't help is never repeated.
import { page } from './page';
import type { LockReason } from '../services/UserDataService';

/** The built files a page is made of. Their names change with what is in them, so they tell the version
 *  (none on a dev server: no updates there). */
function filesOf(doc: Document): string {
    return [...doc.querySelectorAll('script[type="module"][src], link[rel="stylesheet"][href]')]
        .map((e) => e.getAttribute('src') ?? e.getAttribute('href') ?? '')
        .filter((url) => url.startsWith('/assets/'))
        .sort().join(' ');
}

// read as the page starts: parts loaded later add files of their own
const here = typeof document === 'undefined' ? '' : filesOf(document);

const TIMEOUT_MS = 10_000;

/** The version on the site when it is another one than `current`; null when it is the same or can't be
 *  told (a sign-in page of a public network, say). Rejects when the site can't be reached. */
export async function newerVersion(current = here): Promise<string | null> {
    if (!current) return null;
    const abort = new AbortController();
    const timer = window.setTimeout(() => abort.abort(), TIMEOUT_MS);
    try {
        const reply = await fetch('/', { cache: 'no-store', signal: abort.signal });
        if (!reply.ok) throw new Error(`the site answered ${reply.status}`);
        const there = filesOf(new DOMParser().parseFromString(await reply.text(), 'text/html'));
        return there && there !== current ? there : null;
    } finally {
        window.clearTimeout(timer);
    }
}

// kept in this tab only, gone when it closes
const SEEN_KEY = 'updatesSeen';
const LOCK_KEY = 'lockedBeforeUpdate';
const LOCK_REASONS: LockReason[] = ['idle', 'manual', 'elsewhere', 'outdated', 'device'];

/** Reload the page into `version`, unless this tab did so before or can't remember that it does.
 *  `lockReason`: why the wallet is locked, for the lock screen to say the same after it. */
export function reloadInto(version: string, lockReason: LockReason | null, current = here): boolean {
    try {
        const kept: unknown = JSON.parse(sessionStorage.getItem(SEEN_KEY) ?? '[]');
        const seen = Array.isArray(kept) ? kept : [];
        if (seen.includes(version)) return false;
        // this one too: a site that answers with one version, then the other, doesn't bring it back
        const next = JSON.stringify([...new Set([...seen, current, version])]);
        sessionStorage.setItem(SEEN_KEY, next);
        if (sessionStorage.getItem(SEEN_KEY) !== next) return false;
        if (lockReason) sessionStorage.setItem(LOCK_KEY, lockReason);
    } catch {
        return false;
    }
    page.reload();
    return true;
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
