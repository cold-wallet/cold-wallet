// utils/useMedia.ts — whether a media query matches, as it changes (false where there is no matchMedia, and
// in a page made ahead by the build, see forAgents.tsx: the browser's own answer comes as it takes the page over).
import { useCallback, useSyncExternalStore } from 'react';

export default function useMedia(query: string): boolean {
  // (subscribed once for the query, not again at each render: a window drawn anew as the pointer moves)
  const subscribe = useCallback((changed: () => void) => {
    const m = typeof matchMedia === 'function' ? matchMedia(query) : null;
    m?.addEventListener?.('change', changed);
    return () => m?.removeEventListener?.('change', changed);
  }, [query]);
  return useSyncExternalStore(subscribe, () => typeof matchMedia === 'function' && !!matchMedia(query)?.matches,
    () => false);
}
