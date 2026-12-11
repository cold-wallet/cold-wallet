import type { Mock } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { HistoryStore } from '../domain/HistoryStore';
import { HistoryPoint, POINT_EVERY } from './balanceHistory';
import { takeSnapshot } from './snapshot';
import { historySources } from './historySources';
import { begin, fail, RefreshStatus, succeed } from '../refresh/refreshState';
import { CORE_SECTIONS, HEAVY_SECTIONS } from '../integrations/binance/binanceApiClient';
import AssetDTO, { AssetType } from '../domain/AssetDTO';
import { UserSettings } from '../domain/UserData';
import PriceService from '../services/PriceService';
import type { Snapshot } from './snapshot';
import useBalanceHistory, { FIRST_POINT_AFTER } from './useBalanceHistory';
import type { ServerTime } from './historyClock';

const START = Math.floor(Date.UTC(2026, 11, 3, 12) / POINT_EVERY) * POINT_EVERY;
const snapshot = (settled = true, sources = ['manual'], prices = 0): Snapshot => ({ point: { at: Date.now(), amounts: new Map(), prices: new Map(Array.from({ length: prices }, (_, i) => [`crypto:C${i}`, 1])), sources, complete: settled }, balances: new Map(), settled });
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

/** what the server says when asked: its time (`offset` from the device's), nothing (no answer), or it is
 *  still being asked (`answer` gives its time then) */
let serverSays: 'time' | 'nothing' | 'asking';
let offset: number;
let answer: () => void;
const serverTime = vi.fn((): Promise<ServerTime | null> => {
  const time = () => ({ server: Date.now() + offset, local: Date.now() });
  if (serverSays === 'asking') return new Promise((resolve) => { answer = () => resolve(time()); });
  return Promise.resolve(serverSays === 'time' ? time() : null);
});
let add: Mock<unknown[], Promise<void>>;
let take: Mock<[number, boolean, number], Snapshot | null>;
const hook = (more: Record<string, unknown> = {}) => {
  const props = { serverTime, store: { add, read: vi.fn() } as unknown as HistoryStore | undefined, historyKey: 'k1' as string | null, open: true, since: 0 as unknown, manual: 'before', take, ...more };
  return { ...renderHook((p: typeof props) => useBalanceHistory(p), { initialProps: props }), props };
};
const savedFor = () => add.mock.calls.map(([key]) => key);

beforeEach(() => {
  // (performance.now goes on as time passes; setSystemTime moves only the device's clock)
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] });
  vi.setSystemTime(START);
  serverSays = 'time';
  offset = 0;
  serverTime.mockClear();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  add = vi.fn(async (): Promise<void> => undefined);
  take = vi.fn((_now: number, _waited: boolean, _at: number): Snapshot | null => snapshot());
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('recording the history', () => {
  it('says how many points were saved, so what is shown from it is read again', async () => {
    const { result } = hook();
    expect(result.current).toBe(0);
    await pass(5_000);
    expect(result.current).toBe(1);
    // (one that couldn't be saved isn't counted)
    add.mockRejectedValueOnce(new Error('full'));
    await pass(POINT_EVERY);
    expect(add).toHaveBeenCalledTimes(2);
    expect(result.current).toBe(1);
  });

  it('records once every 15 minutes', async () => {
    hook();
    await pass(POINT_EVERY - 1_000);
    expect(add).toHaveBeenCalledTimes(1);
    await pass(6_000);
    expect(add).toHaveBeenCalledTimes(2);
    expect(take).toHaveBeenCalledTimes(2); // nothing is worked out in between
  });

  it("waits while a server is asked, then records by the server's time", async () => {
    take.mockImplementation((_now, _waited, at) => ({ ...snapshot(), point: { ...snapshot().point, at } }));
    serverSays = 'asking';
    offset = 3 * 3_600_000; // the device's clock is three hours behind
    hook();
    await pass(60_000);
    expect(add).not.toHaveBeenCalled();
    await act(async () => answer());
    await pass(5_000);
    expect(add).toHaveBeenCalledTimes(1);
    expect(add.mock.calls[0][1]).toMatchObject({ at: Date.now() + offset });
    expect(add.mock.calls[0][1]).not.toHaveProperty('unsure');
  });

  it("records by the device's clock when no server answered, and marks the point", async () => {
    serverSays = 'nothing';
    hook();
    await pass(5_000);
    expect(add).toHaveBeenCalledTimes(1);
    expect(add.mock.calls[0][1]).toMatchObject({ unsure: true });
  });

  it("records the quarter of an hour again as soon as a server answers", async () => {
    serverSays = 'nothing';
    hook();
    await pass(5_000);
    expect(add.mock.calls[0][1]).toMatchObject({ unsure: true });
    serverSays = 'time'; // no further off than the device's
    await pass(15_000);
    expect(add).toHaveBeenCalledTimes(2);
    expect(add.mock.calls[1][1]).not.toHaveProperty('unsure');
    await pass(60_000);
    expect(add).toHaveBeenCalledTimes(2); // and that's it
  });

  it('goes on every 15 minutes when the device clock is put back', async () => {
    take.mockImplementation((_now, _waited, at) => ({ ...snapshot(), point: { ...snapshot().point, at } }));
    hook();
    await pass(5_000);
    expect(add).toHaveBeenCalledTimes(1);
    offset = 24 * 3_600_000; // the server's time stays as it was
    vi.setSystemTime(Date.now() - offset);
    await pass(POINT_EVERY);
    expect(add).toHaveBeenCalledTimes(2);
    const [first, second] = add.mock.calls.map(([, p]) => (p as HistoryPoint).at);
    expect(Math.floor(second / POINT_EVERY) - Math.floor(first / POINT_EVERY)).toBe(1);
  });

  it('not while locked, without a key, or without a store (the demo)', async () => {
    hook({ open: false });
    hook({ historyKey: null });
    hook({ store: undefined });
    await pass(2 * POINT_EVERY);
    expect(take).not.toHaveBeenCalled();
    expect(serverTime).not.toHaveBeenCalled(); // nobody is asked the time for nothing
  });

  it('looks again until there is enough, and says when a few seconds have passed', async () => {
    take.mockImplementation((_now, waited) => waited ? snapshot(false) : null);
    hook();
    await pass(FIRST_POINT_AFTER - 5_000);
    expect(add).not.toHaveBeenCalled();
    await pass(5_000);
    expect(add).toHaveBeenCalledTimes(1);
  });

  it('replaces a point with something missing by a full one, not by another such one', async () => {
    take.mockImplementation(() => snapshot(false));
    hook();
    await pass(3 * 60_000);
    expect(add).toHaveBeenCalledTimes(1);
    take.mockImplementation(() => snapshot(true));
    await pass(35_000);
    expect(add).toHaveBeenCalledTimes(2);
    await pass(3 * 60_000);
    expect(add).toHaveBeenCalledTimes(2);
  });

  it('takes a point that has one more source read again, while another is still on its way', async () => {
    take.mockImplementation(() => ({ ...snapshot(false, ['manual', 'okx']), point: { ...snapshot(false, ['manual', 'okx']).point, kept: ['okx'] } }));
    hook();
    await pass(60_000);
    expect(add).toHaveBeenCalledTimes(1);
    take.mockImplementation(() => snapshot(false, ['manual', 'okx']));
    await pass(3 * 60_000);
    expect(add).toHaveBeenCalledTimes(2);
  });

  it('records what there is a few seconds after opening, then a fuller point at each look while it loads', async () => {
    take.mockImplementation((_now, waited) => waited ? snapshot(false) : null);
    hook();
    await pass(FIRST_POINT_AFTER);
    expect(add).toHaveBeenCalledTimes(1);
    // a price came: in its place at the next look
    take.mockImplementation(() => snapshot(false, ['manual'], 1));
    await pass(5_000);
    expect(add).toHaveBeenCalledTimes(2);
    // an exchange loaded
    take.mockImplementation(() => snapshot(false, ['manual', 'okx'], 1));
    await pass(5_000);
    expect(add).toHaveBeenCalledTimes(3);
    // nothing more: not again
    await pass(20_000);
    expect(add).toHaveBeenCalledTimes(3);
    // after the first minute only every 30 seconds
    await pass(20_000);
    take.mockClear();
    await pass(60_000);
    expect(take).toHaveBeenCalledTimes(2);
    take.mockImplementation(() => snapshot(false, ['manual', 'okx'], 2));
    await pass(30_000);
    expect(add).toHaveBeenCalledTimes(4);
  });

  it('takes the price that came in place of one a point took from an earlier point as a fuller point', async () => {
    const borrowing = (): Snapshot => {
      const s = snapshot(false, ['manual'], 1);
      s.point.borrowed = ['crypto:C0'];
      return s;
    };
    take.mockImplementation((_now, waited) => waited ? borrowing() : null);
    hook();
    await pass(FIRST_POINT_AFTER);
    expect(add).toHaveBeenCalledTimes(1);
    // the same one again: not
    await pass(5_000);
    expect(add).toHaveBeenCalledTimes(1);
    // its price came: as many prices, but one more of this visit
    take.mockImplementation(() => snapshot(false, ['manual'], 1));
    await pass(5_000);
    expect(add).toHaveBeenCalledTimes(2);
  });

  it('waits again when a backup takes the place of the open wallet', async () => {
    const { rerender, props } = hook();
    await pass(2 * FIRST_POINT_AFTER);
    take.mockClear();
    rerender({ ...props, since: 1, manual: 'restored' });
    await pass(FIRST_POINT_AFTER - 2_000);
    expect(take.mock.calls.length).toBeGreaterThan(0);
    expect(take.mock.calls.every(([, waited]) => !waited)).toBe(true);
  });

  it('records a balance changed by hand at once', async () => {
    const { rerender, props } = hook();
    await pass(60_000);
    expect(add).toHaveBeenCalledTimes(1);
    rerender({ ...props, manual: 'after' });
    await pass(5_000);
    expect(add).toHaveBeenCalledTimes(2);
    await pass(60_000);
    expect(add).toHaveBeenCalledTimes(2);
  });

  it('starts over for another wallet and after a lock', async () => {
    const { rerender, props } = hook();
    await pass(10_000);
    rerender({ ...props, historyKey: 'k2' });
    await pass(2_000);
    expect(savedFor()).toEqual(['k1']); // the new wallet settles first
    await pass(8_000);
    expect(savedFor()).toEqual(['k1', 'k2']);
    rerender({ ...props, historyKey: 'k2', open: false });
    await pass(10_000);
    rerender({ ...props, historyKey: 'k2' });
    await pass(10_000);
    expect(savedFor()).toEqual(['k1', 'k2', 'k2']);
  });

  it('tries again when a point could not be saved, not more often than every 30 seconds', async () => {
    add.mockRejectedValue(new Error('QuotaExceededError'));
    hook();
    await pass(60_000);
    expect(add).toHaveBeenCalledTimes(2);
    add.mockResolvedValue(undefined);
    await pass(5 * 60_000);
    expect(add).toHaveBeenCalledTimes(3);
  });

  it('where nothing can be kept, tries once in 15 minutes after a few failures, and says so once', async () => {
    add.mockRejectedValue(new Error('no IndexedDB'));
    hook();
    await pass(POINT_EVERY - 10_000);
    expect(add).toHaveBeenCalledTimes(3);
    await pass(2 * POINT_EVERY);
    expect(add).toHaveBeenCalledTimes(5);
    expect(vi.mocked(console.warn)).toHaveBeenCalledTimes(1);
    // once it works, a new failure is told again
    add.mockResolvedValue(undefined);
    await pass(POINT_EVERY);
    expect(add).toHaveBeenCalledTimes(6);
    add.mockRejectedValue(new Error('QuotaExceededError'));
    await pass(POINT_EVERY);
    expect(add).toHaveBeenCalledTimes(9); // (again a few times, then a pause)
    expect(vi.mocked(console.warn)).toHaveBeenCalledTimes(2);
  });

  it('saves one point at a time', async () => {
    let finish = () => { /* not started */ };
    add.mockImplementation(() => new Promise<void>((r) => { finish = r; }));
    const { rerender, props } = hook();
    await pass(5_000);
    rerender({ ...props, manual: 'after' });
    await pass(60_000);
    expect(add).toHaveBeenCalledTimes(1);
    finish();
    await pass(5_000);
    expect(add).toHaveBeenCalledTimes(2);
  });
});

describe('with the snapshots the wallet takes', () => {
  it('puts the exchanges back in a point taken while the connection was coming back', async () => {
    const scopes = [...CORE_SECTIONS, ...HEAVY_SECTIONS].map((s) => `binance/${s}`);
    let status: RefreshStatus = {};
    let pricesFresh = true;
    const answer = (kind?: 'retry') => scopes.forEach((k) => {
      const started = begin(status, [k], Date.now(), false);
      status = kind ? fail(started, k, Date.now(), 'offline', kind) : succeed(started, k, Date.now());
    });
    const settings = Object.assign(new UserSettings(), { binanceIntegrationEnabled: true, binanceIntegrationApiKey: 'k', binanceIntegrationApiSecret: 's' });
    const assets = [new AssetDTO('mine', 'BTC', '1', 'mine', 8, AssetType.crypto), new AssetDTO('bn', 'BTC', '5', 'binance', 8, AssetType.crypto, true)];
    const ps = new PriceService({ BTCUSDT: '60000' }, [], {}, {});
    take.mockImplementation((now, waited, at) => takeSnapshot({
      at, waited, assets, sources: historySources({ status, settings, metaMask: null, now }), fresh: ps, anyFresh: pricesFresh,
      shown: ps, pricePending: () => false, mayHavePrice: () => false, rates: {},
    }));
    const points = () => add.mock.calls.map(([, p]) => `${(p as HistoryPoint).amounts.size} ${(p as HistoryPoint).complete}`);
    vi.setSystemTime(START + 30_000);
    answer();
    hook();
    await pass(60_000);
    expect(points()).toEqual(['2 true']);
    pricesFresh = false; // 20 minutes offline: the prices are back first, the exchange still fails
    answer('retry');
    await pass(20 * 60_000);
    answer('retry');
    pricesFresh = true;
    await pass(10_000);
    // (the exchange's balances as last read, in a point that isn't complete)
    expect(points()).toEqual(['2 true', '2 false']);
    answer(); // the exchange answers: the point of these minutes is taken again
    await pass(35_000);
    expect(points()).toEqual(['2 true', '2 false', '2 true']);
    expect(Math.floor((add.mock.calls[2][1] as HistoryPoint).at / POINT_EVERY)).toBe(Math.floor((add.mock.calls[1][1] as HistoryPoint).at / POINT_EVERY));
  });
});
