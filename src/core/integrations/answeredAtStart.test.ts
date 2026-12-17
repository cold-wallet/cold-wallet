import { act, renderHook } from '@testing-library/react';
import { FAILURES_TO_STOP_WAITING, useAnsweredAtStart } from './answeredAtStart';

describe('an exchange\'s market data at start', () => {
  it('has answered once its data came', () => {
    const { result } = renderHook(() => useAnsweredAtStart());
    expect(result.current.answered).toBe(false);
    act(() => result.current.ok());
    expect(result.current.answered).toBe(true);
  });

  it('is waited for after one failure (a request lost on the way), not after two in a row', () => {
    expect(FAILURES_TO_STOP_WAITING).toBe(2);
    const { result } = renderHook(() => useAnsweredAtStart());
    act(() => result.current.failed());
    expect(result.current.answered).toBe(false);
    act(() => result.current.failed());
    expect(result.current.answered).toBe(true);
  });

  it('isn\'t waited for at all when its data was saved on an earlier visit', () => {
    const { result } = renderHook(() => useAnsweredAtStart(true));
    expect(result.current.answered).toBe(true);
  });
});
