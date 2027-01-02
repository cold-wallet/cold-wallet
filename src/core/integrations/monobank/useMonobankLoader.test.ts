import { act, renderHook } from '@testing-library/react';
import useMonobankLoader, { keepLastKnown } from './useMonobankLoader';
import useRefreshTracker from '../../refresh/useRefreshTracker';
import { activeUnder, stateOf } from '../../refresh/refreshState';
import { headerView, sourceView } from '../../refresh/describe';
import inMemoryStorageFactory from '../../../web/storage/InMemoryStorageFactory';
import ApiResponse from '../../domain/ApiResponse';
import AssetDTO, { fiat } from '../../domain/AssetDTO';
import { expectLogs } from '../../../testLogs';

expectLogs(/^Error fetching (rates|user data) from monobank: /);

const { api, UNREADABLE } = vi.hoisted(() => ({
  api: { getUserInfo: vi.fn(), fetchMonobankRatesAndCurrencies: vi.fn() },
  UNREADABLE: "Monobank's answer could not be read",
}));
vi.mock('./monobankApiClient', () => ({ default: api, MONOBANK_UNREADABLE: UNREADABLE }));

const accounts = { clientId: 'c', name: 'n', webHookUrl: '', permissions: '', accounts: [], jars: [] };

function render(enabled = true, demo = false) {
  return renderHook(() => {
    const tracker = useRefreshTracker();
    const loader = useMonobankLoader(demo, !demo, inMemoryStorageFactory, inMemoryStorageFactory, enabled, enabled ? 'test-token' : null, tracker);
    return { tracker, ...loader };
  });
}

let now = 1_000_000;
beforeEach(() => {
  now = 1_000_000;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  api.getUserInfo.mockReset().mockResolvedValue(ApiResponse.success(200, { data: accounts, unread: [] }));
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
      expect(api.fetchMonobankRatesAndCurrencies).toHaveBeenCalledTimes(1);
      expect(await callsOver(api.fetchMonobankRatesAndCurrencies, 12 * 60_000)).toEqual([60, 120, 420, 720]);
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
        return useMonobankLoader(false, true, inMemoryStorageFactory, inMemoryStorageFactory, false, null, tracker, active);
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

const card = (id: string, amount: string) => new AssetDTO(id, 'UAH', amount, `UAH ${id}`, 2, fiat, false, true);
const answer = (cards: AssetDTO[], unread: { id: string; name: string }[] = []) =>
  ApiResponse.success(200, { data: { ...accounts, accounts: cards }, unread });

describe('a Monobank card spent into its credit line', () => {
  it('loads: the refresh ends, and nothing is retried', async () => {
    api.getUserInfo.mockResolvedValue(answer([card('monobank_black', '-10')]));
    const { result } = render();
    await act(async () => { await Promise.resolve(); });
    expect(result.current.monobankUserData?.accounts.map((a) => a.amount)).toEqual(['-10']);
    expect(activeUnder(result.current.tracker.current(), 'monobank')).toBe(false);
  });
});

describe('a Monobank account that came but could not be read', () => {
  it('keeps its last amount; the button spins as while loading, the tooltip names it', async () => {
    api.getUserInfo.mockResolvedValueOnce(answer([card('monobank_a', '100'), card('monobank_b', '50')]));
    const { result } = render();
    await act(async () => { await Promise.resolve(); });

    api.getUserInfo.mockResolvedValueOnce(answer([card('monobank_a', '120')], [{ id: 'monobank_b', name: 'Card 4441' }]));
    now += 61_000;
    await act(async () => { await result.current.refreshMonobank(); });
    expect(result.current.monobankUserData?.accounts.map((a) => [a.id, a.amount]))
      .toEqual([['monobank_a', '120'], ['monobank_b', '50']]);
    const view = sourceView(result.current.tracker.current(), 'monobank', now);
    expect([view.spinning, view.tone]).toEqual([true, 'idle']);
    expect(view.title).toContain('Card 4441 is being updated · retrying in 60 s');
    // the header's button stays still: only Monobank's spins
    const header = headerView(result.current.tracker.current(), now);
    expect([header.spinning, header.tone]).toEqual([false, 'idle']);
    expect(header.title).toContain('Monobank: Card 4441 is being updated');

    // on its way again: the tooltip says so
    let answered: (r: unknown) => void = () => undefined;
    api.getUserInfo.mockReturnValueOnce(new Promise((r) => { answered = r; }));
    now += 61_000;
    let retried: Promise<void> = Promise.resolve();
    act(() => { retried = result.current.refreshMonobank(); });
    await act(async () => { await Promise.resolve(); });
    expect(sourceView(result.current.tracker.current(), 'monobank', now).title).toContain('Card 4441 is being updated · retrying now');
    // a request on its way spins the header too, as any load does
    expect(headerView(result.current.tracker.current(), now).spinning).toBe(true);
    await act(async () => { answered(answer([card('monobank_a', '120')], [{ id: 'monobank_b', name: 'Card 4441' }])); await retried; });

    // read again: the button stops
    api.getUserInfo.mockResolvedValueOnce(answer([card('monobank_a', '120'), card('monobank_b', '55')]));
    now += 61_000;
    await act(async () => { await result.current.refreshMonobank(); });
    expect(result.current.monobankUserData?.accounts.map((a) => a.amount)).toEqual(['120', '55']);
    expect(activeUnder(result.current.tracker.current(), 'monobank')).toBe(false);
  });

  it('is asked again twice a minute apart, then every 5 minutes, not on top of the regular poll', async () => {
    api.getUserInfo.mockResolvedValue(answer([card('monobank_a', '100')], [{ id: 'monobank_b', name: 'Card 4441' }]));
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

  it('when the request then fails, is asked again a minute apart at most, backing off from that failure', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    api.getUserInfo.mockResolvedValueOnce(answer([card('monobank_a', '100')], [{ id: 'monobank_b', name: 'Card 4441' }]));
    api.getUserInfo.mockResolvedValue(ApiResponse.fail(429, 'Too many requests'));
    vi.useFakeTimers({ toFake: ['setInterval'] });
    try {
      render();
      await act(async () => { await Promise.resolve(); });
      // the first failure at 60 s, then 60 s, 60 s, 5 min, as any failed request
      expect(await callsOver(api.getUserInfo, 12 * 60_000)).toEqual([60, 120, 180, 480]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('waits out the minute after a manual refresh, and the button counts it down', async () => {
    api.getUserInfo.mockResolvedValueOnce(answer([card('monobank_a', '100')]));
    const { result } = render();
    await act(async () => { await Promise.resolve(); });
    api.getUserInfo.mockResolvedValue(answer([card('monobank_a', '100')], [{ id: 'monobank_b', name: 'Card 4441' }]));
    now += 61_000;
    await act(async () => { await result.current.refreshMonobank(); });
    expect(sourceView(result.current.tracker.current(), 'monobank', now).blockedUntil).toBe(now + 60_000);

    // and on the next one, with the unread account in the request
    now += 61_000;
    await act(async () => { await result.current.refreshMonobank(); });
    expect(api.getUserInfo).toHaveBeenCalledTimes(3);
    now += 20_000;
    expect(sourceView(result.current.tracker.current(), 'monobank', now).blockedUntil).toBe(now + 40_000);
  });

  it('is no longer retried once the token is rejected', async () => {
    api.getUserInfo.mockResolvedValueOnce(answer([], [{ id: 'monobank_b', name: 'Card 4441' }]));
    const { result } = render();
    await act(async () => { await Promise.resolve(); });
    api.getUserInfo.mockResolvedValueOnce(ApiResponse.fail(403, 'Unknown token'));
    now += 61_000;
    await act(async () => { await result.current.refreshMonobank(); });
    expect(activeUnder(result.current.tracker.current(), 'monobank')).toBe(false);
  });
});

describe('a Monobank answer that could not be read', () => {
  it('keeps the accounts loaded before; the button spins as while loading, the tooltip says why', async () => {
    api.getUserInfo.mockResolvedValueOnce(answer([card('monobank_a', '100')]));
    const { result } = render();
    await act(async () => { await Promise.resolve(); });

    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    api.getUserInfo.mockResolvedValueOnce(ApiResponse.fail(0, UNREADABLE));
    now += 61_000;
    await act(async () => { await result.current.refreshMonobank(); });
    expect(result.current.monobankUserData?.accounts.map((a) => a.amount)).toEqual(['100']);
    const view = sourceView(result.current.tracker.current(), 'monobank', now);
    expect([view.spinning, view.tone]).toEqual([true, 'idle']);
    expect(view.title).toContain("Monobank's answer could not be read · retrying in 60 s");
    // the header's button stays still: only Monobank's spins
    expect(headerView(result.current.tracker.current(), now).spinning).toBe(false);
  });
});

describe('keepLastKnown', () => {
  it('adds the last known holding of each unread account or jar, if there was one', () => {
    const prev = { ...accounts, accounts: [card('monobank_a', '1'), card('monobank_b', '2')], jars: [card('monobank_jar_j', '3')] };
    const now = { ...accounts, accounts: [card('monobank_a', '9')], jars: [] };
    const unread = [{ id: 'monobank_b', name: 'b' }, { id: 'monobank_jar_j', name: 'j' }, { id: 'monobank_new', name: 'n' }];
    const kept = keepLastKnown(now, unread, prev);
    expect(kept.accounts.map((a) => [a.id, a.amount])).toEqual([['monobank_a', '9'], ['monobank_b', '2']]);
    expect(kept.jars.map((a) => a.id)).toEqual(['monobank_jar_j']);
    expect(keepLastKnown(now, unread, null)).toBe(now);
  });
});

/** Monobank switched on: its answer is taken, as it is while it is still waited for */
async function switchOn(result: { current: ReturnType<typeof useMonobankLoader> }, token: string) {
  let answer: Awaited<ReturnType<typeof result.current.connectMonobank>> = { refused: 'failed' };
  await act(async () => { answer = await result.current.connectMonobank({ token }); if ('take' in answer) answer.take(); });
  return answer;
}

describe('Monobank switched on', () => {
  it('is answered as the loader takes its own: last amounts kept, unread accounts retried quietly', async () => {
    api.getUserInfo.mockResolvedValueOnce(answer([card('monobank_a', '100'), card('monobank_b', '50')]));
    const { result } = render();
    await act(async () => { await Promise.resolve(); });

    now += 61_000;
    api.getUserInfo.mockResolvedValueOnce(answer([card('monobank_a', '120')], [{ id: 'monobank_b', name: 'Card 4441' }]));
    await switchOn(result, 'new-token');
    expect(api.getUserInfo).toHaveBeenLastCalledWith('new-token');
    expect(result.current.monobankUserData?.accounts.map((a) => [a.id, a.amount]))
      .toEqual([['monobank_a', '120'], ['monobank_b', '50']]);
    const view = sourceView(result.current.tracker.current(), 'monobank', now);
    expect([view.spinning, view.tone]).toEqual([true, 'idle']);
    expect(view.title).toContain('Card 4441 is being updated · retrying in 60 s');
  });

  it('off and on again within the minute is answered from the last answer, for that token only', async () => {
    api.getUserInfo.mockResolvedValueOnce(answer([card('monobank_a', '100')]));
    const { result } = render();
    await act(async () => { await Promise.resolve(); });
    now += 30_000;
    expect(await switchOn(result, 'test-token')).toHaveProperty('take');
    expect(api.getUserInfo).toHaveBeenCalledTimes(1);
    expect(result.current.monobankUserData?.accounts.map((a) => a.amount)).toEqual(['100']);
    api.getUserInfo.mockResolvedValueOnce(answer([card('monobank_x', '7')]));
    await switchOn(result, 'another');
    expect(api.getUserInfo).toHaveBeenCalledTimes(2);
    // a minute later it is asked again
    now += 60_000;
    await switchOn(result, 'another');
    expect(api.getUserInfo).toHaveBeenCalledTimes(3);
  });

  it('the last answer is not used once the wallet was locked or replaced', async () => {
    const { result } = render();
    await act(async () => { await Promise.resolve(); });
    act(() => { result.current.tracker.reset(); });
    await switchOn(result, 'test-token');
    expect(api.getUserInfo).toHaveBeenCalledTimes(2);
  });

  it('tells why it did not go on, and changes nothing then', async () => {
    const { result } = render(false);
    const why = async (code: number) => {
      api.getUserInfo.mockResolvedValueOnce(ApiResponse.fail(code, 'x'));
      return switchOn(result, 't');
    };
    expect(await why(403)).toEqual({ refused: 'rejected' });
    expect(await why(429)).toEqual({ refused: 'wait' });
    expect(await why(0)).toEqual({ refused: 'no-answer' });
    // (dots of a hidden token, an invisible character: no browser sends them)
    api.getUserInfo.mockClear();
    expect([await switchOn(result, '••••'), await switchOn(result, 'ab\u200bcd')]).toEqual([{ refused: 'letters' }, { refused: 'letters' }]);
    expect(api.getUserInfo).not.toHaveBeenCalled();
    expect(result.current.tracker.current()).not.toHaveProperty('monobank');
  });
});

describe('a Monobank answer asked with a token no longer set', () => {
  it('does not land: the new client\'s accounts are there', async () => {
    let token = 'old-token';
    const { result, rerender } = renderHook(() => {
      const tracker = useRefreshTracker();
      return { tracker, ...useMonobankLoader(false, true, inMemoryStorageFactory, inMemoryStorageFactory, true, token, tracker) };
    });
    await act(async () => { await Promise.resolve(); });

    let answered: (r: unknown) => void = () => undefined;
    api.getUserInfo.mockReturnValueOnce(new Promise((r) => { answered = r; }));
    now += 61_000;
    let refreshed: Promise<void> = Promise.resolve();
    act(() => { refreshed = result.current.refreshMonobank(); });
    await act(async () => { await Promise.resolve(); });
    expect(api.getUserInfo).toHaveBeenLastCalledWith('old-token');
    // the new token is saved while the old one's request is on its way
    api.getUserInfo.mockResolvedValueOnce(answer([card('monobank_new', '5')]));
    await switchOn(result, 'new-token');
    token = 'new-token';
    rerender();
    await act(async () => { answered(answer([card('monobank_old', '7')])); await refreshed; });
    expect(result.current.monobankUserData?.accounts.map((a) => a.id)).toEqual(['monobank_new']);
  });
});

describe('switching Monobank on', () => {
  it("counts as Monobank's request of this minute: the poll and the button wait it out", async () => {
    api.getUserInfo.mockResolvedValue(answer([card('monobank_a', '100')]));
    vi.useFakeTimers({ toFake: ['setInterval'] });
    try {
      const { result } = render();
      await act(async () => { await Promise.resolve(); });
      expect(api.getUserInfo).toHaveBeenCalledTimes(1);

      // Monobank is switched on a second before the 5-minute poll
      now += 299_000;
      await act(async () => { vi.advanceTimersByTime(299_000); });
      api.getUserInfo.mockResolvedValueOnce(answer([card('monobank_a', '110')]));
      await switchOn(result, 'test-token');
      expect(api.getUserInfo).toHaveBeenCalledTimes(2);
      expect(sourceView(result.current.tracker.current(), 'monobank', now).blockedUntil).toBe(now + 60_000);
      // the next poll comes 5 minutes after that (the interval ticks at 600 s), not at its next tick
      const polls = await callsOver(api.getUserInfo, 6 * 60_000);
      expect(polls).toHaveLength(1);
      expect(polls[0]).toBeGreaterThanOrEqual(600);
    } finally {
      vi.useRealTimers();
    }
  });
});
