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
import useBalanceHistory, { WAIT_FOR_ALL } from './useBalanceHistory';

const START = Math.floor(Date.UTC(2026, 11, 3, 12) / POINT_EVERY) * POINT_EVERY;
const snapshot = (settled = true, sources = ['manual']): Snapshot => ({ point: { at: Date.now(), amounts: new Map(), prices: new Map(), sources, complete: settled }, balances: new Map(), settled });
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

let add: Mock<unknown[], Promise<void>>;
let take: Mock<[number, boolean], Snapshot | null>;
const hook = (more: Record<string, unknown> = {}) => {
  const props = { store: { add, read: vi.fn() } as unknown as HistoryStore | undefined, historyKey: 'k1' as string | null, open: true, since: 0 as unknown, manual: 'before', take, ...more };
  return { ...renderHook((p: typeof props) => useBalanceHistory(p), { initialProps: props }), props };
};
const savedFor = () => add.mock.calls.map(([key]) => key);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  add = vi.fn(async (): Promise<void> => undefined);
  take = vi.fn((_now: number, _waited: boolean): Snapshot | null => snapshot());
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('recording the history', () => {
  it('records once every 15 minutes', async () => {
    hook();
    await pass(POINT_EVERY - 1_000);
    expect(add).toHaveBeenCalledTimes(1);
    await pass(6_000);
    expect(add).toHaveBeenCalledTimes(2);
    expect(take).toHaveBeenCalledTimes(2); // nothing is worked out in between
  });

  it('not while locked, without a key, or without a store (the demo)', async () => {
    hook({ open: false });
    hook({ historyKey: null });
    hook({ store: undefined });
    await pass(2 * POINT_EVERY);
    expect(take).not.toHaveBeenCalled();
  });

  it('looks again until there is enough, and says when a minute has passed', async () => {
    take.mockImplementation((_now, waited) => waited ? snapshot(false) : null);
    hook();
    await pass(WAIT_FOR_ALL - 5_000);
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

  it('takes a point that has one more source, while another is still on its way', async () => {
    take.mockImplementation(() => snapshot(false));
    hook();
    await pass(60_000);
    expect(add).toHaveBeenCalledTimes(1);
    take.mockImplementation(() => snapshot(false, ['manual', 'okx']));
    await pass(3 * 60_000);
    expect(add).toHaveBeenCalledTimes(2);
  });

  it('waits again when a backup takes the place of the open wallet', async () => {
    const { rerender, props } = hook();
    await pass(2 * WAIT_FOR_ALL);
    take.mockClear();
    rerender({ ...props, since: 1, manual: 'restored' });
    await pass(10_000);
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
    take.mockImplementation((now, waited) => takeSnapshot({
      now, waited, assets, sources: historySources({ status, settings, metaMask: null, now }), fresh: ps, anyFresh: pricesFresh,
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
    expect(points()).toEqual(['2 true', '1 false']);
    answer(); // the exchange answers: the point of these minutes is taken again
    await pass(35_000);
    expect(points()).toEqual(['2 true', '1 false', '2 true']);
    expect(Math.floor((add.mock.calls[2][1] as HistoryPoint).at / POINT_EVERY)).toBe(Math.floor((add.mock.calls[1][1] as HistoryPoint).at / POINT_EVERY));
  });
});
