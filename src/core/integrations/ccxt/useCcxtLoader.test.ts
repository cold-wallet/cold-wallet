import { act, renderHook, waitFor } from '@testing-library/react';
import { stateOf } from '../../refresh/refreshState';
import useRefreshTracker from '../../refresh/useRefreshTracker';
import { balancesComing, headerView, sourceView } from '../../refresh/describe';
import { sourceState } from '../../history/snapshot';
import { onState } from '../connecting';
import useCcxtLoader, { accountRead, CcxtAccountsData, keepEnabledCcxt, mergeCcxtSync, notDue, OVERVIEW_AGAIN_MS, savedEnabledCcxtIntegrations } from './useCcxtLoader';
import type { RefreshStatus, ScopeState } from '../../refresh/refreshState';
import StorageFactory from '../../domain/StorageFactory';
import StorageRepositoryFactory from '../../../web/storage/StorageRepositoryFactory';
import InMemoryStorage from '../../../web/storage/InMemoryStorage';
import ApiResponse from '../../domain/ApiResponse';
import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import type { AccountRead } from './ccxtConnector';
import UserData, { IntegrationSettingsData } from '../../domain/UserData';
import { LateLoadError, OldVersionError } from '../../utils/latePart';
import { expectLogs } from '../../../testLogs';

expectLogs(/^refresh failed: /);

const { connector } = vi.hoisted(() => ({ connector: { loadUserData: vi.fn(), getRequiredCredentials: vi.fn() } }));
vi.mock('./ccxtConnector', () => ({ default: connector }));

/** the loader as ColdWallet runs it: with a refresh tracker of its own */
const useCcxt = (allowed: boolean, storage: StorageFactory, user: UserData) => useCcxtLoader(allowed, storage, user, useRefreshTracker());

const coin = (exchange: string, currency: string) =>
  new AssetDTO(`${exchange}_${currency} SPOT`, currency, '1', `${currency} SPOT`, 8, AssetType.crypto, false, false, false, true, exchange);
const integration = (enabled: boolean) => ({ enabled, apiKey: 'test-key', apiSecret: 'test-secret', password: null, additionalSetting: null } as IntegrationSettingsData);
const wallet = (id: string, integrations: Record<string, IntegrationSettingsData>) => {
  const u = new UserData(id);
  u.settings.integrations = integrations;
  return u;
};
/** a fresh device: storage that no other test has written to */
const device = (saved?: CcxtAccountsData): StorageFactory => {
  const storage = new InMemoryStorage();
  if (saved) storage.setItem('ccxtUserData', JSON.stringify(saved));
  const [repo, nullable] = StorageRepositoryFactory(storage);
  return { createStorage: repo, createStorageNullable: nullable };
};
const currencies = (d: CcxtAccountsData) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v.map((a) => a.currency)]));

beforeEach(() => {
  connector.loadUserData.mockReset();
  connector.getRequiredCredentials.mockReset().mockResolvedValue(['apiKey', 'secret']);
});

describe('mergeCcxtSync', () => {
  const saved = { kraken: [coin('kraken', 'BTC')], bybit: [coin('bybit', 'ETH')] };

  it('stores an empty answer: everything on that exchange was sold', () => {
    const next = mergeCcxtSync(saved, ['kraken', 'bybit'], [['kraken', ApiResponse.success(200, [])], ['bybit', ApiResponse.success(200, [coin('bybit', 'SOL')])]]);
    expect(currencies(next)).toEqual({ kraken: [], bybit: ['SOL'] });
  });

  it('keeps the last balances of an exchange whose request failed', () => {
    const next = mergeCcxtSync(saved, ['kraken', 'bybit'], [['kraken', ApiResponse.fail(0, 'timeout')], ['bybit', ApiResponse.success(200, [])]]);
    expect(currencies(next)).toEqual({ kraken: ['BTC'], bybit: [] });
  });

  it('ignores the answer of an exchange switched off meanwhile, and keeps the others as they are', () => {
    const next = mergeCcxtSync(saved, ['bybit'], [['kraken', ApiResponse.success(200, [coin('kraken', 'XRP')])], ['bybit', ApiResponse.success(200, [])]]);
    expect(currencies(next)).toEqual({ kraken: ['BTC'], bybit: [] });
  });
});

describe("an exchange's other account", () => {
  const main = (currency: string) => new AssetDTO(`whitebit_${currency} Main`, currency, '1', `${currency} Main`, 8, AssetType.crypto, false, false, false, true, 'whitebit');
  const answer = (other: AccountRead, ...assets: AssetDTO[]) => Object.assign(ApiResponse.success(200, assets), { accounts: { Main: other } });
  const names = (d: CcxtAccountsData) => d.whitebit.map((a) => a.name);

  it('keeps its last balances while it is not read, and is as it answers once it is', () => {
    const saved = { whitebit: [coin('whitebit', 'BTC'), main('ETH')] };
    const after = (other: 'ok' | 'refused' | 'no-answer' | 'failed', ...assets: AssetDTO[]) =>
      names(mergeCcxtSync(saved, ['whitebit'], [['whitebit', answer(other, ...assets)]]));
    expect(after('refused', coin('whitebit', 'SOL'))).toEqual(['SOL SPOT', 'ETH Main']);
    expect(after('no-answer')).toEqual(['ETH Main']);
    expect(after('failed')).toEqual(['ETH Main']);
    expect(after('ok', coin('whitebit', 'SOL'))).toEqual(['SOL SPOT']);
  });

  it('each keeps its own: one not read keeps its balances, one there is none of has none, one read is as it answers', () => {
    const held = (title: string, currency: string, amount = '1') => new AssetDTO(`whitebit_${currency} ${title}`, currency, amount, `${currency} ${title}`, 8, AssetType.crypto, false, false, false, true, 'whitebit');
    const saved = { whitebit: [coin('whitebit', 'BTC'), held('Main', 'ETH'), held('Collateral', 'USDT', '-20')] };
    const after = (accounts: Record<string, AccountRead>, ...assets: AssetDTO[]) =>
      names(mergeCcxtSync(saved, ['whitebit'], [['whitebit', Object.assign(ApiResponse.success(200, assets), { accounts })]]));
    expect(after({ Main: 'ok', Collateral: 'failed' }, coin('whitebit', 'SOL'), held('Main', 'DOT'))).toEqual(['SOL SPOT', 'DOT Main', 'USDT Collateral']);
    expect(after({ Main: 'kept', Collateral: 'none' }, coin('whitebit', 'SOL'))).toEqual(['SOL SPOT', 'ETH Main', 'USDT Collateral']);
    expect(names(mergeCcxtSync({ whitebit: [held('Main', 'ETH')] }, ['whitebit'],
      [['whitebit', Object.assign(ApiResponse.success(200, []), { accounts: { Main: 'ok', Collateral: 'none' } as Record<string, AccountRead> })]]))).toEqual([]);
    expect(after({ Main: 'refused', Collateral: 'ok' }, held('Collateral', 'BTC'))).toEqual(['BTC Collateral', 'ETH Main']);
  });

  it('one there is none of is so only while none of its balances are here (OKX says so of one it can\'t give in this mode)', () => {
    expect([accountRead('whitebit', 'none', 'Main', [coin('whitebit', 'BTC')]), accountRead('whitebit', 'none', 'Main', [main('ETH')]),
      accountRead('whitebit', 'refused', 'Main', [main('ETH')]), accountRead('whitebit', undefined, 'Main', [main('ETH')])])
      .toEqual(['none', 'failed', 'refused', undefined]);
  });

  it('one there is none of is judged on the balances there are when the answer lands, not when it was asked for', async () => {
    const dev = device();
    connector.loadUserData.mockResolvedValueOnce(answer('ok'));
    const { result } = renderHook(() => {
      const tracker = useRefreshTracker();
      return { tracker, ...useCcxtLoader(true, dev, wallet('w', { whitebit: integration(true) }), tracker) };
    });
    await waitFor(() => expect(stateOf(result.current.tracker.current(), 'ccxt:whitebit').lastSuccessAt).toBeGreaterThan(0));
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 120_000);
    let land: (a: unknown) => void = () => undefined;
    connector.loadUserData.mockImplementationOnce(() => new Promise((r) => { land = r; }));
    let asked: Promise<void> = Promise.resolve();
    act(() => { asked = result.current.refreshCcxt(); });
    await waitFor(() => expect(connector.loadUserData).toHaveBeenCalledTimes(2));
    // (its balances come meanwhile)
    act(() => result.current.setCcxtUserData({ whitebit: [main('ETH')] }));
    await act(async () => { land(answer('none')); await asked; });
    clock.mockRestore();
    expect([names(result.current.ccxtUserData), stateOf(result.current.tracker.current(), 'ccxt:whitebit/main').error?.why])
      .toEqual([['ETH Main'], 'account-failed']);
  });

  it('one read less often is not asked while it was read lately, unless asked for by hand or it failed since', () => {
    const accounts = [{ title: 'Main', ask: {} }, { title: 'Earn', ask: {}, every: 600_000 }];
    const read = (at: number, failed = false): RefreshStatus => ({
      'ccxt:whitebit/earn': { running: 0, loud: false, lastAttemptAt: at, lastAttemptManual: false, lastSuccessAt: at, failures: 0,
        error: failed ? { message: 'Not read', kind: 'unavailable' } : null } as unknown as ScopeState,
    });
    const NOW = 10_000_000;
    expect([notDue('whitebit', accounts, read(NOW - 599_000), NOW, false), notDue('whitebit', accounts, read(NOW - 600_000), NOW, false)])
      .toEqual([['Earn'], []]);
    expect([notDue('whitebit', accounts, read(NOW - 1_000), NOW, true), notDue('whitebit', accounts, read(NOW - 1_000, true), NOW, false),
      notDue('whitebit', accounts, {}, NOW, false)]).toEqual([[], [], []]);
  });

  it('not given, each is named as the exchange calls it, in one line', async () => {
    const dev = device();
    const { result } = renderHook(() => {
      const tracker = useRefreshTracker();
      return { tracker, ...useCcxtLoader(true, dev, wallet('w', { whitebit: integration(true) }), tracker) };
    });
    connector.loadUserData.mockResolvedValueOnce(Object.assign(ApiResponse.success(200, [coin('whitebit', 'BTC')]),
      { accounts: { Main: 'refused', Hold: 'ok', Collateral: 'refused' } }));
    await act(async () => result.current.refreshCcxt());
    expect(onState(result.current.tracker.current(), 'whitebit', 'WhiteBIT', 'keys').note)
      .toBe('WhiteBIT didn’t give the balances of its Main and Collateral accounts. Check the keys’ permissions.');
  });

  it('is said to be missing when switched on and later, asked again when it did not answer, and forgotten once off', async () => {
    const dev = device();
    const { result, rerender } = renderHook(({ on }) => {
      const tracker = useRefreshTracker();
      return { tracker, ...useCcxtLoader(true, dev, wallet('w', { whitebit: integration(on) }), tracker) };
    }, { initialProps: { on: false } });
    const state = () => stateOf(result.current.tracker.current(), 'ccxt:whitebit/main');
    connector.loadUserData.mockResolvedValueOnce(answer('refused', coin('whitebit', 'BTC')));
    await act(async () => { const a = await result.current.connectCcxt('whitebit', { key: 'test-key', secret: 'test-secret' }); if ('take' in a) a.take(); });
    rerender({ on: true });
    expect(names(result.current.ccxtUserData)).toEqual(['BTC SPOT']);
    expect(state()).toMatchObject({ running: 0, error: { kind: 'unavailable', why: 'no-account' } });
    const said = onState(result.current.tracker.current(), 'whitebit', 'WhiteBIT', 'keys');
    expect(said).toMatchObject({ state: 'On', failed: true, note: 'WhiteBIT didn’t give the balances of its Main account. Check the keys’ permissions.' });
    // (the list of integrations says nothing of one account: its form does)
    expect(onState(result.current.tracker.current(), 'whitebit', 'WhiteBIT', 'keys', false)).toMatchObject({ note: 'Balances update automatically' });
    expect(onState(result.current.tracker.current(), 'whitebit', 'WhiteBIT', 'keys', false).failed).toBeUndefined();

    const later = (ms: number) => vi.spyOn(Date, 'now').mockReturnValue(Date.now() + ms);
    const clock = later(120_000);
    connector.loadUserData.mockResolvedValueOnce(answer('no-answer', coin('whitebit', 'BTC')));
    await act(async () => result.current.refreshCcxt());
    expect(state()).toMatchObject({ running: 0, error: { kind: 'retry' } });
    expect(state().error?.why).toBeUndefined();
    expect(stateOf(result.current.tracker.current(), 'ccxt:whitebit').error).toBeNull();

    // (it failed at the exchange, with no balances of it here: none may be missing or out of date, most likely it
    // isn't opened. Said only where the exchange's own are looked at: not as a failure of the connection)
    clock.mockRestore();
    const failed = later(180_000);
    connector.loadUserData.mockResolvedValueOnce(answer('failed', coin('whitebit', 'BTC')));
    await act(async () => result.current.refreshCcxt());
    failed.mockRestore();
    expect(state()).toMatchObject({ running: 0, error: { kind: 'unavailable' } });
    expect(state().error?.why).toBeUndefined();
    expect(onState(result.current.tracker.current(), 'whitebit', 'WhiteBIT', 'keys')).toMatchObject({ note: 'Balances update automatically' });
    expect(onState(result.current.tracker.current(), 'whitebit', 'WhiteBIT', 'keys').failed).toBeUndefined();
    expect(headerView(result.current.tracker.current(), Date.now()).title).not.toMatch(/main/i);
    expect(sourceView(result.current.tracker.current(), 'ccxt:whitebit', Date.now()).title).toMatch(/Not available: /);

    const after = later(240_000);
    connector.loadUserData.mockResolvedValueOnce(answer('ok', main('ETH')));
    await act(async () => result.current.refreshCcxt());
    expect([names(result.current.ccxtUserData), state().error, state().running]).toEqual([['ETH Main'], null, 0]);

    // (it failed with balances of it here, kept: they may be out of date. The keys aren't blamed)
    const failedWith = later(270_000);
    connector.loadUserData.mockResolvedValueOnce(answer('failed'));
    await act(async () => result.current.refreshCcxt());
    failedWith.mockRestore();
    expect([names(result.current.ccxtUserData), state().error]).toEqual([['ETH Main'], expect.objectContaining({ kind: 'unavailable', why: 'account-failed' })]);
    expect(onState(result.current.tracker.current(), 'whitebit', 'WhiteBIT', 'keys').note)
      .toBe('Couldn’t read the Main account of WhiteBIT, so its balances may be missing or out of date.');

    // (said to be none while its balances are here: it wasn't read, and they are kept)
    const none = later(300_000);
    connector.loadUserData.mockResolvedValueOnce(answer('none'));
    await act(async () => result.current.refreshCcxt());
    none.mockRestore();
    expect([names(result.current.ccxtUserData), state().error?.why]).toEqual([['ETH Main'], 'account-failed']);

    // (the exchange itself fails: nothing is known of its account, and nothing is on its way)
    after.mockRestore();
    const last = later(360_000);
    connector.loadUserData.mockResolvedValueOnce(ApiResponse.fail(503, 'down'));
    await act(async () => result.current.refreshCcxt());
    last.mockRestore();
    expect([names(result.current.ccxtUserData), state().running]).toEqual([['ETH Main'], 0]);
    rerender({ on: false });
    await waitFor(() => expect(Object.keys(result.current.tracker.current())).toEqual([]));
  });

  describe('while the exchange itself fails', () => {
    const [WHOLE, OTHER] = ['ccxt:whitebit', 'ccxt:whitebit/main'];
    const down = ApiResponse.fail(503, 'down'), turnedDown = ApiResponse.fail(401, 'no');
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    /** WhiteBIT polled for `seconds`, a third of a second each time: `first` its first answers, `then` all later ones.
     *  What it looks like goes by `look`, twice a second. */
    const polled = async (seconds: number, first: unknown[], then: unknown, look: (seen: ReturnType<typeof view>) => void = () => undefined) => {
      const askedAt: number[] = [];
      const soon = (a: unknown) => () => { askedAt.push(Date.now()); return new Promise((r) => { setTimeout(() => r(a), 300); }); };
      connector.loadUserData.mockImplementation(soon(then));
      first.forEach((a) => connector.loadUserData.mockImplementationOnce(soon(a)));
      const dev = device();
      const { result, unmount } = renderHook(() => {
        const tracker = useRefreshTracker();
        return { tracker, ...useCcxtLoader(true, dev, wallet('w', { whitebit: integration(true) }), tracker) };
      });
      for (let i = 0; i < seconds * 2; i++) {
        await act(async () => { await vi.advanceTimersByTimeAsync(500); });
        look(view(result.current.tracker.current()));
      }
      const seen = view(result.current.tracker.current());
      unmount();
      return { ...seen, asked: connector.loadUserData.mock.calls.length, askedAt };
    };
    const view = (status: ReturnType<ReturnType<typeof useRefreshTracker>['current']>) => ({
      coming: balancesComing(status),
      other: stateOf(status, OTHER),
      history: sourceState(WHOLE, [WHOLE, OTHER], status, Date.now()),
    });

    // (how often, from its first failure on: an account that had not answered is asked again sooner, which only
    // moves that first failure earlier)
    const sinceFailing = (askedAt: number[]) => askedAt.filter((t) => t >= askedAt[1] && t < askedAt[1] + 240_000).length;
    it.each([
      ['turned down', turnedDown, 1],
      ['down', down, 6],
    ])('it is asked no more often for an account that had not answered: %s', async (_, fails, times) => {
      const { askedAt, other } = await polled(300, [answer('no-answer', coin('whitebit', 'BTC'))], fails);
      expect(sinceFailing(askedAt)).toBe(times);
      expect(other.error).toBeNull();
      // (as often as after one that had)
      connector.loadUserData.mockReset();
      expect(sinceFailing((await polled(300, [answer('ok', coin('whitebit', 'BTC'))], fails)).askedAt)).toBe(times);
    });

    it('its balances are on their way only the first time', async () => {
      connector.loadUserData.mockReset();
      const seen: boolean[] = [];
      const { asked } = await polled(120, [], down, ({ coming }) => seen.push(coming));
      expect(asked).toBeGreaterThan(2);
      expect(seen).not.toContain(true); // (the first try is over by the first look)
    });

    it.each(['ok', 'refused', 'failed'] as const)('what is known of the account stays through a failure that passes: %s', async (was) => {
      const unknown: number[] = [];
      let at = 0;
      const { other, asked } = await polled(130, [answer(was, coin('whitebit', 'BTC')), down], answer(was, coin('whitebit', 'BTC')),
        ({ history }) => { at++; if (!history.known) unknown.push(at); });
      expect(asked).toBe(3);
      expect(unknown).toEqual([]);
      // (one that failed with no balances of it here is said only where the exchange's own are looked at)
      expect(other.error?.why).toBe(was === 'refused' ? 'no-account' : undefined);
      expect(other.error?.kind).toBe(was === 'ok' ? undefined : 'unavailable');
    });

    it('history waits for neither once the keys are turned down, and for both while it gives no answer', async () => {
      expect((await polled(5, [], turnedDown)).history).toMatchObject({ known: false, settled: true });
      expect((await polled(5, [], down)).history).toMatchObject({ known: false, settled: false });
    });
  });
});

describe('keepEnabledCcxt', () => {
  const saved = { kraken: [coin('kraken', 'BTC')], bybit: [coin('bybit', 'ETH')] };

  it('drops exchanges that are not switched on', () => {
    expect(currencies(keepEnabledCcxt(saved, ['bybit']))).toEqual({ bybit: ['ETH'] });
  });

  it('returns the same object when nothing goes', () => {
    expect(keepEnabledCcxt(saved, ['bybit', 'kraken'])).toBe(saved);
  });
});

describe('savedEnabledCcxtIntegrations', () => {
  it('lists only exchanges switched on in the saved settings', () => {
    expect(savedEnabledCcxtIntegrations(wallet('w', { kraken: integration(true), bybit: integration(false) }))).toEqual(['kraken']);
    expect(savedEnabledCcxtIntegrations(new UserData('w'))).toEqual([]);
  });
});

describe('useCcxtLoader', () => {
  it('a locked wallet syncs nothing and keeps the saved balances', async () => {
    const saved = { kraken: [coin('kraken', 'BTC')] };
    const { result } = renderHook(() => useCcxt(false, device(saved), new UserData('unauthorized')));
    await act(async () => {});
    expect(connector.loadUserData).not.toHaveBeenCalled();
    expect(currencies(result.current.ccxtUserData)).toEqual({ kraken: ['BTC'] });
  });

  it('an overview these keys may not read is not asked for again for an hour: the accounts are read one by one', async () => {
    // (refused each time it is asked for)
    connector.loadUserData.mockImplementation(async (...asked: unknown[]) =>
      Object.assign(ApiResponse.success(200, [coin('bybit', 'BTC')]), asked[7] ? {} : { overview: 'refused' }));
    const { result } = renderHook(() => useCcxt(true, device(), wallet('w', { bybit: integration(true) })));
    await waitFor(() => expect(currencies(result.current.ccxtUserData)).toEqual({ bybit: ['BTC'] }));
    const start = Date.now();
    const askedAt = async (ms: number) => {
      const clock = vi.spyOn(Date, 'now').mockReturnValue(start + ms);
      await act(async () => { await result.current.refreshCcxt(); });
      clock.mockRestore();
      return connector.loadUserData.mock.calls[connector.loadUserData.mock.calls.length - 1][7];
    };
    expect(connector.loadUserData.mock.calls[0][7]).toBe(false);
    expect(await askedAt(120_000)).toBe(true);
    // (a minute at least between refreshes)
    expect(await askedAt(OVERVIEW_AGAIN_MS - 120_000)).toBe(true);
    // (refused again: an hour more)
    expect(await askedAt(OVERVIEW_AGAIN_MS + 120_000)).toBe(false);
    expect(await askedAt(OVERVIEW_AGAIN_MS + 240_000)).toBe(true);
    expect(connector.loadUserData).toHaveBeenCalledTimes(5);
  });

  describe('an overview refused is of the keys it was refused to', () => {
    const refusedWithout = () => connector.loadUserData.mockImplementation(async (...asked: unknown[]) =>
      Object.assign(ApiResponse.success(200, [coin('bybit', 'BTC')]), asked[7] ? {} : { overview: 'refused' }));
    const keyed = (apiKey: string) => wallet('w', { bybit: { ...integration(true), apiKey } });
    const lastAsked = () => connector.loadUserData.mock.calls[connector.loadUserData.mock.calls.length - 1];
    const later = async (refresh: () => Promise<void>, ms: number) => {
      const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + ms);
      await act(async () => { await refresh(); });
      clock.mockRestore();
    };

    it('other keys ask for it at once, and so do the same keys once the wallet was locked', async () => {
      refusedWithout();
      const { result, rerender } = renderHook(({ allowed, user }) => useCcxt(allowed, device(), user),
        { initialProps: { allowed: true, user: keyed('a') } });
      await waitFor(() => expect(currencies(result.current.ccxtUserData)).toEqual({ bybit: ['BTC'] }));
      // (other keys, as from another wallet or a backup)
      rerender({ allowed: true, user: keyed('b') });
      await later(() => result.current.refreshCcxt(), 120_000);
      expect([lastAsked()[1], lastAsked()[7]]).toEqual(['b', false]);
      await later(() => result.current.refreshCcxt(), 240_000);
      expect([lastAsked()[1], lastAsked()[7]]).toEqual(['b', true]);
      rerender({ allowed: false, user: keyed('b') });
      rerender({ allowed: true, user: keyed('b') });
      await later(() => result.current.refreshCcxt(), 360_000);
      expect([lastAsked()[1], lastAsked()[7]]).toEqual(['b', false]);
    });

    it('an answer that lands once the wallet was locked is dropped: its balances, and the keys it was refused to', async () => {
      // (the overview read, until the answer held back)
      connector.loadUserData.mockResolvedValue(ApiResponse.success(200, [coin('bybit', 'BTC')]));
      const { result } = renderHook(() => {
        const tracker = useRefreshTracker();
        return { tracker, ...useCcxtLoader(true, device(), keyed('a'), tracker) };
      });
      await waitFor(() => expect(currencies(result.current.ccxtUserData)).toEqual({ bybit: ['BTC'] }));
      let land: (a: unknown) => void = () => undefined;
      connector.loadUserData.mockImplementationOnce(() => new Promise((r) => { land = r; }));
      let asked: Promise<void> = Promise.resolve();
      const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 120_000);
      act(() => { asked = result.current.refreshCcxt(); });
      await waitFor(() => expect(connector.loadUserData).toHaveBeenCalledTimes(2));
      // (as on every lock: see useWalletOpenings)
      act(() => result.current.tracker.reset());
      await act(async () => { land(Object.assign(ApiResponse.success(200, [coin('bybit', 'ETH')]), { overview: 'refused' })); await asked; });
      clock.mockRestore();
      expect(currencies(result.current.ccxtUserData)).toEqual({ bybit: ['BTC'] });
      await later(() => result.current.refreshCcxt(), 240_000);
      expect(lastAsked()[7]).toBe(false);
    });

    it('keys being connected that it is refused to are not asked for it again', async () => {
      const { result } = renderHook(() => useCcxt(true, device(), keyed('test-key')));
      await waitFor(() => expect(connector.loadUserData).toHaveBeenCalledTimes(1));
      refusedWithout();
      await act(async () => { const a = await result.current.connectCcxt('bybit', { key: 'test-key', secret: 'test-secret' }); if ('take' in a) a.take(); });
      // (asked for while connecting)
      expect(lastAsked()[7]).toBeFalsy();
      await later(() => result.current.refreshCcxt(), 120_000);
      expect(lastAsked()[7]).toBe(true);
    });
  });

  it('after an unlock: a sync keeps an enabled exchange', async () => {
    connector.loadUserData.mockResolvedValue(ApiResponse.success(200, [coin('kraken', 'BTC'), coin('kraken', 'XRP')]));
    const saved = { kraken: [coin('kraken', 'BTC')] };
    const { result, rerender } = renderHook(({ allowed, user }) => useCcxt(allowed, device(saved), user),
      { initialProps: { allowed: false, user: new UserData('unauthorized') } });

    rerender({ allowed: true, user: wallet('w1', { kraken: integration(true) }) });
    await act(async () => result.current.loadCcxtUserData());
    expect(connector.loadUserData).toHaveBeenCalledWith('kraken', 'test-key', 'test-secret', null, null, false, [], false);
    expect(currencies(result.current.ccxtUserData)).toEqual({ kraken: ['BTC', 'XRP'] });
  });

  it('a sync in flight while an exchange is switched on keeps the balances it was switched on with', async () => {
    let answer: (r: unknown) => void = () => {};
    connector.loadUserData.mockReturnValue(new Promise((r) => { answer = r; }));
    const { result, rerender } = renderHook(({ user }) => useCcxt(true, device(), user),
      { initialProps: { user: wallet('w', { bybit: integration(true), kraken: integration(false) }) } });
    await waitFor(() => expect(connector.loadUserData).toHaveBeenCalledTimes(1)); // syncing [bybit]

    // switching Kraken on: its first balances are taken, then it is saved as on
    connector.loadUserData.mockResolvedValueOnce(ApiResponse.success(200, [coin('kraken', 'BTC')]));
    await act(async () => { const a = await result.current.connectCcxt('kraken', { key: 'k', secret: 's' }); if ('take' in a) a.take(); });
    rerender({ user: wallet('w', { bybit: integration(true), kraken: integration(true) }) });
    await act(async () => answer(ApiResponse.success(200, [coin('bybit', 'ETH')])));
    expect(currencies(result.current.ccxtUserData)).toEqual({ kraken: ['BTC'], bybit: ['ETH'] });
  });

  it('switching an exchange off drops its saved balances; a locked wallet drops nothing', async () => {
    const storage = device({ kraken: [coin('kraken', 'BTC')], bybit: [coin('bybit', 'ETH')] });
    const both = wallet('w', { kraken: integration(true), bybit: integration(true) });
    const { result, rerender } = renderHook(({ allowed, user }) => useCcxt(allowed, storage, user),
      { initialProps: { allowed: false, user: new UserData('unauthorized') } });
    await act(async () => {});
    expect(Object.keys(result.current.ccxtUserData).sort()).toEqual(['bybit', 'kraken']);

    rerender({ allowed: true, user: both });
    await act(async () => {});
    expect(Object.keys(result.current.ccxtUserData).sort()).toEqual(['bybit', 'kraken']);

    rerender({ allowed: true, user: wallet('w', { kraken: integration(false), bybit: integration(true) }) });
    await waitFor(() => expect(Object.keys(result.current.ccxtUserData)).toEqual(['bybit']));
  });

  it('a sync started for one wallet does not land in the wallet that replaced it', async () => {
    let answer: (r: unknown) => void = () => {};
    connector.loadUserData.mockReturnValue(new Promise((r) => { answer = r; }));
    const { result, rerender } = renderHook(({ user }) => useCcxt(true, device(), user),
      { initialProps: { user: wallet('old', { kraken: integration(true) }) } });
    await waitFor(() => expect(connector.loadUserData).toHaveBeenCalled());

    rerender({ user: wallet('new', {}) });
    await act(async () => answer(ApiResponse.success(200, [coin('kraken', 'BTC')])));
    expect(result.current.ccxtUserData).toEqual({});
  });

  it('an answer to the keys an exchange had before does not land on its new ones', async () => {
    let answer: (r: unknown) => void = () => {};
    connector.loadUserData.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    const { result, rerender } = renderHook(({ user }) => useCcxt(true, device(), user),
      { initialProps: { user: wallet('w', { kraken: integration(true) }) } });
    await waitFor(() => expect(connector.loadUserData).toHaveBeenCalledTimes(1));
    rerender({ user: wallet('w', { kraken: integration(false) }) });
    rerender({ user: wallet('w', { kraken: { ...integration(false), apiKey: 'new' } }) });
    connector.loadUserData.mockResolvedValueOnce(ApiResponse.success(200, [coin('kraken', 'NEW')]));
    await act(async () => { const a = await result.current.connectCcxt('kraken', { key: 'new', secret: 'test-secret' }); if ('take' in a) a.take(); });
    rerender({ user: wallet('w', { kraken: { ...integration(true), apiKey: 'new' } }) });
    await act(async () => answer(ApiResponse.success(200, [coin('kraken', 'OLD')])));
    expect(currencies(result.current.ccxtUserData)).toEqual({ kraken: ['NEW'] });
  });

  it('tells why an exchange did not go on', async () => {
    const { result } = renderHook(() => useCcxt(true, device(), wallet('w', {})));
    const why = async (code: number) => {
      connector.loadUserData.mockResolvedValueOnce(ApiResponse.fail(code, 'x'));
      return result.current.connectCcxt('kraken', { key: 'k', secret: 's', pass: 'p' });
    };
    expect(await why(401)).toEqual({ refused: 'rejected' });
    expect(await why(503)).toEqual({ refused: 'no-answer' });
    expect([await why(-7), await why(-8), await why(-9)]).toEqual([{ refused: 'proxy-failed' }, { refused: 'proxy-busy' }, { refused: 'proxy-stopped' }]);
    expect(await why(-1)).toEqual({ refused: 'closed' });
    // (one that answers a page only in the countries it serves: it doesn't serve this one)
    connector.loadUserData.mockResolvedValueOnce(ApiResponse.fail(-1, 'x'));
    expect(await result.current.connectCcxt('gemini', { key: 'k', secret: 's' })).toEqual({ refused: 'country' });
    expect(await why(-2)).toEqual({ refused: 'clock' });
    expect(await why(-12)).toEqual({ refused: 'account-key' });
    // (one signed with the user's own private key: that key is what can't be signed with)
    connector.loadUserData.mockResolvedValueOnce(ApiResponse.fail(-6, 'x'));
    expect(await result.current.connectCcxt('revolutx', { key: 'k', secret: 's' })).toEqual({ refused: 'not-a-key' });
    expect(await why(-6)).toEqual({ refused: 'unsigned' });
    expect(await why(-3)).toEqual({ refused: 'letters' });
    expect(await why(-4)).toEqual({ refused: 'missing' });
    expect(await why(404)).toEqual({ refused: 'gone' });
    expect(await why(undefined as unknown as number)).toEqual({ refused: 'failed' });
    expect(connector.loadUserData).toHaveBeenLastCalledWith('kraken', 'k', 's', 'p', null, true);
    expect(result.current.ccxtUserData).toEqual({});
  });

  it('is not asked with keys it can do nothing with, and says what is wrong', async () => {
    const { result } = renderHook(() => useCcxt(true, device(), wallet('w', {})));
    const why = (keys = {}) => result.current.connectCcxt('kucoin', { key: 'k', secret: 's', ...keys });
    const needs = connector.getRequiredCredentials;
    needs.mockResolvedValue(['apiKey', 'secret', 'login']);
    expect(await why()).toEqual({ refused: 'unsupported' });
    needs.mockResolvedValue(null);
    expect(await why()).toEqual({ refused: 'gone' });
    needs.mockRejectedValue(new TypeError('Failed to fetch dynamically imported module'));
    vi.spyOn(console, 'warn').mockImplementationOnce(() => undefined);
    expect(await why()).toEqual({ refused: 'not-loaded' });
    needs.mockRejectedValue(new OldVersionError());
    vi.spyOn(console, 'warn').mockImplementationOnce(() => undefined);
    expect(await why()).toEqual({ refused: 'old-version' });
    expect(connector.loadUserData).not.toHaveBeenCalled();
  });

  it('what reads it is gone from the site with a newer version: said so, in place of a retry that can\'t help', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const dev = device({ whitebit: [coin('whitebit', 'BTC')] });
    const open = () => renderHook(() => {
      const tracker = useRefreshTracker();
      return { tracker, ...useCcxtLoader(true, dev, wallet('w', { whitebit: integration(true) }), tracker) };
    });
    const now = Date.now();
    connector.loadUserData.mockRejectedValue(new OldVersionError());
    const { result } = open();
    await waitFor(() => expect(stateOf(result.current.tracker.current(), 'ccxt:whitebit').error).toMatchObject({ kind: 'fatal', quiet: true, why: 'old-version' }));
    const lines = headerView(result.current.tracker.current(), now).title;
    expect(lines).toContain('WhiteBIT needs the app’s new version.');
    expect(lines).not.toMatch(/retrying|TypeError|https?:|Settings/);
    // (its last balances stay)
    expect(currencies(result.current.ccxtUserData)).toEqual({ whitebit: ['BTC'] });

    // the same version is there: a connection that broke off, tried again, in words of ours
    connector.loadUserData.mockRejectedValue(new LateLoadError());
    const other = open().result;
    await waitFor(() => expect(stateOf(other.current.tracker.current(), 'ccxt:whitebit').error).toMatchObject({ kind: 'retry', why: 'not-loaded' }));
    expect(headerView(other.current.tracker.current(), now).title).toMatch(/Couldn’t load what reads WhiteBIT\. Check your connection\. · retrying in \d+ s/);
  });

  it('what reads it wasn\'t there: tried again at the next poll, also where the proxy asks (nothing turned the keys down)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    connector.loadUserData.mockRejectedValueOnce(new OldVersionError());
    const dev = device();
    const { result } = renderHook(() => {
      const tracker = useRefreshTracker();
      return { tracker, ...useCcxtLoader(true, dev, wallet('w', { kraken: integration(true) }), tracker) };
    });
    const error = () => stateOf(result.current.tracker.current(), 'ccxt:kraken').error;
    await waitFor(() => expect(error()).toMatchObject({ kind: 'fatal', why: 'old-version' }));
    connector.loadUserData.mockResolvedValue(ApiResponse.success(200, [coin('kraken', 'BTC')]));
    const minute = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61_000);
    await act(async () => result.current.loadCcxtUserData());
    minute.mockRestore();
    expect([error(), currencies(result.current.ccxtUserData)]).toEqual([null, { kraken: ['BTC'] }]);
  });

  it('a failure that comes once it is off is not said of it', async () => {
    let answer: (r: unknown) => void = () => undefined;
    connector.loadUserData.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    const dev = device();
    const { result, rerender } = renderHook(({ on }) => {
      const tracker = useRefreshTracker();
      return { tracker, ...useCcxtLoader(true, dev, wallet('w', { kraken: integration(on) }), tracker) };
    }, { initialProps: { on: true } });
    await waitFor(() => expect(connector.loadUserData).toHaveBeenCalledTimes(1));
    rerender({ on: false });
    await act(async () => answer(ApiResponse.fail(503, 'down')));
    const { error, running } = stateOf(result.current.tracker.current(), 'ccxt:kraken');
    expect([error, running]).toEqual([null, 0]);
  });

  it('one that answers only in the countries it serves, found closed here, is said not to answer in this country', async () => {
    connector.loadUserData.mockResolvedValueOnce(ApiResponse.fail(-1, 'x'));
    const dev = device();
    const { result } = renderHook(() => {
      const tracker = useRefreshTracker();
      return { tracker, ...useCcxtLoader(true, dev, wallet('w', { gemini: integration(true) }), tracker) };
    });
    await waitFor(() => expect(stateOf(result.current.tracker.current(), 'ccxt:gemini').error)
      .toMatchObject({ kind: 'fatal', quiet: true, why: 'country' }));
  });

  it('one that is on and never answered is found closed to browsers: looked into once, said, not raised as an error', async () => {
    const start = (saved?: CcxtAccountsData) => {
      const dev = device(saved);
      return renderHook(() => {
        const tracker = useRefreshTracker();
        return { tracker, ...useCcxtLoader(true, dev, wallet('w', { latoken: integration(true) }), tracker) };
      });
    };
    const error = (r: ReturnType<typeof start>) => stateOf(r.result.current.tracker.current(), 'ccxt:latoken').error;
    const lookedInto = () => connector.loadUserData.mock.calls.map((c) => c[5]);
    connector.loadUserData.mockResolvedValueOnce(ApiResponse.fail(-1, 'x'));
    const t = start();
    await waitFor(() => expect(error(t)).toMatchObject({ kind: 'fatal', quiet: true, why: 'closed' }));
    // (polls a minute apart: one turned down for good is asked as often as one that loaded)
    const base = Date.now();
    const pollAt = async (ms: number) => {
      const clock = vi.spyOn(Date, 'now').mockReturnValue(base + ms);
      await act(async () => t.result.current.loadCcxtUserData());
      clock.mockRestore();
    };
    connector.loadUserData.mockResolvedValueOnce(ApiResponse.fail(503, 'x'));
    await pollAt(61_000);
    expect(lookedInto()).toEqual([true, false]);
    expect(error(t)).toMatchObject({ kind: 'fatal', quiet: true, why: 'closed' });
    // (it is asked on, so one that opens is there by itself)
    connector.loadUserData.mockResolvedValueOnce(ApiResponse.success(200, [coin('latoken', 'BTC')]));
    await pollAt(122_000);
    expect([error(t), currencies(t.result.current.ccxtUserData)]).toEqual([null, { latoken: ['BTC'] }]);
    // (it isn't closed, then: no answer is only that)
    connector.loadUserData.mockResolvedValueOnce(ApiResponse.fail(503, 'x'));
    await pollAt(300_000);
    expect(error(t)).toMatchObject({ kind: 'retry' });
    expect(error(t)?.why).toBeUndefined();
    t.unmount();

    // one whose balances were here before isn't closed: it just doesn't answer now
    connector.loadUserData.mockReset().mockResolvedValue(ApiResponse.fail(503, 'x'));
    const before = start({ latoken: [coin('latoken', 'BTC')] });
    await waitFor(() => expect(error(before)?.kind).toBe('retry'));
    expect(lookedInto()).toEqual([false]);
  });

  it('keys turned down are asked with again after half an hour where the proxy asks for everyone, or by hand', async () => {
    connector.loadUserData.mockResolvedValue(ApiResponse.fail(401, 'x'));
    const dev = device();
    // kraken is asked through the proxy, bybit directly
    const { result, unmount } = renderHook(() => {
      const tracker = useRefreshTracker();
      return { tracker, ...useCcxtLoader(true, dev, wallet('w', { kraken: integration(true), bybit: integration(true) }), tracker) };
    });
    const asked = () => connector.loadUserData.mock.calls.splice(0).map((c) => c[0]).sort();
    await waitFor(() => expect(stateOf(result.current.tracker.current(), 'ccxt:kraken').error).toBeTruthy());
    expect(asked()).toEqual(['bybit', 'kraken']);
    // (a minute on: the poll)
    const minute = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61_000);
    await act(async () => result.current.loadCcxtUserData());
    minute.mockRestore();
    expect(asked()).toEqual(['bybit']);
    await act(async () => result.current.refreshCcxt(['kraken']));
    expect(asked()).toEqual(['kraken']);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 31 * 60_000);
    await act(async () => result.current.loadCcxtUserData());
    clock.mockRestore();
    expect(asked()).toEqual(['bybit', 'kraken']);
    unmount();
  });

  it('one that is on says what it lacks; where the user can do nothing about it, it is not raised as an error', async () => {
    const said = async (code: number) => {
      connector.loadUserData.mockReset().mockResolvedValue(ApiResponse.fail(code, 'x'));
      const dev = device();
      const { result, unmount } = renderHook(() => {
        const tracker = useRefreshTracker();
        return { tracker, ...useCcxtLoader(true, dev, wallet('w', { kraken: integration(true) }), tracker) };
      });
      const error = () => stateOf(result.current.tracker.current(), 'ccxt:kraken').error;
      await waitFor(() => expect(error()).toBeTruthy());
      const e = error();
      unmount();
      return [e?.kind, !!e?.quiet, e?.why];
    };
    expect(await said(-4)).toEqual(['fatal', false, 'missing']);
    expect(await said(-5)).toEqual(['fatal', true, 'unsupported']);
    expect(await said(-6)).toEqual(['fatal', false, 'unsigned']);
    expect(await said(-10)).toEqual(['fatal', false, 'our-address']);
    expect(await said(404)).toEqual(['fatal', true, 'gone']);
    expect(await said(401)).toEqual(['fatal', false, undefined]);
  });
});
