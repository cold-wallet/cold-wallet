// integrations/coingecko/stocks.ts — stocks, funds and commodities as CoinGecko has them ("real world assets"): what can be
// held, and its price. That is not an exchange's: it is what the tokens of the paper (Apple's xStock, Ondo's…) are traded
// for, on average. So it is close where they are traded, and may be far off, or months old, where they aren't.

/** 'stock', a fund traded as one ('etf'), or 'commodity' (gold). */
export type StockType = 'stock' | 'etf' | 'commodity';
const TYPES: ReadonlySet<unknown> = new Set<StockType>(['stock', 'etf', 'commodity']);

/** One that can be held. Known by CoinGecko's `id` ("apple"): a coin may have the same ticker. */
export interface Stock {
    id: string;
    /** as it is written: "AAPL", "BRK.B" */
    ticker: string;
    name: string;
    type: StockType;
}

export interface StockPrice {
    usd: number;
    /** USD its tokens were traded for in 24 hours */
    volume: number;
    /** when the price was last a new one (0: not said) */
    at: number;
}
export interface StockPrices { [id: string]: StockPrice }

/** Compared with Binance's contracts on the same 198 papers at the same moment (26.12.2026): with more than this traded a
 *  day a price is typically 0.2% off (at most 3.5%), with less now and then 5–30%. */
export const RELIABLE_VOLUME_USD = 100_000;
/** Tokens are traded round the clock: a price that hasn't changed for this long is no longer the paper's (and the volume
 *  told with it is from then too). */
export const RELIABLE_FOR_MS = 2 * 3_600_000;

/** The price can be counted on; otherwise it is only about what the paper is worth, or was once. */
export const isReliable = (p: StockPrice, now = Date.now()): boolean =>
    p.volume >= RELIABLE_VOLUME_USD && now - p.at <= RELIABLE_FOR_MS;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';
const isText = (v: unknown): v is string => typeof v === 'string' && !!v.trim();

/** CoinGecko's list as it is used here, without what isn't whole. */
export const readStocks = (answer: unknown): Stock[] => (Array.isArray(answer) ? answer : []).flatMap((s): Stock[] =>
    (isObject(s) && isText(s.id) && isText(s.symbol) && isText(s.name) && TYPES.has(s.asset_type)
        ? [{id: s.id, ticker: s.symbol.trim().toUpperCase(), name: s.name.trim(), type: s.asset_type as StockType}] : []));

/** The prices of its answer; one without a price is left out. */
export function readStockPrices(answer: unknown): StockPrices {
    const prices: StockPrices = {};
    (Array.isArray(answer) ? answer : []).forEach((s) => {
        const market = isObject(s) ? s.tokenized_market_data : null;
        if (!isObject(s) || !isText(s.id) || !isObject(market)) return;
        const {current_price: usd, total_volume: volume, last_updated: updated} = market;
        if (typeof usd !== 'number' || !isFinite(usd) || usd <= 0) return;
        prices[s.id] = {
            usd,
            volume: typeof volume === 'number' && volume > 0 ? volume : 0,
            at: (typeof updated === 'string' && Date.parse(updated)) || 0,
        };
    });
    return prices;
}
