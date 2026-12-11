import { renderHook, waitFor } from '@testing-library/react';
import useStoredHistory from './useStoredHistory';
import type { HistoryStore } from '../domain/HistoryStore';
import { BalanceHistory, emptyHistory } from './balanceHistory';

const historyOf = (n: number): BalanceHistory => ({ ...emptyHistory(), points: Array.from({ length: n }, (_, i) => ({
  at: i, amounts: new Map(), prices: new Map(), sources: [], complete: true,
})) });

function storeOf(read: (key: string) => Promise<BalanceHistory>): HistoryStore {
  return { add: vi.fn(), read: vi.fn(read), remove: vi.fn() };
}

describe('the history shown', () => {
  it('is read when the wallet is open, and again after each point saved', async () => {
    let n = 1;
    const store = storeOf(async () => historyOf(n));
    const { result, rerender } = renderHook(({ saved }) => useStoredHistory(store, 'key-a', saved), { initialProps: { saved: 0 } });
    await waitFor(() => expect(result.current?.points).toHaveLength(1));
    n = 2;
    rerender({ saved: 1 });
    await waitFor(() => expect(result.current?.points).toHaveLength(2));
    expect(store.read).toHaveBeenCalledTimes(2);
  });

  it('is none while no wallet is open, nor another wallet\'s before this one\'s is read', async () => {
    let answer: (h: BalanceHistory) => void = () => undefined;
    const store = storeOf((key) => (key === 'key-a' ? Promise.resolve(historyOf(1)) : new Promise((r) => { answer = r; })));
    const { result, rerender } = renderHook(({ key }) => useStoredHistory(store, key, 0), { initialProps: { key: 'key-a' as string | null } });
    await waitFor(() => expect(result.current).not.toBeNull());
    rerender({ key: 'key-b' });
    expect(result.current).toBeNull();
    answer(historyOf(3));
    await waitFor(() => expect(result.current?.points).toHaveLength(3));
    rerender({ key: null });
    expect(result.current).toBeNull();
  });

  it('is empty when it can\'t be read: nothing waits for it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const store = storeOf(() => Promise.reject(new Error('made by a newer version')));
    const { result } = renderHook(() => useStoredHistory(store, 'key-a', 0));
    await waitFor(() => expect(result.current?.points).toEqual([]));
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
