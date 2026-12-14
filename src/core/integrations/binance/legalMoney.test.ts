import {AssetType} from "../../domain/AssetDTO";
import BinanceCurrencyResponse from "./BinanceCurrencyResponse";

// the API service is replaced: each test says what spot holds and what Binance says its coins are
const api = vi.hoisted(() => ({
    spot: [] as string[],
    legal: {} as Record<string, boolean> | Error | 'never',
    calls: 0,
    /** the requests in the order they went */
    order: [] as string[],
}));
vi.mock('./BinanceApiService', async (importOriginal) => {
    const real = await importOriginal<typeof import('./BinanceApiService')>();
    return {
        ...real,
        default: class {
            accountInfo() {
                api.order.push('spot');
                return Promise.resolve({accountType: 'SPOT', balances: api.spot.map((asset) => ({asset, free: '1', locked: '0'}))});
            }
            legalMoney() {
                api.calls++;
                api.order.push('legalMoney');
                if (api.legal === 'never') return new Promise(() => undefined); // Binance never answers
                return api.legal instanceof Error ? Promise.reject(api.legal) : Promise.resolve(api.legal);
            }
        },
    };
});
vi.mock('./proxyThrottle', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./proxyThrottle')>()),
    runThrottled: <T,>(fn: () => Promise<T>) => fn(),
}));

import binanceApiClient, {BinanceMoney, resetLegalMoneyForTests} from "./binanceApiClient";
import BinanceApiService from "./BinanceApiService";

const HOUR = 3_600_000;
const list = Object.fromEntries(['ALL', 'EUR', 'TRY', 'BTC'].map((c) => [c, new BinanceCurrencyResponse(c, 8)]));
/** what this device keeps of Binance's answer (the loader keeps it in its storage) */
let kept: BinanceMoney | null = null;
const money = {known: () => kept, save: (m: BinanceMoney) => { kept = m; }};
/** a refresh, and then the ask that follows it (it isn't waited for) */
async function spotTypes() {
    const info = await binanceApiClient.getUserInfoAsync('k', 's', list, null, new Set(['spot']), undefined, money);
    await new Promise((r) => setTimeout(r, 0));
    return Object.fromEntries((info.account?.balances ?? []).map((b) => [b.currency, b.type]));
}
const BY_BINANCE = {ALL: AssetType.crypto, EUR: AssetType.fiat, TRY: AssetType.fiat, BTC: AssetType.crypto};
const BY_CODE = {ALL: AssetType.fiat, EUR: AssetType.fiat, TRY: AssetType.fiat, BTC: AssetType.crypto};

let now = Date.UTC(2026, 11, 7, 12);
beforeEach(() => {
    resetLegalMoneyForTests();
    kept = null;
    api.spot = ['ALL', 'EUR', 'TRY', 'BTC'];
    api.legal = {ALL: false, EUR: true, TRY: true, BTC: false};
    api.calls = 0;
    api.order = [];
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => { vi.restoreAllMocks(); });

describe("a Binance balance's type", () => {
    it("is what Binance says, not what the code looks like: a coin with a fiat's ticker is a coin", async () => {
        await spotTypes();
        expect(await spotTypes()).toEqual(BY_BINANCE);
    });

    it('never holds the balances up: Binance is asked after them, and the first refresh goes by the code', async () => {
        expect(await spotTypes()).toEqual(BY_CODE);
        expect(api.order).toEqual(['spot', 'legalMoney']);
    });

    it("doesn't hold the refresh up: it ends while Binance hasn't answered, and isn't asked twice meanwhile", async () => {
        api.legal = 'never';
        await binanceApiClient.getUserInfoAsync('k', 's', list, null, new Set(['spot']), undefined, money);
        await binanceApiClient.getUserInfoAsync('k', 's', list, null, new Set(['spot']), undefined, money);
        expect(api.calls).toBe(1);
    });

    it("goes by the code when what is kept can't be read, and asks again", async () => {
        kept = {at: now} as unknown as BinanceMoney;
        expect(await spotTypes()).toEqual(BY_CODE);
        expect(api.calls).toBe(1);
        expect(kept?.odd).toEqual({ALL: false});
    });

    it('is known at once on a later visit: what Binance said is kept on the device', async () => {
        await spotTypes();
        resetLegalMoneyForTests(); // a new visit
        api.calls = 0;
        expect(await spotTypes()).toEqual(BY_BINANCE);
        expect(api.calls).toBe(0);
    });

    it('keeps only the coins whose code says otherwise', async () => {
        await spotTypes();
        expect(kept?.odd).toEqual({ALL: false});
    });

    it('goes by the code for a coin Binance says nothing about', async () => {
        api.legal = {BTC: false};
        await spotTypes();
        expect(await spotTypes()).toEqual(BY_CODE);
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
        await spotTypes();
        expect((await spotTypes()).ALL).toBe(AssetType.fiat);
        expect(api.calls).toBe(1);
        now += HOUR;
        api.legal = {ALL: false};
        await spotTypes();
        expect(api.calls).toBe(2);
        expect((await spotTypes()).ALL).toBe(AssetType.crypto);
    });

    it('keeps what it knew when a later ask fails, and asks again an hour later, not a day', async () => {
        await spotTypes();
        now += 25 * HOUR;
        api.legal = new Error('unavailable');
        expect((await spotTypes()).ALL).toBe(AssetType.crypto);
        expect(api.calls).toBe(2);
        now += HOUR;
        await spotTypes();
        expect(api.calls).toBe(3);
    });

    it('keeps what Binance said for the visit when nothing is kept on the device', async () => {
        await binanceApiClient.getUserInfoAsync('k', 's', list, null, new Set(['spot']));
        await new Promise((r) => setTimeout(r, 0)); // the ask that follows the refresh
        const info = await binanceApiClient.getUserInfoAsync('k', 's', list, null, new Set(['spot']));
        expect(Object.fromEntries((info.account?.balances ?? []).map((b) => [b.currency, b.type]))).toEqual(BY_BINANCE);
        expect(api.calls).toBe(1);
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
            marginAccountInfo: async () => ({userAssets: [{asset: 'ALL', netAsset: '2'}, {asset: 'EUR', netAsset: '3'}, {asset: 'USDT', netAsset: '-50'}]}),
        };
        service.typeOf = (code: string) => (code === 'EUR' ? AssetType.fiat : AssetType.crypto);
        expect((await service.crossMarginAssets()).map((a) => [a.currency, a.type]))
            .toEqual([['ALL', AssetType.crypto], ['EUR', AssetType.fiat], ['USDT', AssetType.crypto]]); // (a loan)
    });
});
