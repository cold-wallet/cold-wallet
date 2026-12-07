import {AssetType} from "../../domain/AssetDTO";
import BinanceCurrencyResponse from "./BinanceCurrencyResponse";

// the API service is replaced: each test says what spot holds and what Binance says its coins are
const api = vi.hoisted(() => ({
    spot: [] as string[],
    legal: {} as Record<string, boolean> | Error,
    calls: 0,
}));
vi.mock('./BinanceApiService', async (importOriginal) => {
    const real = await importOriginal<typeof import('./BinanceApiService')>();
    return {
        ...real,
        default: class {
            accountInfo() {
                return Promise.resolve({accountType: 'SPOT', balances: api.spot.map((asset) => ({asset, free: '1', locked: '0'}))});
            }
            legalMoney() {
                api.calls++;
                return api.legal instanceof Error ? Promise.reject(api.legal) : Promise.resolve(api.legal);
            }
        },
    };
});
vi.mock('./proxyThrottle', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./proxyThrottle')>()),
    runThrottled: <T,>(fn: () => Promise<T>) => fn(),
}));

import binanceApiClient, {resetLegalMoneyForTests} from "./binanceApiClient";
import BinanceApiService from "./BinanceApiService";

const HOUR = 3_600_000;
const list = Object.fromEntries(['ALL', 'EUR', 'TRY', 'BTC'].map((c) => [c, new BinanceCurrencyResponse(c, 8)]));
async function spotTypes() {
    const info = await binanceApiClient.getUserInfoAsync('k', 's', list, null, new Set(['spot']));
    return Object.fromEntries((info.account?.balances ?? []).map((b) => [b.currency, b.type]));
}

let now = Date.UTC(2026, 11, 7, 12);
beforeEach(() => {
    resetLegalMoneyForTests();
    api.spot = ['ALL', 'EUR', 'TRY', 'BTC'];
    api.legal = {ALL: false, EUR: true, TRY: true, BTC: false};
    api.calls = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => { vi.restoreAllMocks(); });

describe("a Binance balance's type", () => {
    it("is what Binance says, not what the code looks like: a coin with a fiat's ticker is a coin", async () => {
        expect(await spotTypes()).toEqual({ALL: AssetType.crypto, EUR: AssetType.fiat, TRY: AssetType.fiat, BTC: AssetType.crypto});
    });

    it('goes by the code for a coin Binance says nothing about', async () => {
        api.legal = {BTC: false};
        expect(await spotTypes()).toEqual({ALL: AssetType.fiat, EUR: AssetType.fiat, TRY: AssetType.fiat, BTC: AssetType.crypto});
    });

    it('is asked once a day, not on every refresh', async () => {
        await spotTypes();
        now += 23 * HOUR;
        await spotTypes();
        expect(api.calls).toBe(1);
        now += 2 * HOUR;
        await spotTypes();
        expect(api.calls).toBe(2);
    });

    it("goes by the code while Binance can't be asked, and asks again an hour later", async () => {
        api.legal = new Error('unavailable');
        expect((await spotTypes()).ALL).toBe(AssetType.fiat);
        await spotTypes();
        expect(api.calls).toBe(1);
        now += HOUR;
        api.legal = {ALL: false};
        expect((await spotTypes()).ALL).toBe(AssetType.crypto);
        expect(api.calls).toBe(2);
    });

    it('keeps what it knew when a later ask fails', async () => {
        await spotTypes();
        now += 25 * HOUR;
        api.legal = new Error('unavailable');
        expect((await spotTypes()).ALL).toBe(AssetType.crypto);
    });
});

describe('BinanceApiService', () => {
    const real = () => vi.importActual<typeof import('./BinanceApiService')>('./BinanceApiService');

    it("reads which coins are money from Binance's coin list", async () => {
        const Service = (await real()).default as unknown as typeof BinanceApiService;
        const service = new Service('k', 's', null);
        (service as unknown as { client: unknown }).client = {
            capitalConfigs: async () => [{coin: 'ALL', isLegalMoney: false}, {coin: 'EUR', isLegalMoney: true}],
        };
        expect(await service.legalMoney()).toEqual({ALL: false, EUR: true});
    });

    it('gives every section the types it was given', async () => {
        const Service = (await real()).default as unknown as typeof BinanceApiService;
        const service = new Service('k', 's', null);
        (service as unknown as { client: unknown }).client = {
            marginAccountInfo: async () => ({userAssets: [{asset: 'ALL', netAsset: '2'}, {asset: 'EUR', netAsset: '3'}]}),
        };
        service.typeOf = (code: string) => (code === 'EUR' ? AssetType.fiat : AssetType.crypto);
        expect((await service.crossMarginAssets()).map((a) => [a.currency, a.type]))
            .toEqual([['ALL', AssetType.crypto], ['EUR', AssetType.fiat]]);
    });
});
