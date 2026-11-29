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
