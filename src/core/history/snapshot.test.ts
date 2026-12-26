import AssetDTO, { AssetType } from '../domain/AssetDTO';
import { UserSettings } from '../domain/UserData';
import MonobankCurrencyResponse from '../integrations/monobank/MonobankCurrencyResponse';
import { CORE_SECTIONS, HEAVY_SECTIONS } from '../integrations/binance/binanceApiClient';
import { begin, fail, FailKind, RefreshStatus, succeed } from '../refresh/refreshState';
import PriceService from '../services/PriceService';
import { historySources, scopeHolds } from './historySources';
import { AccountInfo } from '../integrations/binance/binanceApiClient';
import { OkxAccount } from '../integrations/okx/okxApiClient';
import { type HistoryPoint, priceKey } from './balanceHistory';
import { justLanded, lastKnownPrices, LAST_KNOWN_MS, loadedLately, metaMaskState, MetaMaskState, rateCurrencies, type Snapshot, SnapshotInput, sourceState, takeSnapshot } from './snapshot';

const NOW = Date.UTC(2026, 11, 3, 12);
const coin = (id: string, currency: string, amount: string, source: 'manual' | 'binance' | 'metamask' = 'manual') =>
  new AssetDTO(id, currency, amount, `${currency} ${id}`, 8, AssetType.crypto, source === 'binance', false, false, false, null, source === 'metamask');
const rates = [
  { currencyCodeA: 840, currencyCodeB: 980, rateBuy: 45, rateSell: 45 },
  { currencyCodeA: 978, currencyCodeB: 980, rateBuy: 50, rateSell: 50 },
] as MonobankCurrencyResponse[];
const prices = { BTCUSDT: '60000', ETHUSDT: '3000', BTCEUR: '54000', BTCETH: '20' };
const all = new PriceService(prices, rates, {}, {});
const input = (more: Partial<SnapshotInput> = {}): SnapshotInput => ({
  at: NOW, assets: [coin('a', 'BTC', '0.5')], sources: [], fresh: all, anyFresh: true, shown: all,
  pricePending: () => false, mayHavePrice: () => false, rates: { USD: 1, UAH: 1, EUR: 1 }, waited: false, ...more,
});
const binance = (known: boolean, settled: boolean) => ({ key: 'binance', known, settled });

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => undefined); });
afterEach(() => { vi.restoreAllMocks(); });

describe('a point of the history', () => {
  it('holds every balance, its price, and the rates a total can be shown in', () => {
    const card = new AssetDTO('mono', 'UAH', '-900', 'black', 2, AssetType.fiat, false, true);
    const s = takeSnapshot(input({ assets: [coin('a', 'BTC', '0.5'), card], sources: [{ key: 'monobank', known: true, settled: true }] }))!;
    expect(s.point.complete).toBe(true);
    expect(s.point.at).toBe(NOW);
    expect([...s.point.amounts]).toEqual([['a', 0.5], ['mono', -900]]);
    expect(s.point.sources).toEqual(['manual', 'monobank']);
    expect([...s.point.prices.keys()].sort()).toEqual(['crypto:BTC', 'crypto:ETH', 'fiat:EUR', 'fiat:UAH']);
    expect(s.point.prices.get('crypto:BTC')).toBe(60_000);
    expect(s.point.prices.get('fiat:UAH')).toBeCloseTo(1 / 45, 6);
    expect(s.balances.get('mono')).toEqual({ currency: 'UAH', name: 'black', kind: 'fiat', source: 'monobank' });
  });

  describe('of a stock', () => {
    const apple = new AssetDTO('s', 'AAPL', '10', 'Apple', 8, AssetType.stock);
    const priced = (usd: number) => PriceService.of({ binance: prices, monobank: rates, okx: {}, coinGecko: {}, fiatRates: {}, stocks: { AAPL: { usd, busy: true, at: NOW } } });

    it('has its price as a stock', () => {
      const s = takeSnapshot(input({ assets: [apple], fresh: priced(200), shown: priced(200) }));
      expect(s?.point.prices.get('stock:AAPL')).toBe(200);
      expect(s?.balances.get('s')?.kind).toBe('stock');
      expect(s?.point.complete).toBe(true);
    });

    it('asks as of a stock whether its price is on its way, and waits for it', () => {
      const asked: string[] = [];
      const waiting = input({ assets: [apple], pricePending: (c, kind) => { asked.push(kind + ':' + c); return kind === 'stock'; } });
      expect(takeSnapshot(waiting)).toBeNull();
      expect(asked).toContain('stock:AAPL');
      // (no longer waited for: a point that isn't complete)
      expect(takeSnapshot({ ...waiting, waited: true })?.point.complete).toBe(false);
    });

    it('nobody prices is recorded without one, and the point is complete', () => {
      const s = takeSnapshot(input({ assets: [apple] }));
      expect([s?.point.amounts.get('s'), s?.point.prices.has('stock:AAPL'), s?.point.complete]).toEqual([10, false, true]);
    });
  });

  it('is worth what the dashboard shows', () => {
    const assets = [coin('a', 'BTC', '0.5'), coin('b', 'ETH', '2')];
    const { point, balances } = takeSnapshot(input({ assets }))!;
    const total = [...point.amounts].reduce((sum, [id, n]) => sum + n * point.prices.get(priceKey(balances.get(id)!.currency, balances.get(id)!.kind))!, 0);
    expect(total).toBeCloseTo(assets.reduce((sum, a) => sum + all.usdOf(a.currency, 'crypto', +a.amount), 0), 6);
  });

  it('leaves out MetaMask dust and tokens without a price, and adds up balances with one id', () => {
    const s = takeSnapshot(input({
      assets: [coin('spam', 'FREE', '1000000', 'metamask'), coin('dust', 'BTC', '0.00000001', 'metamask'),
        coin('x', 'ETH', '1', 'binance'), coin('x', 'ETH', '2', 'binance')],
      sources: [{ key: 'metamask', known: true, settled: true }, binance(true, true)],
    }))!;
    expect([...s.point.amounts]).toEqual([['x', 3]]);
    expect(s.point.prices.has('crypto:FREE')).toBe(false);
  });

  it('keeps a manual coin nobody prices, without a price', () => {
    const s = takeSnapshot(input({ assets: [coin('a', 'NOPRICE', '5')] }))!;
    expect(s.point.complete).toBe(true);
    expect(s.point.amounts.get('a')).toBe(5);
    expect(s.point.prices.has('crypto:NOPRICE')).toBe(false);
  });
});

describe('when there is enough to record', () => {
  it('not without any prices of today, however long the wallet is open', () => {
    expect(takeSnapshot(input({ anyFresh: false, waited: true }))).toBeNull();
  });

  it('waits for a source that is loading, then records what is known of it', () => {
    const assets = [coin('a', 'BTC', '1'), coin('x', 'ETH', '2', 'binance')];
    expect(takeSnapshot(input({ assets, sources: [binance(true, false)] }))).toBeNull();
    const late = takeSnapshot(input({ assets, sources: [binance(true, false)], waited: true }))!;
    expect(late.settled).toBe(false);
    expect(late.point.complete).toBe(false);
    expect([...late.point.amounts.keys()]).toEqual(['a', 'x']);
  });

  it('keeps a source only part of which is known as it was last read (as the dashboard shows it), and says so', () => {
    const late = takeSnapshot(input({ assets: [coin('a', 'BTC', '1'), coin('x', 'ETH', '2', 'binance')], sources: [binance(false, false)], waited: true }))!;
    expect([...late.point.amounts.keys()]).toEqual(['a', 'x']);
    expect([late.point.sources, late.point.kept, late.point.unloaded, late.point.complete]).toEqual([['manual', 'binance'], ['binance'], [], false]);
    // one that never loaded has nothing on the dashboard: it isn't in the point, which says it was switched on
    const never = takeSnapshot(input({ assets: [coin('a', 'BTC', '1')], sources: [binance(false, false)], waited: true })) as Snapshot;
    expect([never.point.sources, never.point.kept, never.point.unloaded]).toEqual([['manual'], undefined, ['binance']]);
    // read again: nothing kept, nothing unloaded
    const now = takeSnapshot(input({ assets: [coin('a', 'BTC', '1'), coin('x', 'ETH', '2', 'binance')], sources: [binance(true, true)] })) as Snapshot;
    expect([now.point.sources, now.point.kept, now.point.unloaded]).toEqual([['manual', 'binance'], undefined, []]);
    // (none switched on but what is by hand: nothing unloaded either)
    expect(takeSnapshot(input({ assets: [coin('a', 'BTC', '1')], sources: [] }))?.point.unloaded).toEqual([]);
  });

  it('does not wait for a source that failed for good, but has something missing without it', () => {
    const s = takeSnapshot(input({ sources: [binance(false, true)] }))!;
    expect(s.settled).toBe(true);
    expect(s.point.complete).toBe(false);
  });

  it('waits for a price of today instead of a saved one, and for one on its way', () => {
    const none = new PriceService({}, rates, {}, {});
    expect(takeSnapshot(input({ fresh: none }))).toBeNull();
    const late = takeSnapshot(input({ fresh: none, waited: true }))!;
    expect(late.settled).toBe(false);
    expect(late.point.complete).toBe(false);
    // the amount is known, what it was worth then isn't: never a price of another day
    expect(late.point.amounts.get('a')).toBe(0.5);
    expect([...late.point.prices.keys()]).not.toContain('crypto:BTC');
    expect(takeSnapshot(input({ assets: [coin('a', 'NEW', '1')], pricePending: (c) => c === 'NEW' }))).toBeNull();
  });

  it('takes a price that hasn\'t come yet as a point of the last few hours had it, in a point that is not complete', () => {
    const none = new PriceService({}, rates, {}, {});
    const late = takeSnapshot(input({ fresh: none, waited: true, lastKnown: new Map([['crypto:BTC', 59_000]]) }))!;
    expect(late.point.prices.get('crypto:BTC')).toBe(59_000);
    expect(late.point.borrowed).toEqual(['crypto:BTC']);
    expect(late.point.complete).toBe(false);
    expect(late.settled).toBe(false);
    // one that has come is as it is now, and nothing is taken
    const now = takeSnapshot(input({ lastKnown: new Map([['crypto:BTC', 59_000]]) }))!;
    expect(now.point.prices.get('crypto:BTC')).toBe(60_000);
    expect(now.point.borrowed).toBeUndefined();
    expect(now.point.complete).toBe(true);
  });

  it('keeps a MetaMask token whose price has not come: left out, it would look sold', () => {
    const tokens = { assets: [coin('t', 'TKN', '5000', 'metamask')], sources: [{ key: 'metamask', known: true, settled: true }] };
    expect(takeSnapshot(input({ ...tokens, pricePending: () => true, mayHavePrice: () => true }))).toBeNull();
    // CoinGecko stopped answering: there is nothing to wait for, and nothing is known of its price
    const s = takeSnapshot(input({ ...tokens, mayHavePrice: () => true }))!;
    expect([...s.point.amounts]).toEqual([['t', 5000]]);
    expect(s.point.complete).toBe(false);
    // it answered, without a price
    expect([...takeSnapshot(input(tokens))!.point.amounts]).toEqual([]);
  });

  it('tells MetaMask dust by a saved price too', () => {
    const s = takeSnapshot(input({
      assets: [coin('t', 'BTC', '0.00000001', 'metamask')], sources: [{ key: 'metamask', known: true, settled: true }],
      fresh: new PriceService({ ETHUSDT: '3000' }, rates, {}, {}), waited: true, mayHavePrice: () => true,
    }))!;
    expect([...s.point.amounts]).toEqual([]);
  });

  it('keeps a MetaMask token that can not be read again as it was, in a point that is not complete', () => {
    // MATIC found under an older coin list (no contract saved, none in today's list): never read again
    const assets = [coin('eth', 'ETH', '1', 'metamask'), coin('matic', 'BTC', '1', 'metamask'), coin('spam', 'BTC', '0.00000001', 'metamask')];
    const point = (unchecked: string[]) => takeSnapshot(input({
      assets, sources: [metaMaskState('metamask', { ready: true, searched: true, tokens: ['metamask/eth'], unchecked },
        loaded({}, 'metamask/eth'), NOW)!],
    }))!.point;
    expect(point([]).complete).toBe(true);
    expect([point(['matic']).complete, point(['matic']).amounts.get('matic')]).toEqual([false, 1]);
    // (dust isn't recorded, so it doesn't matter)
    expect(point(['spam']).complete).toBe(true);
  });

  it('does not wait for a rate that only a total could use', () => {
    const s = takeSnapshot(input({ rates: { UAH: 1, GEL: 1 }, pricePending: () => true }))!;
    expect(s.point.complete).toBe(true);
    expect(s.point.prices.has('fiat:GEL')).toBe(false);
  });

  describe('with CoinGecko\'s rates', () => {
    // RUB: a rate only CoinGecko has; EUR: Monobank has one too
    const coinGecko = { USD: 1, EUR: 1.1, UAH: 0.025, RUB: 0.011 };
    const monobankCurrencies = { USD: {}, EUR: {}, UAH: {} };
    const shown = new PriceService(prices, rates, {}, {}, coinGecko);
    const snap = (more: Partial<SnapshotInput>) => {
      const s = takeSnapshot(input(more));
      if (!s) throw new Error('no point yet');
      return s;
    };

    it('of a currency only it has, doesn\'t wait for it while they are only the saved ones', () => {
      const s = snap({ fresh: all, shown, rates: rateCurrencies(monobankCurrencies, coinGecko, false) });
      expect(s.point.complete).toBe(true);
      expect(s.point.prices.has('fiat:RUB')).toBe(false);
      expect(s.point.prices.has('fiat:EUR')).toBe(true);
    });

    it('records it once they came lately', () => {
      const fresh = new PriceService(prices, rates, {}, {}, coinGecko);
      const s = snap({ fresh, shown, rates: rateCurrencies(monobankCurrencies, coinGecko, true) });
      expect(s.point.complete).toBe(true);
      expect(s.point.prices.get('fiat:RUB')).toBeCloseTo(0.011, 6);
      expect(s.point.prices.get('fiat:EUR')).toBeCloseTo(1.1, 6);
    });

    it('still waits for one Monobank lists while no fresh rate of it came', () => {
      const none = new PriceService(prices, [], {}, {}, {});
      expect(takeSnapshot(input({ fresh: none, shown, rates: rateCurrencies(monobankCurrencies, coinGecko, false) }))).toBeNull();
    });
  });
});

const failed = (status: RefreshStatus, scope: string, kind: FailKind) => fail(begin(status, [scope], NOW, false), scope, NOW, 'x', kind);
const loaded = (status: RefreshStatus, scope: string) => succeed(begin(status, [scope], NOW, false), scope, NOW);

describe('the prices known lately', () => {
  const at = (ago: number, prices: [string, number][], borrowed?: string[]): HistoryPoint =>
    ({ at: NOW - ago, amounts: new Map(), prices: new Map(prices), sources: ['manual'], complete: false, borrowed });

  it('are each as the newest point of the last few hours had it of its own', () => {
    const history = { balances: new Map(), points: [
      at(LAST_KNOWN_MS + 1000, [['crypto:XAUT', 2_000]]),
      at(3 * 3_600_000, [['crypto:BTC', 58_000], ['crypto:ETH', 2_900]]),
      at(3_600_000, [['crypto:BTC', 59_000], ['crypto:ETH', 1]], ['crypto:ETH']),
      at(-60_000, [['crypto:BTC', 1]]),
    ] };
    // not one too old, nor one taken from an earlier point (it would never grow old), nor one "in the future"
    expect([...lastKnownPrices(history, NOW)].sort()).toEqual([['crypto:BTC', 59_000], ['crypto:ETH', 2_900]]);
    expect(lastKnownPrices(null, NOW).size).toBe(0);
  });
});

describe('what is known of a source', () => {
  const MIN = 60_000;
  it.each<[string, RefreshStatus, number, boolean, boolean]>([
    ['nothing asked yet (whatever was saved earlier)', {}, 0, false, false],
    ['on its way', begin({}, ['okx/spot'], NOW, false), 0, false, false],
    ['loaded', loaded({}, 'okx/spot'), 0, true, true],
    ['loaded, then failed', failed(loaded({}, 'okx/spot'), 'okx/spot', 'retry'), MIN, true, true],
    // (the connection came back: its answer is waited for again)
    ['loaded, then failing for a quarter of an hour', failed(loaded({}, 'okx/spot'), 'okx/spot', 'retry'), 16 * MIN, false, false],
    ['failed, tried again', failed({}, 'okx/spot', 'retry'), 0, false, false],
    ['rejected keys', failed({}, 'okx/spot', 'fatal'), 0, false, true],
    ['not offered for this account', failed({}, 'okx/spot', 'unavailable'), 0, true, true],
  ])('%s', (_, status, later, known, settled) => {
    expect(sourceState('okx', ['okx/spot'], status, NOW + later)).toEqual({ key: 'okx', known, settled, partial: false });
  });

  it('keeps what a part the keys lost access to held, but not as complete', () => {
    const status = failed(loaded({}, 'binance/spot'), 'binance/futuresUsdM', 'unavailable');
    const scopes = ['binance/spot', 'binance/futuresUsdM'];
    expect(sourceState('binance', scopes, status, NOW)).toEqual({ key: 'binance', known: true, settled: true, partial: false });
    const held = sourceState('binance', scopes, status, NOW, (scope) => scope === 'binance/futuresUsdM');
    expect(held).toEqual({ key: 'binance', known: true, settled: true, partial: true });
    const futures = new AssetDTO('fut', 'BTC', '2', 'BTC futures', 8, AssetType.crypto, true);
    const s = takeSnapshot(input({ assets: [coin('a', 'BTC', '1'), futures], sources: [held] }))!;
    expect([...s.point.amounts]).toEqual([['a', 1], ['fut', 2]]);
    expect(s.settled).toBe(true);
    expect(s.point.complete).toBe(false);
  });

  it('waits for a Monobank account that could not be read', () => {
    const status = failed(loaded({}, 'monobank'), 'monobank/jar', 'retry');
    expect(sourceState('monobank', ['monobank'], status, NOW)).toMatchObject({ key: 'monobank', known: true, settled: false });
  });

  it('knows when something loaded this very moment', () => {
    const status = loaded({}, 'okx/spot');
    expect(justLanded({}, NOW)).toBe(false);
    expect(justLanded(status, NOW + 10)).toBe(true);
    expect(justLanded(status, NOW + 2_000)).toBe(false);
  });

  it('takes what loaded for as of now for 15 minutes', () => {
    const status = loaded({}, 'prices/binance');
    expect(loadedLately(status, 'prices/binance', NOW + 14 * MIN)).toBe(true);
    expect(loadedLately(status, 'prices/binance', NOW + 16 * MIN)).toBe(false);
    expect(loadedLately(status, 'prices/okx', NOW)).toBe(false);
  });

  it("doesn't take what loaded \"in the future\": the device's clock was put back since, nobody knows how long ago it was", () => {
    const status = loaded({}, 'prices/binance');
    expect(loadedLately(status, 'prices/binance', NOW - 60 * MIN)).toBe(false);
  });
});

describe('the sources of a wallet', () => {
  const settings = (more: Partial<UserSettings>) => Object.assign(new UserSettings(), more);
  const sources = (more: Partial<Parameters<typeof historySources>[0]>) =>
    historySources({ status: {}, settings: settings({}), now: NOW, ...more });
  const on = { binanceIntegrationEnabled: true, okxIntegrationEnabled: true, monobankIntegrationEnabled: true };
  const keys = {
    binanceIntegrationApiKey: 'k', binanceIntegrationApiSecret: 's', monobankIntegrationToken: 't',
    okxIntegrationApiKey: 'k', okxIntegrationApiSecret: 's', okxIntegrationPassPhrase: 'p',
  };
  const metaMask = (more: Partial<MetaMaskState> = {}): MetaMaskState => ({ ready: true, searched: true, tokens: ['metamask/eth', 'metamask/pol'], ...more });
  const mm = (more: Partial<MetaMaskState> = {}) => [{ key: 'metamask', state: metaMask(more) }];

  it('are those switched on that have their keys', () => {
    expect(sources({})).toEqual([]);
    expect(sources({ settings: settings(on) })).toEqual([]); // they never load: nothing to wait for
    const all = settings({
      ...on, ...keys, integrations: { kraken: { enabled: true }, bybit: { enabled: false } } as unknown as UserSettings['integrations'],
    });
    expect(sources({ settings: all, addresses: mm() }).map((s) => s.key)).toEqual(['binance', 'okx', 'monobank', 'ccxt:kraken', 'metamask']);
    expect(sources({ settings: settings({ ...on, ...keys }) }).map((s) => s.settled)).toEqual([false, false, false]);
  });

  it('know Binance only with every section', () => {
    const binanceOn = settings({ binanceIntegrationEnabled: true, binanceIntegrationApiKey: 'k', binanceIntegrationApiSecret: 's' });
    const sections = [...CORE_SECTIONS, ...HEAVY_SECTIONS];
    const status = (of: typeof sections) => of.reduce((st, s) => loaded(st, `binance/${s}`), {} as RefreshStatus);
    expect(sources({ settings: binanceOn, status: status(sections.slice(1)) })[0]).toMatchObject({ known: false, settled: false });
    expect(sources({ settings: binanceOn, status: status(sections) })[0]).toMatchObject({ known: true, settled: true });
  });

  it('know which parts hold balances on the dashboard', () => {
    const fut = coin('f', 'BTC', '2', 'binance');
    const binanceData = Object.assign(new AccountInfo(), { futuresUsdM: [fut], marginCross: [] });
    const okxData = new OkxAccount([], [fut]);
    expect(['binance/futuresUsdM', 'binance/marginCross', 'binance/spot', 'okx/spot', 'okx/sub', 'monobank']
      .map((k) => scopeHolds(k, binanceData, okxData))).toEqual([true, false, false, false, true, false]);
    expect(scopeHolds('binance/spot', Object.assign(new AccountInfo(), { account: { balances: [fut] } }), null)).toBe(true);
    expect(scopeHolds('binance/futuresUsdM', null, null)).toBe(false);
    const whitebit = (name: string) => scopeHolds('ccxt:whitebit/main', null, null, { whitebit: [Object.assign(coin('w', 'BTC', '1', 'manual'), { name })] });
    expect([whitebit('BTC Main'), whitebit('BTC SPOT'), whitebit('BTC Collateral')]).toEqual([true, false, false]);
    expect(scopeHolds('ccxt:whitebit/collateral', null, null, { whitebit: [Object.assign(coin('w', 'USDT', '5', 'manual'), { name: 'USDT Collateral' })] })).toBe(true);
  });

  it('know an exchange with accounts beside the main one only with all of them', () => {
    const of = (status: RefreshStatus) => sources({ status, settings: settings({ integrations: { whitebit: { enabled: true } } as unknown as UserSettings['integrations'] }) })[0];
    const main = loaded(loaded({}, 'ccxt:whitebit'), 'ccxt:whitebit/main');
    expect([of(loaded({}, 'ccxt:whitebit')), of(main)]).toMatchObject([{ known: false }, { known: false }]);
    expect(of(loaded(main, 'ccxt:whitebit/collateral'))).toMatchObject({ known: false });
    expect(of(loaded(loaded(main, 'ccxt:whitebit/collateral'), 'ccxt:whitebit/hold'))).toMatchObject({ key: 'ccxt:whitebit', known: true, settled: true });
  });

  it('know OKX only with its sub-account, funding account, Simple Earn and on-chain earn', () => {
    const okx = settings({ okxIntegrationEnabled: true, okxIntegrationSubAccountName: 'savings', ...keys });
    const spot = loaded({}, 'okx/spot');
    expect(sources({ settings: okx, status: spot })[0]).toMatchObject({ known: false, settled: false });
    const almost = loaded(loaded(loaded(spot, 'okx/sub'), 'okx/funding'), 'okx/earn');
    const all = loaded(almost, 'okx/onchain');
    expect(sources({ settings: okx, status: almost })[0]).toMatchObject({ known: false });
    expect(sources({ settings: okx, status: all })[0]).toMatchObject({ known: true, settled: true });
  });

  describe('MetaMask', () => {
    const of = (m: Partial<MetaMaskState>, status: RefreshStatus = {}, later = 0) => sources({ addresses: mm(m), status, now: NOW + later })[0];
    const both = loaded(loaded({}, 'metamask/eth'), 'metamask/pol');
    it('is known once the tokens found were read again', () => {
      expect(of({})).toMatchObject({ known: false, settled: false });
      expect(of({}, loaded({}, 'metamask/eth'))).toMatchObject({ known: false, settled: false });
      expect(of({}, both)).toMatchObject({ known: true, settled: true });
      expect(of({}, both, 16 * 60_000)).toMatchObject({ known: false });
      expect(of({ tokens: [] })).toMatchObject({ known: true, settled: true }); // it holds nothing
    });
    it('doesn\'t wait for a search, which takes minutes, not even the first: what it has found, read again, is known', () => {
      // (what it finds later comes in a later point, as bought since)
      expect(sources({ addresses: mm({ searched: false, tokens: [] }) })).toEqual([]);
      expect(of({ searched: false }, both)).toMatchObject({ known: true, settled: true });
      expect(of({ ready: false }, both)).toMatchObject({ known: false, settled: false });
    });
    it('keeps a token that can no longer be checked as it was, in a point that is not complete', () => {
      const st = failed(loaded({}, 'metamask/eth'), 'metamask/pol', 'unavailable');
      expect(of({}, st)).toMatchObject({ known: true, settled: true, partial: true });
      expect(of({}, both)).toMatchObject({ partial: false });
    });
    it('keeps the other networks when one does not answer, not when none does', () => {
      expect(of({}, failed(loaded({}, 'metamask/eth'), 'metamask/pol', 'retry'))).toMatchObject({ known: true, settled: false });
      expect(of({}, failed(failed({}, 'metamask/eth', 'retry'), 'metamask/pol', 'retry'))).toMatchObject({ known: false, settled: false });
    });
    it('is a source for each address, known on its own', () => {
      const own = (address: string, tokens: string[]) => ({ key: `address:${address}`, state: metaMask({ tokens }) });
      const list = sources({
        addresses: [own('0xa', ['address:0xa/eth']), own('0xb', ['address:0xb/eth'])],
        status: loaded({}, 'address:0xa/eth'),
      });
      expect(list.map((s) => [s.key, s.known])).toEqual([['address:0xa', true], ['address:0xb', false]]);
    });

    it('holds a balance MetaMask counts under its address, and the point is complete with it read again', () => {
      // (read from address 0xA…, which MetaMask gives here: on the dashboard it is MetaMask's)
      const mine = coin('m', 'ETH', '2', 'metamask');
      mine.address = '0x00000000000000000000000000000000000000a1';
      const key = `address:${mine.address}`;
      const scope = `${key}/m`;
      const point = (status: RefreshStatus) => takeSnapshot(input({
        waited: true, assets: [mine], sources: historySources({ status, settings: settings({}), now: NOW, addresses: [{ key, state: metaMask({ tokens: [scope] }) }] }),
      }))!.point;
      expect(point(loaded({}, scope))).toMatchObject({ sources: ['manual', key], complete: true });
      // not read again yet (a point taken after waiting for it): as it was last read, and not complete
      expect(point({})).toMatchObject({ sources: ['manual', key], kept: [key], complete: false });
    });
    it('is in the point though it holds nothing, or only dust, and can\'t be read now: as it was last read', () => {
      const dust = Object.assign(coin('d', 'BTC', '0.00000001', 'metamask'), { address: '0xd' });
      const point = (more: Partial<MetaMaskState>, assets = [coin('a', 'BTC', '0.5')]) => takeSnapshot(input({
        waited: true, assets, sources: sources({ addresses: [{ key: 'address:0xd', state: metaMask({ tokens: [], ...more }) }] }),
      }))!.point;
      // (the coin list isn't here yet)
      expect(point({ ready: false, asRead: true })).toMatchObject({ sources: ['manual', 'address:0xd'], kept: ['address:0xd'], complete: false });
      // (its network doesn't answer)
      expect(point({ asRead: true, tokens: ['address:0xd/d'] }, [dust])).toMatchObject({ sources: ['manual', 'address:0xd'], complete: false });
      // what it holds isn't known: never searched, or not shown
      expect(point({ ready: false })).toMatchObject({ sources: ['manual'], complete: false });
      expect(point({})).toMatchObject({ sources: ['manual', 'address:0xd'], complete: true });
    });
    it('is no source where it was never connected', () => {
      expect(sources({ addresses: mm({ searched: false, tokens: [] }) })).toEqual([]);
    });
  });
});

describe('a coin whose ticker is a fiat code', () => {
  it('has a price of its own in the point, which is not the fiat\'s', () => {
    const lekRate = { currencyCodeA: 8, currencyCodeB: 980, rateBuy: 0.45, rateSell: 0.45 } as MonobankCurrencyResponse;
    const ps = new PriceService({ ...prices, ALLUSDT: '3' }, [...rates, lekRate], {}, {});
    const lek = new AssetDTO('lek', 'ALL', '100', 'Cash', 2, AssetType.fiat);
    const token = coin('tok', 'ALL', '10');
    const s = takeSnapshot(input({ assets: [lek, token], fresh: ps, shown: ps }))!;
    expect(s.point.prices.get('fiat:ALL')).toBeCloseTo(0.01, 6);
    expect(s.point.prices.get('crypto:ALL')).toBeCloseTo(3, 6);
    expect(s.balances.get('tok')).toEqual({ currency: 'ALL', name: 'ALL tok', kind: 'crypto', source: 'manual' });
  });
});
