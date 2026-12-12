// An address fits its room whole, a little smaller, or cut in the middle hiding several characters:
// never "…" in place of one or two.
import { HEAD_MIN, SHRINK, TAIL, cutAddress, fitAddress, fitText } from './fitAddress';

const LEN = 42;
const CELL = 8; // px a character
const FULL = LEN * CELL;

describe('fitting an address', () => {
  it('is whole where it fits', () => {
    expect(fitAddress(LEN, FULL, FULL)).toEqual({ scale: 1 });
    expect(fitAddress(LEN, FULL, FULL + 50)).toEqual({ scale: 1 });
  });

  it('is whole, a little smaller, where it is a little too wide', () => {
    const fit = fitAddress(LEN, FULL, FULL - CELL);
    expect('scale' in fit && fit.scale).toBeGreaterThanOrEqual(SHRINK);
    expect('scale' in fit && fit.scale * FULL).toBeLessThanOrEqual(FULL - CELL);
  });

  it('is cut only where that hides several characters, keeping the end', () => {
    for (let room = CELL * 11; room < FULL; room++) { // (from the least it shows: "0x" and 2, "…", the end)
      const fit = fitAddress(LEN, FULL, room);
      if ('scale' in fit) continue;
      const shown = fit.head + 1 + TAIL;
      expect(shown * CELL).toBeLessThanOrEqual(room);
      expect(LEN - fit.head - TAIL).toBeGreaterThanOrEqual(5); // hidden behind "…"
    }
  });

  it('keeps "0x" and some where there is hardly room', () => {
    expect(fitAddress(LEN, FULL, CELL * 5)).toEqual({ head: 4 });
  });
});

describe('fitting an address by its measure', () => {
  const A = '0xd8da6bf26964af9d7eed9e03e53415d37aa96045';

  it('is as fitAddress where "…" is a character wide', () => {
    const width = (t: string) => t.length * CELL;
    expect(fitText(A, width, FULL)).toEqual({ scale: 1 });
    expect(fitText(A, width, CELL * 30)).toEqual(fitAddress(LEN, FULL, CELL * 30));
  });

  it('keeps the end whole where "…" is drawn wider (another font)', () => {
    const width = (t: string) => t.replace('…', '').length * CELL + (t.includes('…') ? CELL * 2.5 : 0);
    for (let room = CELL * 14; room < FULL * SHRINK; room += 3) {
      const fit = fitText(A, width, room);
      expect('head' in fit).toBe(true);
      if ('head' in fit) expect(width(cutAddress(A, fit.head))).toBeLessThanOrEqual(room);
    }
  });

  it('never cuts below "0x" and some', () => {
    expect(fitText(A, (t) => t.length * CELL, CELL * 3)).toEqual({ head: HEAD_MIN });
  });
});
