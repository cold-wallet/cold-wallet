import PriceService from './PriceService';
import MonobankCurrencyResponse from '../integrations/monobank/MonobankCurrencyResponse';

const rate = (a: number, b: number, cross: number) => ({ currencyCodeA: a, currencyCodeB: b, rateCross: cross, rateBuy: cross, rateSell: cross } as MonobankCurrencyResponse);
// one consistent market: EUR = 50 UAH, USD = 40 UAH (1 EUR = 1.25 USD); BTC = 50 000 EUR = 62 500 USD;
// ETH = 0.04 BTC = 2 000 EUR = 2 500 USD; 1 USDT = 1 USD
const fx = [rate(978, 980, 50), rate(840, 980, 40)];
const binanceFull = { BTCEUR: '50000', ETHBTC: '0.04', BTCUSDT: '62500', ETHUSDT: '2500' };
const okxFull = { 'BTC-USDT': '62500', 'ETH-USDT': '2500', 'ETH-BTC': '0.04' };
const geckoFull = {
    btc: { usd: 62_500, eur: 50_000, uah: 2_500_000, btc: 1 },
    eth: { usd: 2_500, eur: 2_000, uah: 100_000, btc: 0.04 },
    usdt: { usd: 1, eur: 0.8, uah: 40 },
};

const usd = (ps: PriceService, coin: string, amount = 1) => ps.transform(coin, amount, 'USD');
const priced = (v: number) => isFinite(v) && v > 0;

describe('PriceService crypto → USD', () => {
    it('prices crypto from USDT pairs before Monobank rates arrive', () => {
        const ps = new PriceService({ BTCUSDT: '62500', ETHUSDT: '2500' }, [], {}, {});
        expect(usd(ps, 'BTC', 2)).toBeCloseTo(125_000);
        expect(usd(ps, 'ETH')).toBeCloseTo(2_500);
    });

    it('prices crypto from OKX or CoinGecko alone, without Monobank', () => {
        expect(usd(new PriceService({}, [], { 'BTC-USDT': '62500' }, {}), 'BTC')).toBeCloseTo(62_500);
        expect(usd(new PriceService({}, [], {}, { eth: { usd: 2_500 } }), 'ETH')).toBeCloseTo(2_500);
    });

    it('turns USDT quotes into USD with CoinGecko\'s USDT price when it has one, else 1:1', () => {
        const binance = { BTCUSDT: '62500' };
        expect(usd(new PriceService(binance, [], {}, {}), 'USDT', 10)).toBeCloseTo(10);
        const offPeg = new PriceService(binance, [], {}, { usdt: { usd: 0.99 } });
        expect(usd(offPeg, 'USDT', 10)).toBeCloseTo(9.9);
        expect(usd(offPeg, 'BTC')).toBeCloseTo(62_500 * 0.99);
    });

    it('agrees with the BTC → EUR → Monobank route when every source is there', () => {
        const direct = new PriceService(binanceFull, fx, okxFull, geckoFull);
        // the same market without any USD/USDT quote can only use the old route
        const viaEur = new PriceService({ BTCEUR: '50000', ETHBTC: '0.04' }, fx, { 'ETH-BTC': '0.04' }, {});
        for (const coin of ['BTC', 'ETH']) {
            expect(usd(direct, coin, 3)).toBeCloseTo(usd(viaEur, coin, 3), 6);
        }
        expect(usd(direct, 'BTC')).toBeCloseTo(62_500);
        expect(usd(direct, 'ETH')).toBeCloseTo(2_500);
    });

    it('falls back to the BTC → EUR → Monobank route when no USD/USDT quote exists', () => {
        const ps = new PriceService({ BTCEUR: '50000', ETHBTC: '0.04' }, fx, {}, {});
        expect(usd(ps, 'ETH')).toBeCloseTo(2_500);
    });

    it('leaves a coin no source knows unpriced', () => {
        for (const ps of [
            new PriceService(binanceFull, fx, okxFull, geckoFull),
            new PriceService(binanceFull, [], okxFull, geckoFull),
            new PriceService({}, [], {}, {}),
        ]) {
            expect(priced(usd(ps, 'NOPE'))).toBe(false);
        }
    });

    it('says nothing in the console of a price that is missing: it is asked for at every render', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        new PriceService(binanceFull, [], okxFull, {}).usdOf('NOPE', 'crypto');
        new PriceService({}, [], {}, {}).usdOf('GBP', 'fiat');
        expect(warn).not.toHaveBeenCalled();
        warn.mockRestore();
    });

    it('ignores zero or garbage quotes instead of pricing at them', () => {
        const ps = new PriceService({ BTCUSDT: '0', ETHUSDT: 'oops' }, [], { 'BTC-USDT': '' }, { btc: { usd: 0 } });
        expect(priced(usd(ps, 'BTC'))).toBe(false);
        expect(priced(usd(ps, 'ETH'))).toBe(false);
    });

    it('keeps fiat → fiat on Monobank rates', () => {
        const ps = new PriceService(binanceFull, fx, okxFull, geckoFull);
        expect(ps.transform('EUR', 10, 'USD')).toBeCloseTo(12.5);
        expect(priced(new PriceService(binanceFull, [], okxFull, geckoFull).transform('EUR', 10, 'USD'))).toBe(false);
    });
});

describe('PriceService for a coin with no price of its own', () => {
    it('prices WXDAI (wrapped xDAI, no coin of its own on CoinGecko) as XDAI', () => {
        const ps = new PriceService({}, fx, {}, { xdai: { usd: 0.998, eur: 0.8, uah: 40 } });
        expect(usd(ps, 'WXDAI', 10)).toBeCloseTo(9.98);
        expect(ps.usdOf('WXDAI', 'crypto', 10)).toBeCloseTo(9.98);
        expect(ps.transform('USD', 9.98, 'WXDAI')).toBeCloseTo(10);
    });

    it('prices TON as GRAM, its name since 2026, at each source', () => {
        const each = [new PriceService({ GRAMUSDT: '0.7' }, fx, {}, {}), new PriceService({}, fx, { 'GRAM-USDT': '0.7' }, {}),
            new PriceService({}, fx, {}, { gram: { usd: 0.7, eur: 0.6, uah: 29 } })];
        each.forEach((ps) => expect(ps.usdOf('TON', 'crypto', 10)).toBeCloseTo(7));
        each.forEach((ps) => expect(ps.usdOf('GRAM', 'crypto', 10)).toBeCloseTo(7));
    });
});

describe('PriceService for a holding of a kind', () => {
    // the lek (ALL, ISO 008): 1 ALL = 0.4 UAH = $0.01; a coin with the ticker ALL: $3
    const ps = new PriceService({ ALLUSDT: '3' }, [...fx, rate(8, 980, 0.4)], {}, {});

    it('prices a coin whose ticker is a fiat code as the coin', () => {
        expect(ps.usdOf('ALL', 'crypto', 2)).toBeCloseTo(6);
    });

    it('prices the fiat as the fiat; a rate, which has no holding, goes by the code', () => {
        expect(ps.usdOf('ALL', 'fiat', 100)).toBeCloseTo(1);
        expect(ps.transform('ALL', 100, 'USD')).toBeCloseTo(1);
    });

    it('prices a fiat holding with a code no fiat has as a coin, as before', () => {
        expect(new PriceService({ XYZUSDT: '2' }, fx, {}, {}).usdOf('XYZ', 'fiat')).toBeCloseTo(2);
    });
});

describe('PriceService with CoinGecko\'s fiat rates', () => {
    // CoinGecko: 1 EUR = $1.20 (Monobank's above say $1.25), 1 GBP = $1.30; Monobank alone has the lek
    const rates = { USD: 1, EUR: 1.2, GBP: 1.3 };
    const lek = rate(8, 980, 0.4);
    const ps = new PriceService(binanceFull, [...fx, lek], okxFull, geckoFull, rates);

    it('prices fiat by them before Monobank\'s', () => {
        expect(ps.usdOf('EUR', 'fiat', 10)).toBeCloseTo(12);
        expect(ps.transform('USD', 13, 'GBP')).toBeCloseTo(10);
        expect(ps.transform('EUR', 13, 'GBP')).toBeCloseTo(12);
        expect(ps.transform('GBP', 5, 'GBP')).toBe(5);
    });

    it('turns coins into fiat and fiat into coins by them', () => {
        expect(ps.transform('BTC', 1, 'EUR')).toBeCloseTo(62_500 / 1.2);
        expect(ps.transform('GBP', 62_500 / 1.3, 'BTC')).toBeCloseTo(1);
        expect(ps.transform('EUR', 2_500 / 1.2, 'ETH')).toBeCloseTo(1);
    });

    it('falls back to Monobank\'s for a currency they lack, and without them', () => {
        expect(ps.usdOf('ALL', 'fiat', 100)).toBeCloseTo(1);
        expect(new PriceService(binanceFull, fx, okxFull, geckoFull, {}).usdOf('EUR', 'fiat', 10)).toBeCloseTo(12.5);
        // a broken rate counts as none
        expect(new PriceService(binanceFull, fx, okxFull, geckoFull, { EUR: 0 }).usdOf('EUR', 'fiat', 10)).toBeCloseTo(12.5);
    });

    it('prices fiat by them alone, before Monobank answers', () => {
        expect(new PriceService({}, [], {}, {}, rates).usdOf('GBP', 'fiat', 10)).toBeCloseTo(13);
    });

    it('still prices a coin with a fiat\'s ticker as the coin', () => {
        expect(new PriceService({ ALLUSDT: '3' }, [], {}, {}, { ALL: 0.01 }).usdOf('ALL', 'crypto', 2)).toBeCloseTo(6);
    });
});

describe('PriceService.or: the prices of this visit first, those saved earlier where they give none', () => {
    const saved = new PriceService({ BTCUSDT: '50000', OBNUSDT: '2' }, fx, { 'BTC-USDT': '50000' }, {});
    const visit = new PriceService({}, fx, {}, { btc: { usd: 60_000 } });

    it('a price of this visit isn\'t mixed with an old one saved', () => {
        expect(usd(visit.or(saved), 'BTC')).toBeCloseTo(60_000);
        expect(visit.or(saved).usdOf('BTC', 'crypto', 2)).toBeCloseTo(120_000);
    });

    it('a coin only the saved prices have keeps its price', () => {
        expect(usd(visit.or(saved), 'OBN', 100)).toBeCloseTo(200);
        expect(visit.or(saved).usdOf('OBN', 'crypto', 100)).toBeCloseTo(200);
        expect(priced(usd(visit, 'OBN'))).toBe(false);
    });

    it('a coin neither has stays without a price', () => {
        expect(priced(visit.or(saved).usdOf('ZZZ', 'crypto'))).toBe(false);
    });
});

describe('PriceService.of: each source\'s prices by its name', () => {
    it('prices by each of them, as the constructor does', () => {
        const none = { binance: {}, monobank: [], okx: {}, coinGecko: {}, fiatRates: {} };
        expect(usd(PriceService.of({ ...none, binance: { BTCUSDT: '62500' } }), 'BTC')).toBeCloseTo(62_500);
        expect(usd(PriceService.of({ ...none, okx: { 'ETH-USDT': '2500' } }), 'ETH')).toBeCloseTo(2_500);
        expect(usd(PriceService.of({ ...none, coinGecko: { usdt: { usd: 1 } } }), 'USDT')).toBeCloseTo(1);
        expect(PriceService.of({ ...none, fiatRates: { EUR: 1.2 } }).usdOf('EUR', 'fiat', 10)).toBeCloseTo(12);
        expect(PriceService.of({ ...none, monobank: fx }).usdOf('EUR', 'fiat', 4)).toBeCloseTo(5);
    });

    describe('stocks', () => {
        const NOW = Date.now();
        const stocks = {T: {usd: 28, busy: true, at: NOW}, VOO: {usd: 600, busy: false, at: NOW}, OLD: {usd: 5, busy: true, at: NOW - 3 * 3_600_000}};
        const none = {binance: {}, monobank: [], okx: {}, coinGecko: {}, fiatRates: {}};
        const service = PriceService.of({...none, coinGecko: {t: {usd: 0.02}, mmm: {usd: 7}}, stocks});

        it('have prices of their own, apart from a coin of the same code', () => {
            expect([service.usdOf('T', 'stock', 2), service.usdOf('T', 'crypto')]).toEqual([56, 0.02]);
            // (one nobody prices has none, though a coin of that code has)
            expect(service.usdOf('MMM', 'stock')).toBe(0);
            expect(service.usdOf('toString', 'stock')).toBe(0);
        });

        it('are approximate where little is traded, or the price is old; money and coins never are', () => {
            expect(['T', 'VOO', 'OLD', 'NONE'].map((t) => service.isApproximate(t, 'stock'))).toEqual([false, true, true, false]);
            expect([service.isApproximate('VOO', 'crypto'), service.isApproximate('VOO', 'fiat')]).toEqual([false, false]);
        });

        it('a price of this visit goes before one saved, which serves until then', () => {
            const visit = PriceService.of({...none, stocks: {T: {usd: 30, busy: true, at: NOW}}});
            const both = visit.or(service);
            expect([both.usdOf('T', 'stock'), both.usdOf('VOO', 'stock')]).toEqual([30, 600]);
            expect([both.isApproximate('T', 'stock'), both.isApproximate('VOO', 'stock')]).toEqual([false, true]);
        });
    });
});
