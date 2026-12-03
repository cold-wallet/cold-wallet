import { fromBase62, toBase62 } from './base62';

describe('base62', () => {
  it('gives the same bytes back, whatever their number', () => {
    for (let n = 0; n <= 100; n++) {
      for (const bytes of [crypto.getRandomValues(new Uint8Array(n)), new Uint8Array(n), new Uint8Array(n).fill(255)]) {
        const text = toBase62(bytes);
        expect(text).toMatch(/^[0-9A-Za-z]*$/);
        expect([...fromBase62(text)]).toEqual([...bytes]);
      }
    }
  });

  it('never changes: backup tokens are written with it', () => {
    expect(toBase62(new Uint8Array([0, 1, 2, 250, 251, 252]))).toBe('0004k33F6');
    expect(toBase62(new Uint8Array(32).fill(255)).length).toBe(43);
  });

  it('refuses what it does not make', () => {
    expect(() => fromBase62('A+')).toThrow(/character/);
    expect(() => fromBase62('A')).toThrow(/length/);
    expect(() => fromBase62('zz')).toThrow(/too large/);
  });
});
