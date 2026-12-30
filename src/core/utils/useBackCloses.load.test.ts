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

  it('goes back over them where the browser shows fewer than there are (WebKit, its page\'s process ended and loaded again)', async () => {
    showEntries(0, true);
    const go = vi.spyOn(window.history, 'go');
    try {
      await loadOnWindowEntry(2);
      expect(go.mock.calls).toEqual([[-2]]);
      expect(depth()).toBe(0);
    } finally { go.mockRestore(); }
  });

  it('watches for the first tap from the start: entries ahead that aren\'t this page\'s are taken away on it', async () => {
    const url = location.href, entries = [0, 1].map((index) => ({ url, sameDocument: true, index }));
    Object.defineProperty(window, 'navigation', { value: { currentEntry: entries[0], entries: () => entries }, configurable: true });
    await loadOnWindowEntry(0);
    const push = vi.spyOn(window.history, 'pushState');
    try {
      document.body.click();
      await wait();
      expect(push).toHaveBeenCalledTimes(1);
      expect(depth()).toBe(0);
    } finally { push.mockRestore(); }
  });

  it('nothing behind to go back to after all: the entry is the page\'s own then', async () => {
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => undefined);
    try {
      await loadOnWindowEntry(1);
      expect(go).toHaveBeenCalledWith(-1);
      await new Promise((r) => setTimeout(r, 850));
      expect([depth(), window.history.state.idx]).toEqual([0, 3]);
    } finally { go.mockRestore(); }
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
