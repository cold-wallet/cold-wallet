import AssetDTO, {crypto} from "../../domain/AssetDTO";
import BinanceCurrencyResponse from "./BinanceCurrencyResponse";

// the API service is replaced: each test says what spot and Flexible Simple Earn answer
const api = vi.hoisted(() => ({
    spot: [] as string[],
    earn: [] as string[] | Error,
    earnCalls: 0,
}));
vi.mock('./BinanceApiService', async (importOriginal) => {
    const real = await importOriginal<typeof import('./BinanceApiService')>();
    const coin = (c: string) => new AssetDTO(`binance ${c} Earning Flexible`, c, '1', `${c} Earning Flexible`, 8, crypto, true);
    return {
        ...real,
        default: class {
            accountInfo() {
                return Promise.resolve({accountType: 'SPOT', balances: api.spot.map((asset) => ({asset, free: '1', locked: '0'}))});
            }
            savingsFlexible() {
                api.earnCalls++;
                return api.earn instanceof Error ? Promise.reject(api.earn) : Promise.resolve(api.earn.map(coin));
            }
        },
    };
});
vi.mock('./proxyThrottle', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./proxyThrottle')>()),
    runThrottled: <T,>(fn: () => Promise<T>) => fn(),
}));

import binanceApiClient, {AccountInfo, BinanceSection, resetEarnChecksForTests} from "./binanceApiClient";

const list = Object.fromEntries(['BTC', 'USDT', 'LDO'].map((c) => [c, new BinanceCurrencyResponse(c, 8)]));
const savedEarn = (...coins: string[]) => new AccountInfo(undefined, [], [], [], [], [], [], [], [], [], [],
    coins.map((c) => new AssetDTO(`binance ${c} Earning Flexible`, c, '1', `${c} Earning Flexible`, 8, crypto, true)));

async function refresh(saved: AccountInfo | null, sections: BinanceSection[] = ['spot']) {
    const info = await binanceApiClient.getUserInfoAsync('k', 's', list, saved, new Set(sections));
    return {spot: info.account?.balances.map((b) => b.currency), earn: info.savingsFlexible?.map((a) => a.currency)};
}

beforeEach(() => {
    resetEarnChecksForTests();
    api.spot = [];
    api.earn = [];
    api.earnCalls = 0;
});

describe('spot balances and Flexible Simple Earn', () => {
    it('leaves out the stand-ins of coins in Earn and keeps coins whose name starts with LD', async () => {
        api.spot = ['BTC', 'LDBTC', 'LDBFUSD', 'LDO'];
        expect((await refresh(savedEarn('BTC', 'BFUSD'))).spot).toEqual(['BTC', 'LDO']);
        expect(api.earnCalls).toBe(0);
    });

    it('asks Earn at once about an unexplained LD name, and hides it when Earn holds the coin', async () => {
        api.spot = ['LDBFUSD'];
        api.earn = ['BFUSD'];
        const r = await refresh(savedEarn());
        expect(r.spot).toEqual([]);
        expect(r.earn).toEqual(['BFUSD']); // the fresh positions come along
        expect(api.earnCalls).toBe(1);
    });

    it('shows an unexplained LD name once fresh Earn positions show it is a coin of its own', async () => {
        api.spot = ['LDNEW'];
        expect((await refresh(savedEarn())).spot).toEqual(['LDNEW']);
        expect((await refresh(savedEarn())).spot).toEqual(['LDNEW']);
        expect(api.earnCalls).toBe(1); // found out once
    });

    it('keeps an unexplained LD name hidden while Earn cannot be asked, and asks again only later', async () => {
        api.spot = ['LDNEW'];
        api.earn = new Error('unavailable');
        expect((await refresh(savedEarn())).spot).toEqual([]);
        expect((await refresh(savedEarn())).spot).toEqual([]);
        expect(api.earnCalls).toBe(1);
    });

    it('does not load Earn twice when its section is due in the same refresh', async () => {
        api.spot = ['LDNEW'];
        await refresh(savedEarn(), ['spot', 'savingsFlexible']);
        expect(api.earnCalls).toBe(1);
    });

    it('before Earn has ever loaded, hides LD names the market list lacks, as before', async () => {
        api.spot = ['LDNEW', 'LDO'];
        expect((await refresh(null)).spot).toEqual(['LDO']);
        expect(api.earnCalls).toBe(0);
    });
});
