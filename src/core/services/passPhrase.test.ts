import {
  checkOwnPassPhrase, generatePassPhrase, GENERATED_WORDS, looksLikeWalletRecoveryPhrase, normalizePassPhrase, randomIndex,
} from './passPhrase';
import WORDS from './passPhraseWords';
import { wordlist as walletWordlist } from '@scure/bip39/wordlists/english';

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

  it('spots a wallet recovery phrase', async () => {
    const twelve = walletWordlist.slice(100, 112).join(' ');
    expect(await looksLikeWalletRecoveryPhrase(twelve)).toBe(true);
    expect(await looksLikeWalletRecoveryPhrase(twelve.toUpperCase())).toBe(true);
    expect(await looksLikeWalletRecoveryPhrase(walletWordlist.slice(0, 6).join(' '))).toBe(false);
    expect(await looksLikeWalletRecoveryPhrase(`${walletWordlist.slice(0, 11).join(' ')} zzzz`)).toBe(false);
  });

  it('accepts a strong pass-phrase of one\'s own and refuses weak ones', async () => {
    expect(await checkOwnPassPhrase('Velvet otters juggle 41 spicy comets at dawn')).toMatchObject({ ok: true });
    expect(await checkOwnPassPhrase('Kq7!vR2#')).toMatchObject({ ok: false, reason: 'short' });
    expect(await checkOwnPassPhrase('password password')).toMatchObject({ ok: false, reason: 'weak' });
    expect(await checkOwnPassPhrase('qwertyuiop asdfghjkl')).toMatchObject({ ok: false, reason: 'weak' });
    expect(await checkOwnPassPhrase('sunshine sunshine sunshine')).toMatchObject({ ok: false, reason: 'weak' });
    expect(await checkOwnPassPhrase(walletWordlist.slice(200, 224).join(' '))).toMatchObject({ ok: false, reason: 'wallet-phrase' });
    expect(await checkOwnPassPhrase('x'.repeat(300))).toMatchObject({ ok: false, reason: 'long' });
  }, 20_000);
});
