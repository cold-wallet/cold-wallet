// domain/termsDate.ts — the date of the Terms of Use and the Privacy Policy in force. Both pages show it, and a
// wallet keeps the date of those its user agreed to or was told of (UserData.terms): a wallet that keeps an
// earlier one, or none, is told once that they changed (see useTermsNote).
//
// Change it with either text: every wallet is then told of the change the next time it is opened.
export const TERMS_DATE = '2026-12-21';

const isDate = (text: unknown): text is string => typeof text === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(text);

/** As the pages write it: "December 21, 2026". */
export const termsDateText = (date: string = TERMS_DATE): string =>
    new Date(date + 'T00:00:00Z').toLocaleDateString('en-US', {year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC'});

/** Whether a wallet that keeps `told` hasn't been told of the texts in force. One that keeps a later date (it was
 *  open in a newer version of the app) has. */
export const termsChangedSince = (told: unknown): boolean => !(isDate(told) && told >= TERMS_DATE);
