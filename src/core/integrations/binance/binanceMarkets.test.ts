// @vitest-environment node
// Binance's public market data (prices, the pair list) comes from api.binance.com, and from its market-data host when
// that doesn't answer: where Binance turns the device's address away (the US) a page sees only a failed request.
import binanceApiClient, { MARKET_DATA_BASE } from './binanceApiClient';
import { ANSWER_MS } from '../answerTime';

const MAIN = 'api.binance.com';
const SPARE = new URL(MARKET_DATA_BASE).host;
const prices = [{ symbol: 'BTCUSDT', price: '60000.00' }];
const pairs = { symbols: [{ symbol: 'BTCUSDT', baseAsset: 'BTC', baseAssetPrecision: 8, quoteAsset: 'USDT', quoteAssetPrecision: 8 }] };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
type Answer = (path: string) => Promise<Response>;
const ok: Answer = async (path) => json(path.includes('exchangeInfo') ? pairs : prices);
const refused: Answer = async () => json({ code: 0, msg: 'Service unavailable from a restricted location' }, 451);
const noNetwork: Answer = async () => { throw new TypeError('Failed to fetch'); };

let asked: string[];
function hosts(answers: Record<string, Answer>) {
  asked = [];
  vi.stubGlobal('fetch', (url: string) => {
    const u = new URL(url);
    asked.push(u.host);
    return answers[u.host](u.pathname);
  });
}

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => undefined); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("Binance's market data", () => {
  it('comes from api.binance.com where it answers: its spare host isn\'t asked', async () => {
    hosts({ [MAIN]: ok, [SPARE]: ok });
    expect((await binanceApiClient.fetchBinancePrices()).result).toEqual({ BTCUSDT: '60000.00' });
    expect(Object.keys((await binanceApiClient.fetchBinanceCurrencies()).result)).toEqual(['BTC', 'USDT']);
    expect(asked).toEqual([MAIN, MAIN]);
  });

  it.each([['a failed request', noNetwork], ['a refusal', refused]])(
    'comes from its market-data host after %s of api.binance.com: prices and the pair list', async (_, main) => {
      hosts({ [MAIN]: main, [SPARE]: ok });
      const p = await binanceApiClient.fetchBinancePrices();
      expect(p.success).toBe(true);
      expect(p.result).toEqual({ BTCUSDT: '60000.00' });
      const list = await binanceApiClient.fetchBinanceCurrencies();
      expect(list.success).toBe(true);
      expect(Object.keys(list.result)).toEqual(['BTC', 'USDT']);
      expect(asked).toEqual([MAIN, SPARE, MAIN, SPARE]);
    });

  it('comes from its market-data host when api.binance.com gives no answer in time', async () => {
    vi.useFakeTimers();
    try {
      asked = [];
      vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
        const u = new URL(url);
        asked.push(u.host);
        if (u.host === SPARE) return ok(u.pathname);
        return new Promise<Response>((_, fail) => init.signal?.addEventListener('abort', () => fail(new DOMException('stopped', 'AbortError'))));
      });
      const p = binanceApiClient.fetchBinancePrices();
      await vi.advanceTimersByTimeAsync(ANSWER_MS);
      expect((await p).result).toEqual({ BTCUSDT: '60000.00' });
      expect(asked).toEqual([MAIN, SPARE]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('fails only when neither answers, and says the reason of api.binance.com', async () => {
    hosts({ [MAIN]: noNetwork, [SPARE]: refused });
    const p = await binanceApiClient.fetchBinancePrices();
    expect(p.success).toBe(false);
    expect(p.error).toMatch(/Failed to fetch/);
    const list = await binanceApiClient.fetchBinanceCurrencies();
    expect(list.success).toBe(false);
    expect(list.error).toMatch(/Failed to fetch/);
    expect(asked).toEqual([MAIN, SPARE, MAIN, SPARE]);
  });
});
