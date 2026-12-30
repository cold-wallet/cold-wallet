// Loaded again on an entry of a window (a reload while one was open): the page goes back over those entries
// on loading, where the browser moves to them as within the page. (A file of its own: the module is loaded
// anew here, with its own listener.)
import { afterEach, describe, expect, it, vi } from 'vitest';

const depth = () => (window.history.state?.coldWalletLayer?.depth as number | undefined) ?? 0;
const wait = () => new Promise((r) => setTimeout(r, 40));

/** the entries as the browser shows them: the page's own, then `n` of windows, the last one current */
function showEntries(n: number, sameDocument: boolean) {
  const url = location.href;
  const nav = {
    currentEntry: { url, sameDocument: true, index: n },
    entries: () => Array.from({ length: n + 1 }, (_, i) => ({ url, sameDocument: i === n || sameDocument, index: i })),
  };
  Object.defineProperty(window, 'navigation', { value: nav, configurable: true });
}

/** (each test loads its own copy of the module, which stops listening after it) */
let loaded: { unloadForTests(): void; leave(then: () => void): void } | null = null;
async function loadOnWindowEntry(n: number) {
  for (let d = 1; d <= n; d++) window.history.pushState({ idx: 3, coldWalletLayer: { depth: d } }, '');
  vi.resetModules();
  loaded = await import('./useBackCloses');
  await wait();
}

afterEach(async () => {
  loaded?.unloadForTests();
  loaded = null;
  delete (window as unknown as { navigation?: unknown }).navigation;
  for (let i = 0; i < 5 && depth() > 0; i++) { window.history.back(); await wait(); }
});

describe('loaded on an entry of a window', () => {
  it('goes back over the windows\' entries when the browser moves to them as within the page', async () => {
    showEntries(2, true);
    await loadOnWindowEntry(2);
    expect(depth()).toBe(0);
  });

  it('goes back over them where the browser doesn\'t show its entries (Chrome and Firefox move to them within the page)', async () => {
    await loadOnWindowEntry(1);
    expect(depth()).toBe(0);
  });

  it('doesn\'t go back where the browser would load the page anew: it is the page\'s own entry then, not left by closing a window', async () => {
    showEntries(2, false);
    const go = vi.spyOn(window.history, 'go');
    try {
      await loadOnWindowEntry(2);
      expect(go).not.toHaveBeenCalled();
      // (the router's own state kept)
      expect([depth(), window.history.state.idx]).toEqual([0, 3]);
      const then = vi.fn();
      loaded?.leave(then);
      expect(then).toHaveBeenCalled();
      expect(go).not.toHaveBeenCalled();
    } finally { go.mockRestore(); }
  });
});
