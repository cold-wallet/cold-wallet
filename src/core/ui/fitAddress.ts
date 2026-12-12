// ui/fitAddress.ts — how an address fits the room it has (see AddressCopy): whole, at its font or a little
// smaller, or cut in the middle, hiding several characters: "…" in place of one or two would hide next to
// nothing and say the address isn't whole. (The font is monospaced: every character is as wide.)

/** the characters always seen at the end of a cut address */
export const TAIL = 6;
/** how much smaller the font may be to show the whole address, rather than cut it */
export const SHRINK = 0.9;
/** the characters always seen at the start of a cut address ("0x" and some) */
const HEAD_MIN = 4;

export type Fit = { scale: number } | { head: number };

/** How an address of `length` characters, `full` px wide in the font as it is, fits `room` px: whole,
 *  at `scale` of the font (1, or a little smaller), or cut, `head` characters, "…" and the last TAIL. */
export function fitAddress(length: number, full: number, room: number): Fit {
  if (full <= room) return { scale: 1 };
  if (full * SHRINK <= room) return { scale: Math.floor((room / full) * 1000) / 1000 };
  const cells = Math.floor(room / (full / length)); // the characters that fit, "…" one of them
  return { head: Math.max(HEAD_MIN, cells - 1 - TAIL) };
}
