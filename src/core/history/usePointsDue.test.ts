import { act, renderHook } from '@testing-library/react';
import usePointsDue from './usePointsDue';
import { type BalanceHistory, emptyHistory, type HistoryPoint } from './balanceHistory';

const MINUTE = 60_000;
const at = (ms: number): HistoryPoint => ({ at: ms, amounts: new Map(), prices: new Map(), sources: [], complete: true });
const history = (...times: number[]): BalanceHistory => ({ ...emptyHistory(), points: times.map(at) });

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('a point ahead of the device\'s clock', () => {
  it('is counted again once it has come, and the next one after it', () => {
    const now = Date.now();
    const { result } = renderHook(() => usePointsDue(history(now - MINUTE, now + 800, now + 2_000)));
    expect(result.current).toBe(0);
    act(() => { vi.advanceTimersByTime(801); });
    expect(result.current).toBe(1);
    act(() => { vi.advanceTimersByTime(1_200); });
    expect(result.current).toBe(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('is not waited for further ahead than a quarter hour: a clock that was wrong (a year ahead would be past what a timer holds)', () => {
    const now = Date.now();
    let renders = 0;
    const { result } = renderHook(() => { renders++; return usePointsDue(history(now - MINUTE, now + 16 * MINUTE, now + 365 * 24 * 60 * MINUTE)); });
    expect(vi.getTimerCount()).toBe(0);
    const before = renders;
    act(() => { vi.advanceTimersByTime(MINUTE); });
    expect([result.current, renders]).toEqual([0, before]);
  });

  it('is nothing to wait for without a history', () => {
    renderHook(() => usePointsDue(null));
    expect(vi.getTimerCount()).toBe(0);
  });
});
