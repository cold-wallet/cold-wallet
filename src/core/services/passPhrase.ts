// services/passPhrase.ts — making and checking pass-phrases.
//
// A generated pass-phrase is GENERATED_WORDS words picked at random from the EFF large wordlist
// (7772 words, about 12.9 bits each). It is deliberately not a list of 12 or 24 words and not from
// the wordlist crypto wallets use, so it can't be mistaken for a wallet's recovery phrase.
// A pass-phrase of one's own must be long enough and hard to guess; one that looks like a wallet's
// recovery phrase is refused, so nobody types theirs here by mistake.
//
// The word list and the strength estimator are large, so they are loaded only when asked for.

export const GENERATED_WORDS = 6;
/** characters, for a pass-phrase of one's own */
export const MIN_OWN_LENGTH = 16;
export const MAX_LENGTH = 256;

/**
 * The form a pass-phrase is used in: Unicode-normalised, lower case, and words separated by single
 * spaces (spaces, hyphens and underscores between words all count as one space). So the same words
 * typed with a phone's automatic capital or an extra space still work.
 */
export function normalizePassPhrase(phrase: string): string {
    return phrase.normalize('NFKC').toLowerCase().replace(/[\s\-_]+/gu, ' ').trim();
}

/** A uniform random integer in [0, n), without modulo bias. */
export function randomIndex(n: number): number {
    if (!Number.isInteger(n) || n < 1 || n > 0x1_0000_0000) throw new RangeError('n');
    const limit = Math.floor(0x1_0000_0000 / n) * n;
    const buf = new Uint32Array(1);
    for (;;) {
        crypto.getRandomValues(buf);
        if (buf[0] < limit) return buf[0] % n;
    }
}

let words: Promise<string[]> | null = null;
const loadWords = () => (words ??= import('./passPhraseWords').then((m) => m.default));

/** A new random pass-phrase, as its words. */
export async function generatePassPhrase(count = GENERATED_WORDS): Promise<string[]> {
    const list = await loadWords();
    return Array.from({ length: count }, () => list[randomIndex(list.length)]);
}

let walletWords: Promise<Set<string>> | null = null;
const loadWalletWords = () => (walletWords ??= import('@scure/bip39/wordlists/english').then((m) => new Set(m.wordlist)));

/** Twelve or more words, every one from the wordlist crypto wallets use for recovery phrases. */
export async function looksLikeWalletRecoveryPhrase(phrase: string): Promise<boolean> {
    const parts = normalizePassPhrase(phrase).split(' ').filter(Boolean);
    if (parts.length < 12) return false;
    const list = await loadWalletWords();
    return parts.every((w) => list.has(w));
}

/** estimated guesses (log10) a pass-phrase of one's own needs at least: far beyond reach, given the
 *  cost of each guess (Argon2id) */
export const MIN_GUESSES_LOG10 = 14;

type Estimator = (phrase: string) => { score: number; guessesLog10: number; warning: string | null };
let estimator: Promise<Estimator> | null = null;
function loadEstimator(): Promise<Estimator> {
    return (estimator ??= Promise.all([
        import('@zxcvbn-ts/core'), import('@zxcvbn-ts/language-common'), import('@zxcvbn-ts/language-en'),
    ]).then(([core, common, en]) => {
        const zxcvbn = new core.ZxcvbnFactory({
            translations: en.translations,
            graphs: common.adjacencyGraphs,
            dictionary: { ...common.dictionary, ...en.dictionary },
        });
        return (phrase: string) => {
            const r = zxcvbn.check(phrase);
            return { score: r.score, guessesLog10: r.guessesLog10, warning: r.feedback.warning || null };
        };
    }));
}

export type OwnPassPhraseCheck =
    | { ok: true; score: number }
    | { ok: false; reason: 'wallet-phrase' | 'short' | 'long' | 'weak'; score: number; warning?: string | null };

/** Whether a pass-phrase of one's own may be used. `score` (0–4) is for a strength meter. */
export async function checkOwnPassPhrase(phrase: string): Promise<OwnPassPhraseCheck> {
    const normalized = normalizePassPhrase(phrase);
    if (await looksLikeWalletRecoveryPhrase(normalized)) return { ok: false, reason: 'wallet-phrase', score: 0 };
    if (normalized.length > MAX_LENGTH) return { ok: false, reason: 'long', score: 0 };
    const { score, guessesLog10, warning } = (await loadEstimator())(normalized.slice(0, 100));
    if (normalized.length < MIN_OWN_LENGTH) return { ok: false, reason: 'short', score: Math.min(score, 2) };
    if (score < 4 || guessesLog10 < MIN_GUESSES_LOG10) return { ok: false, reason: 'weak', score: Math.min(score, 3), warning };
    return { ok: true, score };
}
