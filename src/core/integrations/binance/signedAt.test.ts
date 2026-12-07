// A signed Binance request says the server-corrected time, not the device's: Binance refuses one too far from
// its own.
const sent = vi.hoisted(() => ({ urls: [] as string[] }));
vi.mock('./connector/helpers/utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./connector/helpers/utils')>()),
  createRequest: ({ url }: { url: string }) => {
    sent.urls.push(url);
    return Promise.resolve({ data: [] });
  },
}));

import BinanceApiService from './BinanceApiService';
import appClock from '../../utils/appClock';

const NOW = Date.UTC(2026, 11, 7, 12);
const AHEAD = 3_600_000; // the device's clock is an hour behind
const timestampOf = (url: string) => Number(new URL(url, 'https://x').searchParams.get('timestamp'));

beforeEach(() => {
  sent.urls = [];
  vi.spyOn(Date, 'now').mockImplementation(() => NOW);
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    sent.urls.push(url);
    return new Response(JSON.stringify({ balances: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
  appClock.set({ server: NOW + AHEAD + 0.5, local: NOW });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('a signed Binance request', () => {
  it("says the server's time, in whole ms (the account)", async () => {
    await new BinanceApiService('k', 's', null).accountInfo();
    expect(sent.urls.map(timestampOf)).toEqual([NOW + AHEAD + 1]);
  });

  it("says the server's time (the requests of the older client: Earn, staking)", async () => {
    await (new BinanceApiService('k', 's', null).customClient as unknown as { stakingProductPosition: (p: string) => Promise<unknown> })
      .stakingProductPosition('L_DEFI');
    expect(sent.urls.map(timestampOf)).toEqual([NOW + AHEAD + 1]);
  });
});
