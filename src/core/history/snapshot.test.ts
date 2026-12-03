import AssetDTO, { AssetType } from '../domain/AssetDTO';
import { UserSettings } from '../domain/UserData';
import MonobankCurrencyResponse from '../integrations/monobank/MonobankCurrencyResponse';
import { AccountInfo, CORE_SECTIONS, HEAVY_SECTIONS } from '../integrations/binance/binanceApiClient';
import { begin, fail, FailKind, RefreshStatus, succeed } from '../refresh/refreshState';
import PriceService from '../services/PriceService';
import { historySources } from './historySources';
import { justLanded, pricesFresh, SnapshotInput, sourceState, takeSnapshot } from './snapshot';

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
  now: NOW, assets: [coin('a', 'BTC', '0.5')], sources: [], fresh: all, anyFresh: true, shown: all,
  pricePending: () => false, rates: { USD: 1, UAH: 1, EUR: 1 }, waited: false, ...more,
});
const binance = (known: boolean, settled: boolean) => ({ key: 'binance', known, settled });

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => undefined); });
afterEach(() => { vi.restoreAllMocks(); });

describe('a point of the history', () => {
  it('holds every balance, its price, and the rates a total can be shown in', () => {
    const card = new AssetDTO('mono', 'UAH', '-900', 'black', 2, AssetType.fiat, false, true);
    const s = takeSnapshot(input({ assets: [coin('a', 'BTC', '0.5'), card], sources: [{ key: 'monobank', known: true, settled: true }] }))!;
    expect(s.complete).toBe(true);
    expect(s.point.at).toBe(NOW);
    expect([...s.point.amounts]).toEqual([['a', 0.5], ['mono', -900]]);
    expect(s.point.sources).toEqual(['manual', 'monobank']);
    expect([...s.point.prices.keys()].sort()).toEqual(['BTC', 'ETH', 'EUR', 'UAH']);
    expect(s.point.prices.get('BTC')).toBe(60_000);
    expect(s.point.prices.get('UAH')).toBeCloseTo(1 / 45, 6);
    expect(s.balances.get('mono')).toEqual({ currency: 'UAH', name: 'black', kind: 'fiat', source: 'monobank' });
  });

  it('is worth what the dashboard shows', () => {
    const assets = [coin('a', 'BTC', '0.5'), coin('b', 'ETH', '2')];
    const { point, balances } = takeSnapshot(input({ assets }))!;
    const total = [...point.amounts].reduce((sum, [id, n]) => sum + n * point.prices.get(balances.get(id)!.currency)!, 0);
    expect(total).toBeCloseTo(assets.reduce((sum, a) => sum + all.transform(a.currency, +a.amount, 'USD'), 0), 6);
  });

  it('leaves out MetaMask dust and tokens without a price, and adds up balances with one id', () => {
    const s = takeSnapshot(input({
      assets: [coin('spam', 'FREE', '1000000', 'metamask'), coin('dust', 'BTC', '0.00000001', 'metamask'),
        coin('x', 'ETH', '1', 'binance'), coin('x', 'ETH', '2', 'binance')],
      sources: [{ key: 'metamask', known: true, settled: true }, binance(true, true)],
    }))!;
    expect([...s.point.amounts]).toEqual([['x', 3]]);
    expect(s.point.prices.has('FREE')).toBe(false);
  });

  it('keeps a manual coin nobody prices, without a price', () => {
    const s = takeSnapshot(input({ assets: [coin('a', 'NOPRICE', '5')] }))!;
    expect(s.complete).toBe(true);
    expect(s.point.amounts.get('a')).toBe(5);
    expect(s.point.prices.has('NOPRICE')).toBe(false);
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
    expect(late.complete).toBe(false);
    expect([...late.point.amounts.keys()]).toEqual(['a', 'x']);
  });

  it('leaves out a source only part of which is known, and says so', () => {
    const late = takeSnapshot(input({ assets: [coin('a', 'BTC', '1'), coin('x', 'ETH', '2', 'binance')], sources: [binance(false, false)], waited: true }))!;
    expect([...late.point.amounts.keys()]).toEqual(['a']);
    expect(late.point.sources).toEqual(['manual']);
  });

  it('waits for a price of today instead of a saved one, and for one on its way', () => {
    const none = new PriceService({}, rates, {}, {});
    expect(takeSnapshot(input({ fresh: none }))).toBeNull();
    const late = takeSnapshot(input({ fresh: none, waited: true }))!;
    expect(late.complete).toBe(false);
    expect(late.point.prices.get('BTC')).toBe(60_000); // as the dashboard shows it
    expect(takeSnapshot(input({ assets: [coin('a', 'NEW', '1')], pricePending: (c) => c === 'NEW' }))).toBeNull();
  });

  it('does not wait for a rate that only a total could use', () => {
    const s = takeSnapshot(input({ rates: { UAH: 1, GEL: 1 }, pricePending: () => true }))!;
    expect(s.complete).toBe(true);
    expect(s.point.prices.has('GEL')).toBe(false);
  });
});

const failed = (status: RefreshStatus, scope: string, kind: FailKind) => fail(begin(status, [scope], NOW, false), scope, NOW, 'x', kind);
const loaded = (status: RefreshStatus, scope: string) => succeed(begin(status, [scope], NOW, false), scope, NOW);

describe('what is known of a source', () => {
  const part = (saved: boolean) => [{ scope: 'okx/spot', saved }];
  it.each<[string, RefreshStatus, boolean, boolean, boolean]>([
    ['nothing asked yet, nothing saved', {}, false, false, false],
    ['nothing asked yet, saved earlier', {}, true, true, false],
    ['on its way', begin({}, ['okx/spot'], NOW, false), true, true, false],
    ['loaded', loaded({}, 'okx/spot'), false, true, true],
    ['loaded, then failed', failed(loaded({}, 'okx/spot'), 'okx/spot', 'retry'), false, true, true],
    ['failed, tried again', failed({}, 'okx/spot', 'retry'), true, true, false],
    ['rejected keys, saved earlier', failed({}, 'okx/spot', 'fatal'), true, true, true],
    ['rejected keys, nothing saved', failed({}, 'okx/spot', 'fatal'), false, false, true],
    ['not offered for this account', failed({}, 'okx/spot', 'unavailable'), false, true, true],
  ])('%s', (_, status, saved, known, settled) => {
    expect(sourceState('okx', part(saved), status)).toEqual({ key: 'okx', known, settled });
  });

  it('waits for a Monobank account that could not be read', () => {
    const status = failed(loaded({}, 'monobank'), 'monobank/jar', 'retry');
    expect(sourceState('monobank', [{ scope: 'monobank', saved: true }], status)).toEqual({ key: 'monobank', known: true, settled: false });
  });

  it('knows when something loaded this very moment', () => {
    const status = loaded({}, 'okx/spot');
    expect(justLanded({}, NOW)).toBe(false);
    expect(justLanded(status, NOW + 10)).toBe(true);
    expect(justLanded(status, NOW + 2_000)).toBe(false);
  });

  it('takes prices for fresh for 15 minutes', () => {
    const status = loaded({}, 'prices/binance');
    expect(pricesFresh(status, 'prices/binance', NOW + 14 * 60_000)).toBe(true);
    expect(pricesFresh(status, 'prices/binance', NOW + 16 * 60_000)).toBe(false);
    expect(pricesFresh(status, 'prices/okx', NOW)).toBe(false);
  });
});

describe('the sources of a wallet', () => {
  const settings = (more: Partial<UserSettings>) => Object.assign(new UserSettings(), more);
  const sources = (more: Partial<Parameters<typeof historySources>[0]>) => historySources({
    status: {}, settings: settings({}), binanceUserData: null, okxUserData: null, monobankUserData: null, ccxtUserData: {}, metaMask: null, ...more,
  });

  it('are those switched on', () => {
    expect(sources({})).toEqual([]);
    const on = settings({
      binanceIntegrationEnabled: true, okxIntegrationEnabled: true, monobankIntegrationEnabled: true,
      integrations: { kraken: { enabled: true }, bybit: { enabled: false } } as unknown as UserSettings['integrations'],
    });
    expect(sources({ settings: on, metaMask: { known: true, searching: true } }).map((s) => s.key))
      .toEqual(['binance', 'okx', 'monobank', 'ccxt:kraken', 'metamask']);
  });

  it('are not waited for without their keys', () => {
    const on = { binanceIntegrationEnabled: true, okxIntegrationEnabled: true, monobankIntegrationEnabled: true };
    expect(sources({ settings: settings(on) }).map((s) => s.settled)).toEqual([true, true, true]);
    const keys = {
      binanceIntegrationApiKey: 'k', binanceIntegrationApiSecret: 's', monobankIntegrationToken: 't',
      okxIntegrationApiKey: 'k', okxIntegrationApiSecret: 's', okxIntegrationPassPhrase: 'p',
    };
    expect(sources({ settings: settings({ ...on, ...keys }) }).map((s) => s.settled)).toEqual([false, false, false]);
  });

  it('know Binance only with every section', () => {
    const on = settings({ binanceIntegrationEnabled: true, binanceIntegrationApiKey: 'k', binanceIntegrationApiSecret: 's' });
    const sections = [...CORE_SECTIONS, ...HEAVY_SECTIONS];
    const status = (of: typeof sections) => of.reduce((st, s) => loaded(st, `binance/${s}`), {} as RefreshStatus);
    expect(sources({ settings: on, status: status(sections.slice(1)), binanceUserData: new AccountInfo() })[0]).toMatchObject({ known: false, settled: false });
    expect(sources({ settings: on, status: status(sections) })[0]).toMatchObject({ known: true, settled: true });
  });

  it('know MetaMask once all its tokens have been looked for', () => {
    expect(sources({ metaMask: { known: false, searching: true } })[0]).toMatchObject({ known: false, settled: false });
    expect(sources({ metaMask: { known: true, searching: true } })[0]).toMatchObject({ known: true, settled: true });
    expect(sources({ metaMask: { known: false, searching: false } })[0]).toMatchObject({ known: false, settled: true }); // MetaMask isn't here
  });
});
