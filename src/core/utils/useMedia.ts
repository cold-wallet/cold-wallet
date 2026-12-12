// utils/useMedia.ts — whether a media query matches, as it changes (false where there is no matchMedia).
import { useSyncExternalStore } from 'react';

export default function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (changed) => {
      const m = typeof matchMedia === 'function' ? matchMedia(query) : null;
      m?.addEventListener?.('change', changed);
      return () => m?.removeEventListener?.('change', changed);
    },
    () => typeof matchMedia === 'function' && !!matchMedia(query)?.matches,
  );
}
