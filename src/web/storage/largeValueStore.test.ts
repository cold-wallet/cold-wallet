import { act, renderHook, waitFor } from '@testing-library/react';
import { useLargeValue } from './largeValueStore';
import InMemoryStorage from './InMemoryStorage';

// jsdom has no IndexedDB: these cover the localStorage fallback (some private modes and in-app
// browsers have none either).
// a fresh localStorage per test (newer Node versions put their own, unusable one in its place)
beforeEach(() => { vi.stubGlobal('localStorage', new InMemoryStorage()); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('a big cached value', () => {
  it('is not read until asked for, then read once', async () => {
    localStorage.setItem('big', JSON.stringify({ BTC: 1 }));
    const { result, rerender } = renderHook(({ on }) => useLargeValue<Record<string, number>>('big', on),
      { initialProps: { on: false } });
    expect(result.current[0]).toBeNull();
    expect(result.current[2]).toBe(false);
    rerender({ on: true });
    await waitFor(() => expect(result.current[2]).toBe(true));
    expect(result.current[0]).toEqual({ BTC: 1 });
  });

  it('saves a change, and removes the value when set to null', async () => {
    const { result } = renderHook(() => useLargeValue<Record<string, number>>('big', true));
    await waitFor(() => expect(result.current[2]).toBe(true));
    act(() => result.current[1]({ ETH: 2 }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem('big')!)).toEqual({ ETH: 2 }));
    act(() => result.current[1](null));
    await waitFor(() => expect(localStorage.getItem('big')).toBeNull());
  });
});

/** Just enough IndexedDB for largeValueStore: one store; `abortWrites` makes a write's transaction
 *  abort after its request went through (as a full disk does when the transaction commits). */
function fakeIndexedDB(opts: { abortWrites: boolean }) {
  const data = new Map<string, unknown>();
  const db = {
    transaction() {
      const tx: Record<string, unknown> & { onabort?: () => void; oncomplete?: () => void; error?: unknown } = {};
      const request = (fn: () => unknown, write: boolean) => {
        const req: { result?: unknown; onsuccess?: () => void } = {};
        setTimeout(() => {
          req.result = fn();
          req.onsuccess?.();
          setTimeout(() => {
            if (write && opts.abortWrites) { tx.error = new Error('QuotaExceededError'); tx.onabort?.(); }
            else tx.oncomplete?.();
          });
        });
        return req;
      };
      tx.objectStore = () => ({
        get: (key: string) => request(() => data.get(key), false),
        put: (value: unknown, key: string) => request(() => { if (!opts.abortWrites) data.set(key, value); }, true),
        delete: (key: string) => request(() => { if (!opts.abortWrites) data.delete(key); }, true),
      });
      return tx;
    },
  };
  const factory = {
    open() {
      const req: { result?: unknown; onsuccess?: () => void } = {};
      setTimeout(() => { req.result = db; req.onsuccess?.(); });
      return req;
    },
  };
  return { factory, data };
}

describe('a big cached value in IndexedDB', () => {
  // a fresh module per test: it keeps its open database
  const load = async (opts: { abortWrites: boolean }) => {
    const idb = fakeIndexedDB(opts);
    vi.stubGlobal('indexedDB', idb.factory);
    vi.resetModules();
    return { ...(await import('./largeValueStore')), idb };
  };

  it('keeps a value in localStorage when IndexedDB drops the write as it commits', async () => {
    const { writeLarge, readLarge, idb } = await load({ abortWrites: true });
    await writeLarge('big', { BTC: 1 });
    expect(idb.data.has('big')).toBe(false);
    expect(JSON.parse(localStorage.getItem('big')!)).toEqual({ BTC: 1 });
    expect(await readLarge('big')).toEqual({ BTC: 1 });
  });

  it('keeps a value saved by an earlier version in localStorage until the move has been kept', async () => {
    localStorage.setItem('big', JSON.stringify({ BTC: 1 }));
    const { readLarge } = await load({ abortWrites: true });
    expect(await readLarge('big')).toEqual({ BTC: 1 });
    expect(localStorage.getItem('big')).not.toBeNull();
  });

  it('moves a localStorage copy over, and takes it over an older one in IndexedDB', async () => {
    const { readLarge, idb } = await load({ abortWrites: false });
    idb.data.set('big', { BTC: 'old' });
    // saved while IndexedDB couldn't be used, after the copy there
    localStorage.setItem('big', JSON.stringify({ BTC: 'new' }));
    expect(await readLarge('big')).toEqual({ BTC: 'new' });
    expect(idb.data.get('big')).toEqual({ BTC: 'new' });
    expect(localStorage.getItem('big')).toBeNull();
    expect(await readLarge('big')).toEqual({ BTC: 'new' });
  });
});
