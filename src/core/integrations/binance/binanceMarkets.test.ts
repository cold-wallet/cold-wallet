// @vitest-environment node
// Binance's public market data (prices, the pair list) comes from api.binance.com, and from its market-data host when
// that doesn't answer: where Binance turns the device's address away (the US) a page sees only a failed request.
import { ANSWER_MS, LIST_MS } from '../answerTime';

const MAIN = 'api.binance.com';
const SPARE = 'data-api.binance.vision';
const prices = [{ symbol: 'BTCUSDT', price: '60000.00' }, ...Array.from({ length: 150 }, (_, i) => ({ symbol: `C${i}USDT`, price: '2.00' }))];
/** one that Binance stopped trading, with the price it had then */
const stopped = { symbol: 'XMRUSDT', price: '118.70' };
const pairs = { symbols: [{ symbol: 'BTCUSDT', baseAsset: 'BTC', baseAssetPrecision: 8, quoteAsset: 'USDT', quoteAssetPrecision: 8 }] };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
type Answer = (path: string, signal?: AbortSignal | null, query?: URLSearchParams) => Promise<Response>;
const ok: Answer = async (path, _, query) => json(path.includes('exchangeInfo') ? pairs
  : query?.get('symbolStatus') === 'TRADING' ? prices : [...prices, stopped]);
const refused: Answer = async () => json({ code: 0, msg: 'Service unavailable from a restricted location' }, 451);
const noNetwork: Answer = async () => { throw new TypeError('Failed to fetch'); };
const silent: Answer = (_, signal) => new Promise<Response>((_, fail) =>
  signal?.addEventListener('abort', () => fail(new DOMException('stopped', 'AbortError'))));

let asked: string[];
let answers: Record<string, Answer>;
function hosts(given: Record<string, Answer>) { answers = { ...given }; }

// the host asked first is remembered for the visit: each test is a visit of its own
let client: typeof import('./binanceApiClient').default;
let SPARE_FIRST_MS: number;
beforeEach(async () => {
  vi.resetModules();
  ({ default: client, SPARE_FIRST_MS } = await import('./binanceApiClient'));
  asked = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const u = new URL(url);
    asked.push(u.host);
    return answers[u.host](u.pathname, init?.signal, u.searchParams);
  });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("Binance's market data", () => {
  it('comes from api.binance.com where it answers: its spare host isn\'t asked', async () => {
    hosts({ [MAIN]: ok, [SPARE]: ok });
    expect((await client.fetchBinancePrices()).result).toMatchObject({ BTCUSDT: '60000.00' });
    expect(Object.keys((await client.fetchBinanceCurrencies()).result!)).toEqual(['BTC', 'USDT']);
    expect(asked).toEqual([MAIN, MAIN]);
  });

  it.each([['a failed request', noNetwork], ['a refusal', refused]])(
    'comes from its market-data host after %s of api.binance.com: prices and the pair list', async (_, main) => {
      hosts({ [MAIN]: main, [SPARE]: ok });
      const p = await client.fetchBinancePrices();
      expect(p.success).toBe(true);
      expect(p.result).toMatchObject({ BTCUSDT: '60000.00' });
      const list = await client.fetchBinanceCurrencies();
      expect(list.success).toBe(true);
      expect(Object.keys(list.result!)).toEqual(['BTC', 'USDT']);
      // (the list is asked of the host that answered first)
      expect(asked).toEqual([MAIN, SPARE, SPARE]);
    });

  it.each([['prices', () => client.fetchBinancePrices(), ANSWER_MS], ['the pair list', () => client.fetchBinanceCurrencies(), LIST_MS]])(
    'comes from its market-data host when api.binance.com gives no answer in time: %s, each host waited for in full',
    async (_, load, ms) => {
      vi.useFakeTimers();
      // the spare answers only just before its own time is up
      hosts({ [MAIN]: silent, [SPARE]: (path) => new Promise((done) => setTimeout(() => done(ok(path)), ms - 1)) });
      const loaded = load();
      await vi.advanceTimersByTimeAsync(ms);
      expect(asked).toEqual([MAIN, SPARE]);
      await vi.advanceTimersByTimeAsync(ms - 1);
      expect((await loaded).success).toBe(true);
    });

  it.each([[MAIN, ok, ok], [SPARE, noNetwork, ok]])(
    'has no price of a pair that isn\'t traded any more: what it was last may be far from what the coin is worth (%s)', async (_, main, spare) => {
      hosts({ [MAIN]: main, [SPARE]: spare });
      const { result } = await client.fetchBinancePrices();
      expect(Object.keys(result!)).toHaveLength(prices.length);
      expect(result).not.toHaveProperty('XMRUSDT');
    });

  it.each([['none', []], ['a few', prices.slice(0, 20)]])(
    'nearly no pair is traded (%s), as while Binance stops for maintenance: a failure, so that the prices known so far stay', async (_, few) => {
      hosts({ [MAIN]: async () => json(few), [SPARE]: ok });
      const p = await client.fetchBinancePrices();
      expect([p.success, p.result ?? null]).toEqual([false, null]);
      expect(p.error).toMatch(/nearly empty/);
    });

  it('fails only when neither answers, and says both reasons, the host asked first first', async () => {
    vi.useFakeTimers();
    hosts({ [MAIN]: noNetwork, [SPARE]: silent });
    const loaded = client.fetchBinancePrices();
    await vi.advanceTimersByTimeAsync(ANSWER_MS);
    const p = await loaded;
    expect(p.success).toBe(false);
    expect(p.error).toBe(`${MAIN}: Failed to fetch; ${SPARE}: no answer in time`);
    hosts({ [MAIN]: noNetwork, [SPARE]: refused });
    const list = await client.fetchBinanceCurrencies();
    expect(list.success).toBe(false);
    expect(list.error).toBe(`${MAIN}: Failed to fetch; ${SPARE}: Service unavailable from a restricted location`);
    expect(asked).toEqual([MAIN, SPARE, MAIN, SPARE]);
  });
});

describe('the host asked first', () => {
  it('is the market-data host for an hour once it answered for api.binance.com, then api.binance.com again', async () => {
    vi.useFakeTimers();
    hosts({ [MAIN]: refused, [SPARE]: ok });
    await client.fetchBinancePrices();
    await vi.advanceTimersByTimeAsync(SPARE_FIRST_MS - 1);
    await client.fetchBinancePrices();
    expect(asked).toEqual([MAIN, SPARE, SPARE]);
    await vi.advanceTimersByTimeAsync(1);
    await client.fetchBinancePrices();
    // (refused still: the market-data host first for another hour)
    expect(asked).toEqual([MAIN, SPARE, SPARE, MAIN, SPARE]);
    await client.fetchBinancePrices();
    expect(asked).toEqual([MAIN, SPARE, SPARE, MAIN, SPARE, SPARE]);
  });

  it('is api.binance.com again as soon as it answered for the market-data host', async () => {
    hosts({ [MAIN]: refused, [SPARE]: ok });
    await client.fetchBinancePrices();
    hosts({ [MAIN]: ok, [SPARE]: noNetwork });
    expect((await client.fetchBinancePrices()).success).toBe(true);
    hosts({ [MAIN]: ok, [SPARE]: ok });
    await client.fetchBinancePrices();
    expect(asked).toEqual([MAIN, SPARE, SPARE, MAIN, MAIN]);
  });

  it('stays the market-data host while neither answers, and its reason comes first', async () => {
    hosts({ [MAIN]: refused, [SPARE]: ok });
    await client.fetchBinancePrices();
    hosts({ [MAIN]: noNetwork, [SPARE]: noNetwork });
    expect((await client.fetchBinancePrices()).error).toBe(`${SPARE}: Failed to fetch; ${MAIN}: Failed to fetch`);
    hosts({ [MAIN]: ok, [SPARE]: ok });
    await client.fetchBinancePrices();
    expect(asked).toEqual([MAIN, SPARE, SPARE, MAIN, SPARE]);
  });
});
