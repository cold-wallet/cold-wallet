import {AssetType} from "../../domain/AssetDTO";
import {CurrencySigns, exchangeAssetType} from "../../domain/currencyKind";
import {currencySigns} from "./currencySigns";
import FIXTURE from "./currencySigns.fixture.json";

type Row = [exchange: string, code: string, signs: CurrencySigns, is: string, price?: number];
const rows = FIXTURE as unknown as Row[];
const is = (code: string, signs?: CurrencySigns) => (exchangeAssetType(code, signs) === AssetType.fiat ? 'money' : 'coin');

describe('what exchanges really tell of currencies with a fiat code (scripts/currencySigns.ts)', () => {
    /** Their price is no sign: coins kept at the peso's rate, and India, where dollars cost more than the bank's rate. */
    const PRICED_ELSE = ['lbank ARS', 'lbank COP', 'mexc ARS', 'mexc COP', 'bitbns INR'];

    it('what costs as much as the money is money, and what costs otherwise is a coin', () => {
        const priced = rows.filter(([exchange, code, , , price]) => price !== undefined && !PRICED_ELSE.includes(`${exchange} ${code}`));
        expect(priced.length).toBeGreaterThan(90);
        const wrong = priced.filter(([, code, signs, , price]) => is(code, signs) !== (Math.abs((price as number) - 1) < 0.15 ? 'money' : 'coin'));
        expect(wrong).toEqual([]);
    });

    it('each is taken for what it was when it was looked at', () => {
        expect(rows.filter(([, code, signs, was]) => is(code, signs) !== was)).toEqual([]);
    });

    it('a name or networks that do not come turn none of those with a price the other way', () => {
        (['name', 'networks'] as const).forEach((sign) => {
            const turned = rows.filter(([, code, signs, was, price]) => price !== undefined && is(code, {...signs, [sign]: undefined}) !== was);
            expect([sign, turned]).toEqual([sign, []]);
        });
    });
});

describe('money or a coin', () => {
    it('a guess of money is so unless the name is another thing\'s, or the code no money\'s (KuCoin: no networks)', () => {
        const guessed = (name: string, traded = false) => ({money: true, guessed: true, name, traded, listed: true});
        expect([is('SCR', guessed('Scroll', true)), is('RON', guessed('New Ley', true)), is('NOK', guessed('Norwegian Krone', true)),
            is('TRY', guessed('Turkish Lira')), is('KYD', guessed('kyd')), is('KCUSD', guessed('KCUSD'))])
            .toEqual(['coin', 'money', 'money', 'money', 'money', 'coin']);
    });

    it('a code no money has is a coin, unless the exchange says otherwise; dollars, euros and pounds are money', () => {
        expect([is('BTC', {pays: true, listed: true}), is('USDT', {pays: true}), is('NEW', {money: true})]).toEqual(['coin', 'coin', 'money']);
        ['USD', 'EUR', 'GBP'].forEach((code) => expect(is(code, {name: 'Something else', networks: ['ERC20'], traded: true})).toBe('money'));
    });

    it('by the first sign there is: its word, what is bought for it, its name, its networks, being listed', () => {
        expect(is('BOB', {money: true, networks: ['ERC20']})).toBe('money');
        expect(is('MNT', {pays: true, name: 'Mantle'})).toBe('money');
        expect(is('PLN', {name: 'Pollen', listed: true})).toBe('coin');
        expect(is('CAD', {networks: ['ERC20'], listed: true})).toBe('coin');
        expect(is('CLP', {listed: true})).toBe('money');
    });

    it('a name is of the money by any of its words, and says nothing where it only repeats the code', () => {
        for (const [code, name] of [['PLN', 'Zloty'], ['MXN', 'Mexico Peso'], ['VND', 'Vietnamese Đồng'], ['CNY', 'Chinese Renminbi Yuan'], ['KRW', 'Won'], ['AUD', 'AUDUSDT'], ['CLP', 'clp'], ['RUB', '₽']]) {
            expect([name, is(code, {name, listed: true})]).toEqual([name, 'money']);
        }
        for (const [code, name] of [['RON', 'Ronin'], ['MYR', 'MYRA'], ['SCR', 'Scroll'], ['BOB', 'BOB (Build on Bitcoin)']]) {
            expect([name, is(code, {name, listed: true})]).toEqual([name, 'coin']);
        }
        // (a name alone makes no money: "Steem Dollars")
        expect(is('SBD', {name: 'Steem Dollars', networks: ['STEEM'], traded: true})).toBe('coin');
    });

    it('a "network" named as the currency is none; gold and silver are coins', () => {
        expect([is('JPY', {networks: ['jpy'], traded: true}), is('MNT', {networks: ['MNT'], traded: true})]).toEqual(['money', 'coin']);
        expect([is('XAU', {listed: true}), is('XAG', {pays: true})]).toEqual(['coin', 'coin']);
    });

    it('with nothing told, or only that it is traded, money is what exchanges hold', () => {
        ([undefined, {}, {traded: true, listed: true}] as (CurrencySigns | undefined)[]).forEach((signs) =>
            expect(['TRY', 'JPY', 'MNT', 'RON', 'BOB', 'CLP'].map((code) => is(code, signs))).toEqual(['money', 'money', 'coin', 'coin', 'coin', 'coin']));
        // (coins known to be in some list with nothing to tell them by)
        ['BOB', 'ERN', 'MNT', 'RON', 'SCR'].forEach((code) => expect(is(code, {listed: true})).toBe('coin'));
    });
});

it('is read from what ccxt has: a list it made up itself of the markets is not the exchange’s', () => {
    const markets = {
        'BTC/TRY': {spot: true, base: 'BTC', quote: 'TRY'}, 'MNT/TRY': {spot: true, base: 'MNT', quote: 'TRY'}, 'CHF/USD:USD': {spot: false, base: 'CHF', quote: 'USD'},
    };
    const currencies = {TRY: {type: 'fiat', info: {}}, MNT: {name: 'Mantle', networks: {ERC20: {}}, info: {}}, CHF: {info: undefined}};
    const nothing = {money: false, guessed: false, pays: false, traded: false, name: undefined, networks: [], listed: false};
    expect(currencySigns({markets, currencies}, 'TRY')).toEqual({...nothing, money: true, pays: true, listed: true});
    expect(currencySigns({markets, currencies}, 'MNT')).toEqual({...nothing, traded: true, name: 'Mantle', networks: ['ERC20'], listed: true});
    expect(currencySigns({markets, currencies}, 'CHF')).toEqual({...nothing, traded: true});
    expect(currencySigns({}, 'CHF')).toEqual(nothing);
    // (KuCoin's word on money is ccxt's guess: it is sent by no network)
    const kucoin = {id: 'kucoin', markets: {}, currencies: {SCR: {type: 'fiat', name: 'Scroll', info: {}}}};
    expect(currencySigns(kucoin, 'SCR')).toEqual({...nothing, money: true, guessed: true, name: 'Scroll', listed: true});
});
