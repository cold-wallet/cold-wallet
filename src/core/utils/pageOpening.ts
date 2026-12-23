// utils/pageOpening.ts — how this page came to be opened, said in the console as it opens. A wallet found locked
// while it was left open, with the lock screen saying only that it is locked, was a page loaded anew: this tells
// by what (a reload, the browser opening again a tab it had closed to save memory, back or forward).

type Navigation = { type?: string };

export interface Opening {
    /** the navigation's type: navigate, reload, back_forward, prerender (unknown where the browser doesn't say) */
    how: string;
    /** Chrome closed the tab to save memory, and opened it again as it was shown */
    discarded: boolean;
    /** opened while nobody could see it */
    hidden: boolean;
}

export function pageOpening(): Opening {
    const nav = typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function'
        ? performance.getEntriesByType('navigation')[0] as Navigation | undefined
        : undefined;
    return {
        how: nav?.type || 'unknown',
        discarded: (document as Document & { wasDiscarded?: boolean }).wasDiscarded === true,
        hidden: document.visibilityState === 'hidden',
    };
}

/** The line said in the console. */
export function openingLine(o: Opening, at: Date): string {
    const what = o.discarded ? 'opened again by the browser, which had closed it to save memory'
        : o.how === 'reload' ? 'reloaded'
        : o.how === 'back_forward' ? 'opened by going back or forward'
        : 'opened';
    const notes = [`navigation: ${o.how}`, ...(o.discarded ? ['discarded'] : []), ...(o.hidden ? ['in the background'] : [])];
    return `[Cold Wallet] page ${what} at ${at.toLocaleTimeString()} (${notes.join(', ')})`;
}

export function sayPageOpening(): void {
    console.info(openingLine(pageOpening(), new Date()));
}
