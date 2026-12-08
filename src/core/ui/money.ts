// ui/money.ts — sums of the wallet as they are shown: in the currency picked for them (USD unless
// another was picked, see AssetsDashboard). Every sum is kept in USD; it's turned into that currency
// only here, as it's drawn. Representation only: nothing shown this way is saved or calculated with.
import PriceService from '../services/PriceService';
import type {CurrencyPick} from '../domain/currencyKind';
import {AMOUNT_MASK, fmtUSD} from './format';
import {fiatSymbol} from './fiatGlyph';

/** The fiat currencies sums can be shown in, besides USD: those the history has recorded the rates of in
 *  every point from the start (see snapshot), so a chart can be drawn in any. CoinGecko has rates for
 *  some 80, these among them; Monobank's stand in once CoinGecko's are old (see fiatRateSource). */
export const SHOWN_FIAT = ('AED ARS AUD BDT BHD BMD BRL CAD CHF CLP CNY CZK DKK EUR GBP GEL HKD HUF IDR ILS INR JPY '
    + 'KRW KWD LKR MMK MXN MYR NGN NOK NZD PHP PKR PLN RUB SAR SEK SGD THB TRY TWD UAH VND ZAR').split(' ');
export const SHOWN_COINS = ['BTC', 'ETH'];

export const USD: CurrencyPick = {code: 'USD', kind: 'fiat'};

/** one of the currencies sums can be shown in */
export function isShownCurrency(pick: unknown): pick is CurrencyPick {
    const p = pick as CurrencyPick | null;
    if (!p || typeof p.code !== 'string') return false;
    return p.kind === 'fiat' ? p.code === USD.code || SHOWN_FIAT.includes(p.code)
        : p.kind === 'crypto' && SHOWN_COINS.includes(p.code);
}

export interface Money {
    /** the currency sums are shown in: the one picked, or USD while there is no rate for it */
    currency: CurrencyPick;
    /** a sum in USD, in that currency ("€1,234.56"); `cents: false`: whole units, where room is short
     *  (a coin's: as many decimals as a dollar's worth needs) */
    fmt(usd: number, opts?: {cents?: boolean}): string;
    /** the same, or the mask when amounts are hidden */
    mask(usd: number, hidden: boolean, opts?: {cents?: boolean}): string;
}

const COIN_SIGNS: Record<string, string> = {BTC: '₿', ETH: 'Ξ'};
/** a coin's sum carries decimals down to about this much of a dollar (a cent), or a dollar without cents */
const COIN_STEP_USD = 0.01;
const MAX_COIN_DECIMALS = 8;

/** How many of the fiat currencies sums can be shown in have each sign: "$" is USD's, but the Singapore
 *  dollar's too, "kr" the Danish, Norwegian and Swedish krone's. */
let signUses: Map<string, number> | null = null;
function sharedSign(sign: string): boolean {
    if (!signUses) {
        signUses = new Map();
        for (const code of [USD.code, ...SHOWN_FIAT]) {
            const s = fiatSymbol(code);
            if (s) signUses.set(s, (signUses.get(s) ?? 0) + 1);
        }
    }
    return (signUses.get(sign) ?? 0) > 1;
}

/** what goes before the number: "€", "₴", "zł " (a sign of letters is spaced, as Intl does), "CHF " */
function prefixOf(pick: CurrencyPick): string {
    const sign = pick.kind === 'crypto' ? COIN_SIGNS[pick.code] : fiatSymbol(pick.code);
    // (a sign other currencies have too gives way to the code, "SGD", "SEK": a sum can't pass for another
    // currency's; "$" stays USD's)
    if (!sign || (pick.kind === 'fiat' && pick.code !== USD.code && sharedSign(sign))) return pick.code + ' ';
    return /\p{L}$/u.test(sign) && sign.length > 1 ? sign + ' ' : sign;
}

/** the decimals of a fiat currency (2; 0 for the yen, 3 for the dinar) */
function fiatDecimals(code: string): number {
    try {
        return new Intl.NumberFormat('en-US', {style: 'currency', currency: code}).resolvedOptions().maximumFractionDigits ?? 2;
    } catch {
        return 2;
    }
}

export const usdMoney: Money = {
    currency: USD,
    fmt: (usd, opts = {}) => fmtUSD(usd, opts),
    mask: (usd, hidden, opts = {}) => (hidden ? AMOUNT_MASK : fmtUSD(usd, opts)),
};

/** Sums in `pick`, by the rates `prices` has; in USD while it has none for it. */
export function makeMoney(pick: CurrencyPick, prices: PriceService): Money {
    if (pick.code === USD.code && pick.kind === 'fiat') return usdMoney;
    const unit = prices.usdOf(pick.code, pick.kind); // USD for 1 unit
    if (!(isFinite(unit) && unit > 0)) return usdMoney;
    const prefix = prefixOf(pick);
    const decimals = (cents: boolean) => pick.kind === 'fiat'
        ? (cents ? fiatDecimals(pick.code) : 0)
        : Math.min(MAX_COIN_DECIMALS, Math.max(0, Math.ceil(Math.log10(unit / (cents ? COIN_STEP_USD : 1)))));
    const fmt = (usd: number, opts: {cents?: boolean} = {}) => {
        const value = isFinite(usd) ? usd / unit : 0;
        const digits = decimals(opts.cents !== false);
        const text = (n: number) => n.toLocaleString('en-US', {minimumFractionDigits: digits, maximumFractionDigits: digits});
        // too little to show at these decimals: the smallest step with "<", as "<$0.01"
        if (value > 0 && Math.round(value * 10 ** digits) === 0) return '<' + prefix + text(10 ** -digits);
        const rounded = text(Math.abs(value));
        // (a debt that rounds to nothing isn't "-€0.00")
        const negative = value < 0 && /[1-9]/.test(rounded);
        return (negative ? '-' : '') + prefix + rounded;
    };
    return {
        currency: pick,
        fmt,
        mask: (usd, hidden, opts) => (hidden ? AMOUNT_MASK : fmt(usd, opts)),
    };
}
