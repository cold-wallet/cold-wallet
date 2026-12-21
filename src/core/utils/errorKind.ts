/** What kind of error it is, for the console: its name and the code or status it came with, never its text. The text
 *  of a failed request can have in it what was asked, keys and addresses too, and what is written to the console stays
 *  there after the wallet is locked. */
export function errorKind(e: unknown): string {
    if (!e || typeof e !== 'object') return 'Error';
    const {name, code, status, response} = e as {
        name?: unknown, code?: unknown, status?: unknown, response?: { status?: unknown },
    };
    const short = [name, code, status ?? response?.status]
        .filter((part) => (typeof part === 'string' || typeof part === 'number') && /^[\w.-]{1,40}$/.test(String(part)));
    return short.length ? [...new Set(short.map(String))].join(' ') : 'Error';
}

/** An error's text without what was sent in the address of the request: some exchanges take the key there, signed. */
export const withoutQuery = (text: string): string => text.replace(/(https?:\/\/[^\s?]+)\?\S*/g, '$1');
