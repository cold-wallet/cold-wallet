// integrations/sendable.ts — whether a browser can send a key at all.

/** Whether a browser sends such headers: a letter of another alphabet, the dots shown in place of a hidden key or an
 *  invisible character from a page it was copied from stop the request before it leaves. */
export function sendableHeaders(headers: unknown): boolean {
    try {
        new Headers((headers ?? {}) as HeadersInit);
        return true;
    } catch {
        return false;
    }
}

/** The same of keys that are sent as headers. */
export const sendableKeys = (...keys: string[]): boolean => keys.every((key) => sendableHeaders({'x-key': key}));
