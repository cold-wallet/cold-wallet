// An address fits its room whole, a little smaller, or cut in the middle hiding several characters:
// never "…" in place of one or two.
import { SHRINK, TAIL, fitAddress } from './fitAddress';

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
