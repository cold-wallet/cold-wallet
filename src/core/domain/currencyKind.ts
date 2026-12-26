// domain/currencyKind.ts — a holding is fiat, crypto or a stock by its type, not by its ticker: a coin may have a
// fiat's code for a ticker (ALL, BOB), or a stock's (T, a coin and AT&T). Only where there is no holding (a currency in a list, a rate)
// does the code decide, by the ISO 4217 list.
import AssetDTO, { AssetType } from './AssetDTO';
import fiatCurrencies from '../fiatCurrencies';

export type CurrencyKind = 'fiat' | 'crypto';

/** What a holding can be: a currency, or a stock (a fund too), which nothing is counted in. */
export type AssetKind = CurrencyKind | 'stock';

/** in the order they are shown in, and what each is called as a part of the portfolio */
export const KINDS: readonly AssetKind[] = ['fiat', 'crypto', 'stock'];
export const KIND_NAMES: Readonly<Record<AssetKind, string>> = { fiat: 'Fiat', crypto: 'Crypto', stock: 'Stocks' };

/** a currency together with what it is: a code alone can be both */
export interface CurrencyPick { code: string; kind: CurrencyKind }

export const kindOf = (a: Pick<AssetDTO, 'type'>): AssetKind =>
    (a.type === AssetType.fiat ? 'fiat' : a.type === AssetType.stock ? 'stock' : 'crypto');

const TYPES: Readonly<Record<AssetKind, AssetType>> = { fiat: AssetType.fiat, crypto: AssetType.crypto, stock: AssetType.stock };
export const typeOf = (kind: AssetKind): AssetType => TYPES[kind];

/** the code is a fiat currency's (ISO 4217) */
export const isFiatCode = (code: string): boolean => !!code && !!fiatCurrencies.getByStringCode(code.toUpperCase());

/** what the code alone says */
export const kindByCode = (code: string): CurrencyKind => (isFiatCode(code) ? 'fiat' : 'crypto');

/** These are money at any exchange, whatever it or ccxt makes of them. */
const ALWAYS_MONEY = new Set(['USD', 'EUR', 'GBP']);

/** Money that exchanges hold: for a fiat's code an exchange tells nothing of. Any other is a coin's ticker then: MNT
 *  is Mantle, RON Ronin, SCR Scroll. */
const HELD_MONEY = new Set(('CHF CAD AUD NZD JPY TRY BRL MXN PLN CZK HUF SEK DKK UAH KZT AED SAR ILS ZAR NGN KRW TWD HKD '
    + 'SGD THB IDR INR PHP VND MYR').split(' '));

/** Coins that would look like money where they are in an exchange's list with nothing to tell them by: BOB at Bitget,
 *  ERN at Coinbase; the others once one that gives no networks, as Kraken, stops trading them. */
const UNTOLD_COINS = new Set(['BOB', 'ERN', 'MNT', 'RON', 'SCR']);

/** What an exchange tells of a currency. Nothing: its list didn't come, or it has none. */
export interface CurrencySigns {
    /** it says itself that this is money */
    money?: boolean;
    /** `money` is ccxt's guess, not the exchange's word (at KuCoin: it is sent by no network), so a coin whose networks
     *  are all gone would be money: a name that is another thing's says otherwise */
    guessed?: boolean;
    /** others are bought for it */
    pays?: boolean;
    /** it is bought and sold itself */
    traded?: boolean;
    /** its full name ("Ronin") */
    name?: string;
    /** the networks it is sent by */
    networks?: string[];
    /** it is in the exchange's own list of currencies */
    listed?: boolean;
}

/** (precious metals and the like have codes too, but nobody pays with them: they have no minor unit) */
const isMoneyCode = (code: string): boolean => typeof fiatCurrencies.getByStringCode(code)?.afterDecimalPoint === 'number';

/** The code alone could be money's or a coin's: what the exchange tells of it decides. */
export const isUnclearCode = (code: string): boolean => isMoneyCode(code) && !ALWAYS_MONEY.has(code);

/** The words of a name by their first letters: "Polish złoty" and "Zloty", "Mexican peso" and "Mexico Peso" share one. */
const wordsOf = (name: string): string[] => (name.toLowerCase().replace(/ł/g, 'l').replace(/đ/g, 'd')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z]{3,}/g) ?? []).map((word) => word.slice(0, 4));

/** Names exchanges give money by, beside its own: KuCoin's leu is the "New Ley". */
const ALSO_NAMED: Record<string, string> = {RON: 'Ley'};

/** The name is another thing's than the fiat's with this code (RON: "Ronin"). One that only repeats the code says nothing. */
function namedOtherwise(code: string, name = ''): boolean {
    const given = wordsOf(name.replace(new RegExp(`\\b${code}(usd[tc]?)?\\b`, 'gi'), ' '));
    const fiat = wordsOf(`${fiatCurrencies.getByStringCode(code)?.name ?? ''} ${ALSO_NAMED[code] ?? ''}`);
    return given.length > 0 && !given.some((word) => fiat.includes(word));
}

/**
 * The type of an exchange's balance, by what the exchange tells of the currency; kept with the holding from then on.
 * Only a fiat's code (ISO 4217) is in question, and the first sign there is decides. (Not for Binance, which says of
 * each whether it is money: see BinanceMoney.)
 *
 * Not signs, as they mislead: that ccxt has it as a coin (it has Backpack's yen as one), how many decimals it has, and
 * a name like the fiat's ("Steem Dollars").
 *
 * What exchanges tell, with prices to check this by: ccxt/currencySigns.fixture.json.
 */
export function exchangeAssetType(code: string, signs: CurrencySigns = {}): AssetType {
    if (ALWAYS_MONEY.has(code) || (signs.money && !signs.guessed)) return AssetType.fiat;
    if (!isMoneyCode(code)) return AssetType.crypto;
    if (signs.pays || (signs.money && !namedOtherwise(code, signs.name))) return AssetType.fiat;
    if (namedOtherwise(code, signs.name)) return AssetType.crypto;
    const networks = signs.networks ?? [];
    // (LBank has a "network" of the same name for money: "jpy". A coin's own network may be named so too)
    if (networks.some((network) => network.toLowerCase() !== code.toLowerCase())) return AssetType.crypto;
    // neither sent nor traded: money one pays in and out
    if (signs.listed && !signs.traded && !networks.length) return UNTOLD_COINS.has(code) ? AssetType.crypto : AssetType.fiat;
    return HELD_MONEY.has(code) ? AssetType.fiat : AssetType.crypto;
}
