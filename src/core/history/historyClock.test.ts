import type { Mock } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import useHistoryClock, { ASK_EVERY, ServerTime } from './historyClock';

const START = Date.UTC(2026, 11, 7, 12);
const AHEAD = 3_600_000; // the server's time is an hour ahead of the device's
let answers: Array<ServerTime | null | 'hang'>;
let ask: Mock<[], Promise<ServerTime | null>>;
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const open = (active = true) => renderHook(({ on }) => useHistoryClock(ask, on), { initialProps: { on: active } });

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

describe("the history's clock", () => {
  it("says nothing while the server is asked, then the server's time", async () => {
    answers = ['hang'];
    const { result } = open();
    expect(result.current.time()).toBeNull();
    expect(ask).toHaveBeenCalledTimes(1);
    const { result: other } = open();
    await pass(0);
    expect(other.current.time()).toEqual({ at: Date.now() + AHEAD, sure: true });
  });

  it("says the device's time, not sure, when the server didn't answer, and asks again soon", async () => {
    answers = [null];
    const { result } = open();
    await pass(0);
    expect(result.current.time()).toEqual({ at: Date.now(), sure: false });
    await pass(15_000); // a phone just woken up is often online a few seconds later
    expect(ask).toHaveBeenCalledTimes(2);
    expect(result.current.time()).toEqual({ at: Date.now() + AHEAD, sure: true });
  });

  it("asks less and less often while no server answers, and soon again after the clock jumped", async () => {
    ask.mockImplementation(async () => null);
    open();
    const asks = async (ms: number) => { const before = ask.mock.calls.length; await pass(ms); return ask.mock.calls.length - before; };
    await pass(0);
    expect(await asks(15_000)).toBe(1); // 15 s
    expect(await asks(25_000)).toBe(0);
    expect(await asks(5_000)).toBe(1); // 30 s
    await pass(6 * 60 * 60_000);
    // two minutes at most: back online after a while, it is soon asked again
    expect(await asks(125_000)).toBe(1);
    expect(await asks(125_000)).toBe(1);
    vi.setSystemTime(Date.now() + 3_600_000);
    expect(await asks(5_000)).toBe(1); // the jump
    expect(await asks(15_000)).toBe(1); // 15 s again
  });

  it('asks again every hour', async () => {
    open();
    await pass(ASK_EVERY - 5_000);
    expect(ask).toHaveBeenCalledTimes(1);
    await pass(5_000);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('sees a jump of the device clock the moment it is asked for the time, and asks the server again', async () => {
    const { result } = open();
    await pass(0);
    answers = ['hang'];
    vi.setSystemTime(Date.now() - 30 * 24 * 3_600_000); // put back a month
    expect(result.current.time()).toBeNull(); // not a time a month back, "sure"
    await pass(5_000);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('waits for a new answer, not the device clock, when the clock jumped while the server was being asked', async () => {
    let answer: (t: ServerTime | null) => void = () => undefined;
    ask.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    const { result } = open();
    vi.setSystemTime(Date.now() - 30 * 24 * 3_600_000); // put back a month, the first answer on its way
    await pass(5_000); // the jump is seen
    await act(async () => answer(null)); // rejected: the trip didn't add up
    expect(result.current.time()).toBeNull(); // not the device's time a month back
    await pass(5_000);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(result.current.time()).toEqual({ at: Date.now() + AHEAD, sure: true });
  });

  it('asks at once when the wallet opens again, without waiting for an answer asked for before it was locked', async () => {
    const { result, rerender } = open();
    await pass(0);
    answers = ['hang'];
    vi.setSystemTime(Date.now() + 2 * 3_600_000);
    await pass(5_000); // the jump is seen; this ask never ends
    expect(ask).toHaveBeenCalledTimes(2);
    rerender({ on: false });
    rerender({ on: true });
    await pass(0);
    expect(ask).toHaveBeenCalledTimes(3);
    expect(result.current.time()).toEqual({ at: Date.now() + AHEAD, sure: true });
  });

  it('is not asked while the wallet is closed, and is asked again when it opens', async () => {
    const { rerender } = open(false);
    await pass(60_000);
    expect(ask).not.toHaveBeenCalled();
    rerender({ on: true });
    await pass(0);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("is the device's clock where there is no server to ask (the demo, tests)", () => {
    const { result } = renderHook(() => useHistoryClock(undefined, true));
    expect(result.current.time()).toEqual({ at: Date.now(), sure: true });
  });
});
