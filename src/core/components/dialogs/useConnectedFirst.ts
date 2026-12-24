// components/dialogs/useConnectedFirst.ts — the order of a list of sources in Settings: those connected first.
import { useRef } from "react";

/** `list` with the sources of a lower rank first, otherwise in its own order. Each keeps the place it had as the list
 *  was opened: one switched on or off there stays under the finger. The order is a new one the next time it is opened. */
export default function useConnectedFirst<T>(list: T[], keyOf: (item: T) => string, rankOf: (item: T) => number): T[] {
  const ranks = useRef(new Map<string, number>()).current;
  list.forEach((item) => { if (!ranks.has(keyOf(item))) ranks.set(keyOf(item), rankOf(item)); });
  const rank = (item: T) => ranks.get(keyOf(item)) ?? 0;
  return [...list].sort((a, b) => rank(a) - rank(b));
}
