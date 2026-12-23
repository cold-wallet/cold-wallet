import { afterEach, describe, expect, it, vi } from 'vitest';
import { openingLine, pageOpening } from './pageOpening';

const at = new Date(2026, 11, 23, 14, 5, 9);

describe('how the page came to be opened', () => {
  afterEach(() => { vi.restoreAllMocks(); delete (document as { wasDiscarded?: boolean }).wasDiscarded; });

  it('reads the navigation, a discarded tab and a hidden page', () => {
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type: 'reload' }] as unknown as PerformanceEntryList);
    Object.defineProperty(document, 'wasDiscarded', { value: true, configurable: true });
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    expect(pageOpening()).toEqual({ how: 'reload', discarded: true, hidden: true });
  });

  it('says unknown where the browser gives no navigation', () => {
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([]);
    expect(pageOpening()).toMatchObject({ how: 'unknown', discarded: false });
  });

  it('says in words what happened', () => {
    const time = at.toLocaleTimeString();
    expect(openingLine({ how: 'reload', discarded: false, hidden: false }, at)).toBe(`[Cold Wallet] page reloaded at ${time} (navigation: reload)`);
    expect(openingLine({ how: 'navigate', discarded: true, hidden: false }, at))
      .toBe(`[Cold Wallet] page opened again by the browser, which had closed it to save memory at ${time} (navigation: navigate, discarded)`);
    expect(openingLine({ how: 'back_forward', discarded: false, hidden: true }, at))
      .toBe(`[Cold Wallet] page opened by going back or forward at ${time} (navigation: back_forward, in the background)`);
    expect(openingLine({ how: 'navigate', discarded: false, hidden: false }, at)).toBe(`[Cold Wallet] page opened at ${time} (navigation: navigate)`);
  });
});
