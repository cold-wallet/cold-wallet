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

/** A failed request as the API clients read it: its text, the HTTP status it came with and the exchange's own
 *  description, where there are (a thrown value that is no object has none). */
export interface FailedRequest {
    message?: string;
    response?: { status?: number, data?: { errorDescription?: string } };
}
export const failedRequest = (e: unknown): FailedRequest => (e && typeof e === 'object' ? e : {}) as FailedRequest;
/** Its HTTP status, as a failed ApiResponse's code. Where it came with none (no answer) it is passed on as none, as it
 *  always was: nothing reads that code as a status. */
export const statusOf = (failed: FailedRequest): number => failed.response?.status as number;
