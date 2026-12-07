import type { Mock } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import appClock, { ServerTime } from './appClock';
import useServerTime, { ASK_AGAIN, ASK_EVERY } from './useServerTime';

const START = Date.UTC(2026, 11, 7, 12);
const AHEAD = 3_600_000; // the server's time is an hour ahead of the device's
let answers: Array<ServerTime | null | 'hang'>;
let ask: Mock<[], Promise<ServerTime | null>>;
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  // (performance.now goes on as time passes; setSystemTime moves only the device's clock)
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] });
  vi.setSystemTime(START);
  answers = [];
  ask = vi.fn(() => {
    const answer = answers.length ? answers.shift() : { server: Date.now() + AHEAD, local: Date.now() };
    return answer === 'hang' ? new Promise<ServerTime | null>(() => undefined) : Promise.resolve(answer ?? null);
  });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("the server's time", () => {
  it('is asked for at once, and puts the clock right', async () => {
    renderHook(() => useServerTime(ask, true));
    await pass(0);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(appClock.known()).toBe(true);
    expect(appClock.now()).toBe(Date.now() + AHEAD);
  });

  it('is asked for again every hour, or a minute after no server answered', async () => {
    answers = [null];
    renderHook(() => useServerTime(ask, true));
    await pass(0);
    expect(appClock.known()).toBe(false);
    await pass(ASK_AGAIN);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(appClock.known()).toBe(true);
    await pass(ASK_EVERY - 10_000);
    expect(ask).toHaveBeenCalledTimes(2);
    await pass(10_000);
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it('is asked for again when the device clock jumps, and the clock is not known meanwhile', async () => {
    renderHook(() => useServerTime(ask, true));
    await pass(0);
    answers = ['hang'];
    vi.setSystemTime(Date.now() - 24 * 3_600_000); // put back a day
    await pass(5_000);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(appClock.known()).toBe(false);
  });

  it('given before the device clock jumped is of no use', async () => {
    let answer: (t: ServerTime) => void = () => undefined;
    ask.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    renderHook(() => useServerTime(ask, true));
    await pass(0);
    const old = { server: Date.now() + AHEAD, local: Date.now() };
    answers = ['hang'];
    vi.setSystemTime(Date.now() + 2 * 3_600_000);
    await pass(5_000);
    await act(async () => answer(old));
    expect(appClock.known()).toBe(false);
  });

  it('is not asked for while the wallet is closed, and is asked again when it opens', async () => {
    const { rerender } = renderHook(({ open }) => useServerTime(ask, open), { initialProps: { open: false } });
    await pass(60_000);
    expect(ask).not.toHaveBeenCalled();
    rerender({ open: true });
    await pass(0);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('is not asked for at all where there is no server to ask (the demo): the device clock is taken as it is', async () => {
    renderHook(() => useServerTime(undefined, true));
    expect([appClock.known(), appClock.now()]).toEqual([true, Date.now()]);
  });
});
