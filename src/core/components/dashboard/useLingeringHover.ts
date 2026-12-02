// components/dashboard/useLingeringHover.ts — the focus a chart's slice or tile (or a legend row) sets
// on hover, cleared a moment after the pointer leaves it.
//
// The pointer crossing the gap between two rings of the donut goes on to the next slice without the
// total flashing in between. Anything hovered meanwhile (another slice, a legend row, even one of
// the same holding) cancels the clear. The delay lives with whoever owns the focus, not in the chart,
// so a chart that goes away meanwhile (the switch to the treemap) still has its focus cleared.
import { useCallback, useEffect, useRef } from 'react';

/** how long the focus stays after the pointer leaves: enough to cross the gap between two rings */
export const LEAVE_MS = 120;

/** A setter for the hovered key: a key is set at once, null a moment later unless a key comes first. */
export default function useLingeringHover(apply: (key: string | null) => void, ms = LEAVE_MS) {
  const latest = useRef(apply);
  useEffect(() => { latest.current = apply; });
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  return useCallback((key: string | null) => {
    clearTimeout(timer.current);
    if (key !== null) latest.current(key);
    else timer.current = setTimeout(() => latest.current(null), ms);
  }, [ms]);
}
