// services/passPhrase.ts — making and checking pass-phrases.
//
// A generated pass-phrase is GENERATED_WORDS words picked at random from the EFF large wordlist
// (7772 words, about 12.9 bits each). It is deliberately not a list of 12 or 24 words and not from
// the wordlist crypto wallets use, so it can't be mistaken for a wallet's recovery phrase.
// A pass-phrase of one's own must be long enough and hard to guess, and has at most MAX_OWN_WORDS
// words: a crypto wallet's recovery phrase (12 words or more) can't be typed here by mistake.
//
// The word list and the strength estimator are large, so they are loaded only when asked for.
import { latePart } from '../utils/latePart';

export const GENERATED_WORDS = 6;
/** characters, for a pass-phrase of one's own */
export const MIN_OWN_LENGTH = 16;
/** words, for a pass-phrase of one's own (fewer than any wallet recovery phrase has) */
export const MAX_OWN_WORDS = 10;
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
/** A lazily loaded part that failed (offline, a chunk the browser couldn't fetch) is tried again next time. */
function retryable<T>(load: () => Promise<T>, forget: () => void): Promise<T> {
    return latePart(load).catch((e) => { forget(); throw e; });
}
const loadWords = () => (words ??= retryable(() => import('./passPhraseWords').then((m) => m.default), () => { words = null; }));

let wordSet: Promise<Set<string>> | null = null;
/** The words generated pass-phrases are made of (to point out a mistyped one). */
export const loadGeneratedWordSet = () => (wordSet ??= retryable(() => loadWords().then((list) => new Set(list)), () => { wordSet = null; }));

/** A new random pass-phrase, as its words. */
export async function generatePassPhrase(count = GENERATED_WORDS): Promise<string[]> {
    const list = await loadWords();
    return Array.from({ length: count }, () => list[randomIndex(list.length)]);
}

/** Letters other than a–z (another keyboard layout, e.g. Cyrillic): the generated words have none. */
export const hasForeignLetters = (text: string) => /\p{L}/u.test(text.replace(/[a-z]/giu, ''));

/** How many words a pass-phrase has, as it is used (see normalizePassPhrase). */
export const wordCount = (phrase: string) => normalizePassPhrase(phrase).split(' ').filter(Boolean).length;

/** estimated guesses (log10) a pass-phrase of one's own needs at least: far beyond reach, given the
 *  cost of each guess (Argon2id) */
export const MIN_GUESSES_LOG10 = 18;

type Estimator = (phrase: string) => { score: number; guessesLog10: number; warning: string | null };
let estimator: Promise<Estimator> | null = null;
function loadEstimator(): Promise<Estimator> {
    return (estimator ??= retryable(() => Promise.all([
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
    }), () => { estimator = null; }));
}

export type OwnPassPhraseCheck =
    | { ok: true; score: number }
    | { ok: false; reason: 'too-many-words' | 'short' | 'long' | 'weak' | 'unavailable'; score: number; warning?: string | null };

/** Whether a pass-phrase of one's own may be used. `score` (0–4) is for a strength meter. */
export async function checkOwnPassPhrase(phrase: string): Promise<OwnPassPhraseCheck> {
    const normalized = normalizePassPhrase(phrase);
    if (wordCount(normalized) > MAX_OWN_WORDS) return { ok: false, reason: 'too-many-words', score: 0 };
    if (normalized.length > MAX_LENGTH) return { ok: false, reason: 'long', score: 0 };
    const { score, guessesLog10, warning } = (await loadEstimator())(normalized.slice(0, 100));
    if (normalized.length < MIN_OWN_LENGTH) return { ok: false, reason: 'short', score: Math.min(score, 2) };
    if (score < 4 || guessesLog10 < MIN_GUESSES_LOG10) return { ok: false, reason: 'weak', score: Math.min(score, 3), warning };
    return { ok: true, score };
}
