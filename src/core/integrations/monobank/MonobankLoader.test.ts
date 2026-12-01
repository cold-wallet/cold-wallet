import { act, renderHook } from '@testing-library/react';
import MonobankLoader from './MonobankLoader';
import useRefreshTracker from '../../refresh/useRefreshTracker';
import { activeUnder, stateOf } from '../../refresh/refreshState';
import { sourceView } from '../../refresh/describe';
import inMemoryStorageFactory from '../../../web/storage/InMemoryStorageFactory';
import ApiResponse from '../../domain/ApiResponse';

const { api } = vi.hoisted(() => ({ api: { getUserInfo: vi.fn(), fetchMonobankRatesAndCurrencies: vi.fn() } }));
vi.mock('./monobankApiClient', () => ({ default: api }));

const accounts = { clientId: 'c', name: 'n', webHookUrl: '', permissions: '', accounts: [], jars: [] };

function render(enabled = true, demo = false) {
  return renderHook(() => {
    const tracker = useRefreshTracker();
    const loader = MonobankLoader(demo, !demo, inMemoryStorageFactory, inMemoryStorageFactory, enabled, enabled ? 'test-token' : null, tracker);
    return { tracker, ...loader };
  });
}

let now = 1_000_000;
beforeEach(() => {
  now = 1_000_000;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  api.getUserInfo.mockReset().mockResolvedValue(ApiResponse.success(200, accounts));
  api.fetchMonobankRatesAndCurrencies.mockReset().mockResolvedValue(ApiResponse.fail(0, 'not under test'));
});
afterEach(() => vi.restoreAllMocks());

describe('Monobank refresh: one request a minute', () => {
  it('a click right after the automatic load is answered from it, without a request', async () => {
    const { result } = render();
    await act(async () => { await Promise.resolve(); });
    expect(api.getUserInfo).toHaveBeenCalledTimes(1);

    now += 20_000;
    await act(async () => { await result.current.refreshMonobank(); });
    expect(api.getUserInfo).toHaveBeenCalledTimes(1);
  });

  it('after a manual refresh the button waits out the minute, then loads again', async () => {
    const { result } = render();
    await act(async () => { await Promise.resolve(); });
    now += 61_000;
    await act(async () => { await result.current.refreshMonobank(); });
    expect(api.getUserInfo).toHaveBeenCalledTimes(2);

    now += 30_000;
    expect(sourceView(result.current.tracker.current(), 'monobank', now).blockedUntil).toBe(now + 30_000);
    await act(async () => { await result.current.refreshMonobank(); });
    expect(api.getUserInfo).toHaveBeenCalledTimes(2);

    now += 30_000;
    expect(sourceView(result.current.tracker.current(), 'monobank', now).blockedUntil).toBe(0);
    await act(async () => { await result.current.refreshMonobank(); });
    expect(api.getUserInfo).toHaveBeenCalledTimes(3);
  });

  it('a rejected token stops the button (no retry); a rate limit keeps it spinning for a retry', async () => {
    api.getUserInfo.mockResolvedValueOnce(ApiResponse.fail(403, 'Unknown token'));
    const { result } = render();
    await act(async () => { await Promise.resolve(); });
    expect(stateOf(result.current.tracker.current(), 'monobank').error?.kind).toBe('fatal');
    expect(activeUnder(result.current.tracker.current(), 'monobank')).toBe(false);

    api.getUserInfo.mockResolvedValueOnce(ApiResponse.fail(429, 'Too many requests'));
    now += 61_000;
    await act(async () => { await result.current.refreshMonobank(); });
    expect(stateOf(result.current.tracker.current(), 'monobank').error?.kind).toBe('retry');
    expect(activeUnder(result.current.tracker.current(), 'monobank')).toBe(true);
  });

  it('nothing loads for a switched-off integration', async () => {
    const { result } = render(false);
    await act(async () => { await result.current.refreshMonobank(); });
    expect(api.getUserInfo).not.toHaveBeenCalled();
    // (the public exchange rates still load: they need no account)
    expect(Object.keys(result.current.tracker.current())).toEqual(['prices/monobank']);
  });

  it('demo mode: the button spins briefly, nothing is requested', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    try {
      const { result } = render(true, true);
      let done: Promise<void> = Promise.resolve();
      act(() => { done = result.current.refreshMonobank(); });
      await act(async () => { await Promise.resolve(); });
      expect(activeUnder(result.current.tracker.current(), 'monobank')).toBe(true);
      await act(async () => { vi.advanceTimersByTime(1_000); await done; });
      expect(activeUnder(result.current.tracker.current(), 'monobank')).toBe(false);
      expect(api.getUserInfo).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Monobank exchange rates', () => {
  it('are asked again every 5 minutes, not every minute: Monobank updates them no more often', async () => {
    api.fetchMonobankRatesAndCurrencies.mockResolvedValue(ApiResponse.success(200, { rates: [], currencies: {} }));
    vi.useFakeTimers({ toFake: ['setInterval'] });
    try {
      render(false);
      await act(async () => { await Promise.resolve(); });
      expect(api.fetchMonobankRatesAndCurrencies).toHaveBeenCalledTimes(1);

      now += 60_000;
      await act(async () => { vi.advanceTimersByTime(60_000); });
      expect(api.fetchMonobankRatesAndCurrencies).toHaveBeenCalledTimes(1);

      now += 4 * 60_000;
      await act(async () => { vi.advanceTimersByTime(4 * 60_000); });
      expect(api.fetchMonobankRatesAndCurrencies).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Monobank exchange rates that fail', () => {
  it('are retried twice a minute apart, then every 5 minutes: an address that keeps asking gets blocked', async () => {
    api.fetchMonobankRatesAndCurrencies.mockResolvedValue(ApiResponse.fail(429, 'Too many requests'));
    vi.useFakeTimers({ toFake: ['setInterval'] });
    try {
      render(false);
      await act(async () => { await Promise.resolve(); });
      const askedAt: number[] = [0];
      let calls = 1;
      for (let t = 0; t < 12 * 60_000; t += 2_000) {
        now += 2_000;
        await act(async () => { vi.advanceTimersByTime(2_000); });
        if (api.fetchMonobankRatesAndCurrencies.mock.calls.length > calls) {
          calls = api.fetchMonobankRatesAndCurrencies.mock.calls.length;
          askedAt.push((now - 1_000_000) / 1000);
        }
      }
      expect(askedAt).toEqual([0, 60, 120, 420, 720]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a manual refresh of the Monobank exchange rates', () => {
  it('is answered from rates under 5 minutes old: Monobank has no newer ones', async () => {
    api.fetchMonobankRatesAndCurrencies.mockResolvedValue(ApiResponse.success(200, { rates: [], currencies: {} }));
    const { result } = render(false);
    await act(async () => { await Promise.resolve(); });
    expect(api.fetchMonobankRatesAndCurrencies).toHaveBeenCalledTimes(1);

    now += 2 * 60_000;
    await act(async () => { await result.current.refreshMonobankRates(); });
    expect(api.fetchMonobankRatesAndCurrencies).toHaveBeenCalledTimes(1);

    now += 3 * 60_000;
    await act(async () => { await result.current.refreshMonobankRates(); });
    expect(api.fetchMonobankRatesAndCurrencies).toHaveBeenCalledTimes(2);
  });
});

/** Steps the clock by 2 s ticks for `ms`, and returns when (s since the start) `fn` was called anew. */
async function callsOver(fn: { mock: { calls: unknown[] } }, ms: number) {
  const at: number[] = [];
  let calls = fn.mock.calls.length;
  for (let t = 0; t < ms; t += 2_000) {
    now += 2_000;
    await act(async () => { vi.advanceTimersByTime(2_000); });
    if (fn.mock.calls.length > calls) {
      calls = fn.mock.calls.length;
      at.push((now - 1_000_000) / 1000);
    }
  }
  return at;
}

describe('Monobank accounts that fail', () => {
  it('are retried twice a minute apart, then every 5 minutes, not on top of the regular poll', async () => {
    api.getUserInfo.mockResolvedValue(ApiResponse.fail(429, 'Too many requests'));
    vi.useFakeTimers({ toFake: ['setInterval'] });
    try {
      render();
      await act(async () => { await Promise.resolve(); });
      expect(api.getUserInfo).toHaveBeenCalledTimes(1);
      expect(await callsOver(api.getUserInfo, 12 * 60_000)).toEqual([60, 120, 420, 720]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('failed Monobank exchange rates while the wallet is locked', () => {
  it('wait until it is opened, then are retried at once', async () => {
    api.fetchMonobankRatesAndCurrencies.mockResolvedValue(ApiResponse.fail(429, 'Too many requests'));
    vi.useFakeTimers({ toFake: ['setInterval'] });
    try {
      const { rerender } = renderHook(({ active }) => {
        const tracker = useRefreshTracker();
        return MonobankLoader(false, true, inMemoryStorageFactory, inMemoryStorageFactory, false, null, tracker, active);
      }, { initialProps: { active: false } });
      await act(async () => { await Promise.resolve(); });
      expect(api.fetchMonobankRatesAndCurrencies).toHaveBeenCalledTimes(1); // the load at start still runs

      expect(await callsOver(api.fetchMonobankRatesAndCurrencies, 15 * 60_000)).toEqual([]);

      rerender({ active: true });
      expect(await callsOver(api.fetchMonobankRatesAndCurrencies, 4_000)).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
