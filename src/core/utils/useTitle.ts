// utils/useTitle.ts — the browser tab's title on a page that isn't the app or the landing (theirs are in index.html).
import { useEffect } from 'react';

export default function useTitle(title: string) {
  useEffect(() => { document.title = `${title} | Cold Wallet`; }, [title]);
}
