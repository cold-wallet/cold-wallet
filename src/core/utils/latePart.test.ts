// A part of the app loaded late, once it is needed. A page left open may ask for one the site no longer has: each
// version brings files of its own. The app finds that out itself.
import { act, renderHook } from '@testing-library/react';

const { newerOnSite } = vi.hoisted(() => ({ newerOnSite: vi.fn() }));
vi.mock('./update', () => ({ newerOnSite }));

const gone = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module: https://example.com/assets/x-1.js'));
/** a page just opened: nothing found out yet */
async function page() {
  vi.resetModules();
  return import('./latePart');
}

beforeEach(() => { newerOnSite.mockReset().mockResolvedValue(null); });

it('gives the part, and asks the site nothing', async () => {
  const { latePart, foundNewer } = await page();
  expect(await latePart(async () => 'part')).toBe('part');
  expect(newerOnSite).not.toHaveBeenCalled();
  expect(foundNewer()).toBeNull();
});

it('that isn\'t there because the app has a newer version: it is said so, once found out for the whole page', async () => {
  const { latePart, foundNewer, isOldVersion, useFoundNewer } = await page();
  const { result } = renderHook(() => useFoundNewer());
  expect(result.current).toBeNull();
  newerOnSite.mockResolvedValue(101);
  const error = await act(() => latePart(gone).catch((e: unknown) => e));
  expect(isOldVersion(error)).toBe(true);
  expect(String(error)).not.toContain('example.com');
  expect(foundNewer()).toBe(101);
  expect(result.current).toBe(101);
  // (known already: the site isn't asked each time)
  expect(isOldVersion(await latePart(gone).catch((e: unknown) => e))).toBe(true);
  expect(newerOnSite).toHaveBeenCalledTimes(1);
});

it('that broke off once is given when asked for again, though the app has a newer version: nothing is said of it', async () => {
  const { latePart, foundNewer } = await page();
  newerOnSite.mockResolvedValue(101);
  const load = vi.fn(async () => 'part').mockImplementationOnce(gone);
  expect(await latePart(load)).toBe('part');
  expect(load).toHaveBeenCalledTimes(2);
  expect(foundNewer()).toBeNull();
});

it('once one is found gone, another that only broke off is still given', async () => {
  const { latePart, foundNewer } = await page();
  newerOnSite.mockResolvedValue(101);
  await latePart(gone).catch(() => undefined);
  expect(foundNewer()).toBe(101);
  expect(await latePart(vi.fn(async () => 'part').mockImplementationOnce(gone))).toBe('part');
});

it('made of another late part: that one\'s reason is passed on, with nothing asked or loaded twice for it', async () => {
  for (const [there, name, times] of [[101, 'OldVersionError', 2], [null, 'LateLoadError', 1]] as const) {
    const { latePart } = await page();
    newerOnSite.mockReset().mockResolvedValue(there);
    const load = vi.fn(gone);
    expect(await latePart(() => latePart(load)).catch((e: Error) => e.name)).toBe(name);
    expect([load.mock.calls.length, newerOnSite.mock.calls.length]).toEqual([times, 1]);
  }
});

it('that didn\'t come for another reason is said not to have loaded: the same version is there, or the site can\'t be asked', async () => {
  const { latePart, foundNewer, isOldVersion, LateLoadError } = await page();
  for (const answer of [() => Promise.resolve(null), () => Promise.reject(new Error('offline'))]) {
    newerOnSite.mockImplementation(answer);
    const error = await latePart(gone).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LateLoadError);
    expect(String(error)).not.toContain('example.com');
    expect(isOldVersion(error)).toBe(false);
  }
  expect(foundNewer()).toBeNull();
  expect(newerOnSite).toHaveBeenCalledTimes(2);
});
