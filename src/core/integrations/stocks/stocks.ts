// integrations/stocks/stocks.ts — stocks, funds and commodities: what can be held, and its price. No source gives an
// exchange's price; all are asked without a key.
// - CoinGecko ("real world assets") has the list, and what the tokens of a paper (Apple's xStock, Ondo's…) are traded
//   for, on average: close where they are traded, and maybe far off, or months old, where they aren't.
// - Binance has contracts on some 215 of them, traded round the clock close to the paper's price (see binanceStocks).
// - Gate has some 350, asked only for what the two aren't sure of (see gateStocks).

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
    /** it comes from a market busy enough to tell what the paper is worth */
    busy: boolean;
    /** when the price was last a new one (0: not said) */
    at: number;
}
export interface StockPrices { [id: string]: StockPrice }

/** Compared with Binance's contracts on the same 198 papers at the same moment (26.12.2026): with more than this traded a
 *  day a price is typically 0.2% off (at most 3.5%), with less now and then 5–30%. */
export const BUSY_VOLUME_USD = 100_000;
/** Both are traded round the clock: a price that hasn't changed for this long is no longer the paper's (and the volume
 *  CoinGecko tells with it is from then too). */
export const RELIABLE_FOR_MS = 2 * 3_600_000;

/** The price can be counted on; otherwise it is only about what the paper is worth, or was once. */
export const isReliable = (p: StockPrice, now = Date.now()): boolean =>
    p.busy && now - p.at <= RELIABLE_FOR_MS;

/** Two sources that differ by more than this speak of different papers (or of one before and after a split): of 127 the
 *  most was 3.5%. */
const SAME_PAPER = 0.1;

/** The price to go by, of CoinGecko's and Binance's: Binance's, unless it is old, or CoinGecko's is reliable too and says
 *  it is another paper. */
export function bestPrice(coinGecko: StockPrice | undefined, binance: StockPrice | undefined, now = Date.now()): StockPrice | undefined {
    if (!coinGecko || !binance) return coinGecko ?? binance;
    if (isReliable(coinGecko, now)) {
        return isReliable(binance, now) && Math.abs(binance.usd / coinGecko.usd - 1) <= SAME_PAPER ? binance : coinGecko;
    }
    return isReliable(binance, now) || binance.at >= coinGecko.at ? binance : coinGecko;
}

/** Gate's price this many times above or below the other is of another paper: of the 316 that are the same the most was 1.27
 *  (Pfizer's, few of whose tokens are traded), of the two that aren't 2.5 and 9 (26.12.2026). However old the other is: theirs
 *  were 24 and 73 days old. */
const OTHER_PAPER = 2;

/** The price to go by, of all three: Gate's where neither of the others can be counted on, unless it is of another paper.
 *  `gateToCome`: Gate is still to be asked, and its saved price, however old, stays until then. */
export function bestOfThree(coinGecko: StockPrice | undefined, binance: StockPrice | undefined, gate: StockPrice | undefined, now = Date.now(),
    gateToCome = false): StockPrice | undefined {
    const best = bestPrice(coinGecko, binance, now);
    if (!best || !gate) return best ?? gate;
    if (isReliable(best, now) || Math.max(gate.usd / best.usd, best.usd / gate.usd) > OTHER_PAPER) return best;
    return gateToCome || isReliable(gate, now) || gate.at >= best.at ? gate : best;
}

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
            busy: typeof volume === 'number' && volume >= BUSY_VOLUME_USD,
            at: (typeof updated === 'string' && Date.parse(updated)) || 0,
        };
    });
    return prices;
}
