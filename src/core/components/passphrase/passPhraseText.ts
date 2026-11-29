// Text shared by the pass-phrase screens.

/** "12 Nov 2026": in English, like the rest of the app */
export const formatPhraseDate = (ms: number | null | undefined) =>
  ms ? new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

/** Shown when the browser itself fails (e.g. not enough memory to derive the key), never as a
 *  "wrong pass-phrase". */
export const BROWSER_PHRASE_ERROR = "This browser couldn't check the pass-phrase (it may be short on memory). Nothing was changed. Try again, or use another browser.";
