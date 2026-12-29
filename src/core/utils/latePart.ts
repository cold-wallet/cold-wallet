// utils/latePart.ts — a part of the app loaded late, once it is needed. Each version brings files of its own, so a
// page left open may ask for one the site no longer has: no retry helps then, only the newer version. It is found out
// here, and the dashboard says so with a button (see AssetsDashboard).
import { useSyncExternalStore } from 'react';
import { newerOnSite } from './update';

/** A part didn't load: the connection, most likely. (Without the browser's words, which are the file's address.) */
export class LateLoadError extends Error {
    name = 'LateLoadError';
    constructor(message = 'a part of the app did not load') { super(message); }
}
/** It isn't on the site any more: the app has a newer version there. */
export class OldVersionError extends LateLoadError {
    name = 'OldVersionError';
    constructor() { super('the app has a newer version'); }
}
export const isOldVersion = (e: unknown): boolean => e instanceof OldVersionError;

/** The newer build on the site, once a part of this one was found gone. Stays: this page doesn't get newer. */
let newer: number | null = null;
const told = new Set<() => void>();
export const foundNewer = (): number | null => newer;
const subscribe = (tell: () => void) => { told.add(tell); return () => { told.delete(tell); }; };
export const useFoundNewer = (): number | null => useSyncExternalStore(subscribe, foundNewer);

export async function latePart<T>(load: () => Promise<T>): Promise<T> {
    try {
        return await load();
    } catch {
        // (the site can't be asked either: offline)
        const there = newer ?? await newerOnSite().catch(() => null);
        if (!there) throw new LateLoadError();
        if (newer !== there) {
            newer = there;
            told.forEach((tell) => tell());
        }
        throw new OldVersionError();
    }
}
