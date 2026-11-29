import AssetDTO, {crypto} from "../../domain/AssetDTO";
import BinanceCurrencyResponse from "./BinanceCurrencyResponse";
import {isEarnWrapper} from "./binanceApiClient";
import {allEarnPositions} from "./BinanceApiService";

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

    it('shows a coin newer than the saved list once Earn has loaded', () => {
        expect(isEarnWrapper('LDNEW', list, earn('BTC'))).toBe(false);
        expect(isEarnWrapper('LDNEW', list, earn())).toBe(false);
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
