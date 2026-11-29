import AssetDTO, {crypto} from "../../domain/AssetDTO";
import BinanceCurrencyResponse from "./BinanceCurrencyResponse";
import {earnUnclear, isEarnWrapper} from "./binanceApiClient";
import BinanceApiService, {allEarnPositions} from "./BinanceApiService";

const list = Object.fromEntries(['BTC', 'USDT', 'LDO', 'ETH'].map((c) => [c, new BinanceCurrencyResponse(c, 8)]));
const earn = (...coins: string[]) => coins.map((c) => new AssetDTO(`binance ${c} flex`, c, '1', `${c} flex`, 8, crypto, true));

describe('isEarnWrapper', () => {
    it('leaves names without the LD prefix alone', () => {
        expect(isEarnWrapper('BTC', list, earn('BTC'))).toBe(false);
        expect(isEarnWrapper('LD', list, earn())).toBe(false);
    });

    it('takes LD + a coin held in Flexible Simple Earn for its stand-in', () => {
        expect(isEarnWrapper('LDBTC', list, earn('BTC'))).toBe(true);
        // earn-only coin, not traded in spot
        expect(isEarnWrapper('LDBFUSD', list, earn('BFUSD'))).toBe(true);
    });

    it('keeps a listed coin whose name starts with LD', () => {
        expect(isEarnWrapper('LDO', list, earn('BTC'))).toBe(false);
        expect(isEarnWrapper('LDO', list, undefined)).toBe(false);
    });

    it('takes a listed coin put into Earn since the section loaded for a stand-in', () => {
        expect(isEarnWrapper('LDETH', list, earn('BTC'))).toBe(true);
    });

    it('shows an LD name nothing explains only once fresh Earn positions have shown it is a coin', () => {
        // an earn-only coin just put in, or a listing newer than the saved list: hidden until told
        expect(isEarnWrapper('LDNEW', list, earn('BTC'))).toBe(true);
        expect(isEarnWrapper('LDNEW', list, earn('BTC'), new Set(['LDNEW']))).toBe(false);
    });

    it('calls unclear only an LD name neither Earn nor the market list explain', () => {
        expect(earnUnclear('LDNEW', list, earn('BTC'))).toBe(true);
        expect(earnUnclear('LDBFUSD', list, earn('BFUSD'))).toBe(false);
        expect(earnUnclear('LDETH', list, earn())).toBe(false);
        expect(earnUnclear('LDO', list, earn())).toBe(false);
        expect(earnUnclear('LDNEW', list, undefined)).toBe(false); // Earn not loaded yet: the old rule
    });

    it('before Earn has loaded, counts an unlisted LD name as a stand-in, as before', () => {
        expect(isEarnWrapper('LDBTC', list, undefined)).toBe(true);
        expect(isEarnWrapper('LDBFUSD', list, undefined)).toBe(true);
        expect(isEarnWrapper('LDBTC', null, undefined)).toBe(true);
    });
});

describe('allEarnPositions', () => {
    const answer = (all: number[]) => vi.fn(async ({current, size}: { current: number; size: number }) =>
        ({rows: all.slice((current - 1) * size, current * size), total: all.length}));

    it('asks for the largest page once when everything fits', async () => {
        const load = answer([1, 2, 3]);
        expect(await allEarnPositions(load)).toEqual([1, 2, 3]);
        expect(load).toHaveBeenCalledTimes(1);
        expect(load).toHaveBeenCalledWith({current: 1, size: 100});
    });

    it('follows the pages past the first hundred', async () => {
        const all = Array.from({length: 230}, (_, i) => i);
        const load = answer(all);
        expect(await allEarnPositions(load)).toEqual(all);
        expect(load).toHaveBeenCalledTimes(3);
    });

    it('stops at an empty page even if the total says more', async () => {
        const load = vi.fn(async ({current}: { current: number }) =>
            ({rows: current === 1 ? Array(100).fill(0) : [], total: 500}));
        expect(await allEarnPositions(load)).toHaveLength(100);
        expect(load).toHaveBeenCalledTimes(2);
    });

    it('copes with an answer without rows', async () => {
        expect(await allEarnPositions(async () => ({total: 0}))).toEqual([]);
    });
});

describe('Simple Earn holding ids', () => {
    it('tells apart two locked positions of one coin at the same rate', async () => {
        const service = new BinanceApiService('k', 's', list);
        const position = (positionId: number) => ({positionId, asset: 'BTC', amount: '1', apy: '0.012'});
        service.client = {getSimpleEarnLockedProductPosition: async () => ({rows: [position(1), position(2)], total: 2})} as never;
        const ids = (await service.savingsFixed()).map((a) => a.id);
        expect(new Set(ids).size).toBe(2);
    });

    it("keeps a flexible position's id when its rate changes", async () => {
        const service = new BinanceApiService('k', 's', list);
        const answer = (rate: string) => async () => ({rows: [{asset: 'USDT', productId: 'USDT001', totalAmount: '5', latestAnnualPercentageRate: rate}], total: 1});
        service.client = {getSimpleEarnFlexibleProductPosition: answer('0.05')} as never;
        const before = (await service.savingsFlexible())[0];
        service.client = {getSimpleEarnFlexibleProductPosition: answer('0.04')} as never;
        const after = (await service.savingsFlexible())[0];
        expect(after.id).toBe(before.id);
        expect(after.name).not.toBe(before.name); // the name still shows today's rate
    });
});
