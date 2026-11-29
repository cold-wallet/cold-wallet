import {
  checkOwnPassPhrase, generatePassPhrase, GENERATED_WORDS, hasForeignLetters, MAX_OWN_WORDS, MIN_GUESSES_LOG10, normalizePassPhrase, randomIndex, wordCount,
} from './passPhrase';
import WORDS from './passPhraseWords';

describe('passPhrase', () => {
  it('makes six words from the word list, not twelve or twenty-four', async () => {
    const words = await generatePassPhrase();
    expect(words).toHaveLength(GENERATED_WORDS);
    expect(GENERATED_WORDS).toBe(6);
    words.forEach((w) => expect(WORDS).toContain(w));
    expect(await generatePassPhrase()).not.toEqual(words);
  });

  it('uses a list of 7772 distinct plain words', () => {
    expect(WORDS).toHaveLength(7772);
    expect(new Set(WORDS).size).toBe(7772);
    WORDS.forEach((w) => expect(w).toMatch(/^[a-z]+$/));
  });

  it('picks indexes uniformly in range', () => {
    const counts = [0, 0, 0];
    for (let i = 0; i < 3000; i++) counts[randomIndex(3)]++;
    counts.forEach((c) => expect(c).toBeGreaterThan(850));
    expect(() => randomIndex(0)).toThrow();
  });

  it('normalises case, spacing and separators', () => {
    expect(normalizePassPhrase('  Tundra  pebble-OUTRUN__gravity\n')).toBe('tundra pebble outrun gravity');
    expect(normalizePassPhrase('ﬁne')).toBe('fine');
  });

  it('spots letters of another keyboard layout', () => {
    expect(hasForeignLetters('лурк')).toBe(true);
    expect(hasForeignLetters('lurk ü')).toBe(true);
    expect(hasForeignLetters('Lurk 1. -')).toBe(false);
  });

  it('counts words as they are used', () => {
    expect(wordCount('  tundra-pebble  outrun ')).toBe(3);
    expect(wordCount('')).toBe(0);
  });

  it('accepts a strong pass-phrase of one\'s own and refuses weak ones', async () => {
    expect(await checkOwnPassPhrase('Velvet otters juggle 41 spicy comets at dawn')).toMatchObject({ ok: true });
    expect(await checkOwnPassPhrase('Kq7!vR2#')).toMatchObject({ ok: false, reason: 'short' });
    expect(await checkOwnPassPhrase('password password')).toMatchObject({ ok: false, reason: 'weak' });
    expect(await checkOwnPassPhrase('qwertyuiop asdfghjkl')).toMatchObject({ ok: false, reason: 'weak' });
    expect(await checkOwnPassPhrase('sunshine sunshine sunshine')).toMatchObject({ ok: false, reason: 'weak' });
    // ordinary sentences and lyrics are guessed far sooner than their length suggests
    expect(MIN_GUESSES_LOG10).toBe(18);
    expect(await checkOwnPassPhrase('my dog is called rex')).toMatchObject({ ok: false, reason: 'weak' });
    expect(await checkOwnPassPhrase('iloveyou forever and ever')).toMatchObject({ ok: false, reason: 'weak' });
    expect(await checkOwnPassPhrase('correct horse battery staple')).toMatchObject({ ok: true });
    // a wallet recovery phrase has 12 words or more: it can't be one's own pass-phrase here
    expect(MAX_OWN_WORDS).toBe(10);
    const twelve = 'abandon ability able about above absent absorb abstract absurd abuse access accident';
    expect(await checkOwnPassPhrase(twelve)).toMatchObject({ ok: false, reason: 'too-many-words' });
    expect(await checkOwnPassPhrase('velvet otters juggle spicy comets near ten quiet amber kites')).toMatchObject({ ok: true });
    expect(await checkOwnPassPhrase('x'.repeat(300))).toMatchObject({ ok: false, reason: 'long' });
  }, 20_000);
});
