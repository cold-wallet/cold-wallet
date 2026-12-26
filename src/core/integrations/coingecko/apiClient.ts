import ApiResponse from "../../domain/ApiResponse";
import axios, {AxiosResponse} from "axios";
import {inTime, LIST_MS} from "../answerTime";
import CoinGeckoCurrencyResponse from "./CoinGeckoCurrencyResponse";
import CoinGeckoPriceResponse from "./CoinGeckoPriceResponse";
import {CoinGeckoDirectory, makeDirectory, MarketCaps} from "./directory";
import {failedRequest, statusOf} from "../../utils/errorKind";
import {readStockPrices, readStocks, type Stock, type StockPrices} from "../stocks/stocks";

/** USD for 1 unit of a fiat currency, by its code ("EUR"). */
export interface FiatRates {
    [code: string]: number;
}

export type {CoinGeckoDirectory, MarketCaps} from "./directory";
/** How many coins a page of market caps has. */
export const MARKET_PAGE_SIZE = 250;
/** Fewer market caps than this on a page is a broken answer, not a page of the biggest coins (each of them has one). */
export const MARKET_PAGE_MIN = 200;
/** How many stocks one request may ask the prices of. */
export const STOCKS_PER_REQUEST = 250;

const name = "coingecko"
const apiBaseUrl = "https://api.coingecko.com"
const apiPrefix = "/api/v3"

const apiClient = {
    async fetchPrices(
        currencies: { [index: string]: CoinGeckoCurrencyResponse },
        subCurrencies: string[],
    ): Promise<ApiResponse<CoinGeckoPriceResponse>> {
        try {
            const currencyIdToSymbol = Object
                .values(currencies)
                .reduce((merged, current) => {
                    merged.set(current.id, current.symbol)
                    return merged
                }, new Map<string, string>())
            const currenciesParam = Object
                .values(currencies)
                .map(currency => currency.id)
                .join(",")
            const vsCurrencies = subCurrencies.join(",")
            const urlPrices = apiBaseUrl + apiPrefix + "/simple/price";
            const pricesResponse: AxiosResponse<CoinGeckoPriceResponse>
                = await axios.get(urlPrices, {
                ...inTime(),
                params: {
                    ids: currenciesParam,
                    vs_currencies: vsCurrencies,
                    precision: "full",
                }
            });
            if (pricesResponse.data && Object.keys(pricesResponse.data).length) {
                const result = Object.entries(pricesResponse.data)
                    .reduce((merged, [currency, prices]) => {
                        const symbol = currencyIdToSymbol.get(currency)
                        symbol && (merged[symbol] = prices)
                        return merged
                    }, {} as CoinGeckoPriceResponse)
                return ApiResponse.success(200, result,)
            }
            return ApiResponse.fail(
                0,
                "empty response",
            )
        } catch (caught) {
            const error = failedRequest(caught);
            console.warn(`Error fetching prices from ${name}:`, error.message || caught);
            return ApiResponse.fail(
                statusOf(error),
                error.message || error.response?.data?.errorDescription || '',
            )
        }
    },
    /** The directory (see directory.ts); each symbol's coin the one of `caps` worth the most (see coinChoice: none
     *  known, the first of the list). */
    async fetchCurrencies(caps?: MarketCaps | null): Promise<ApiResponse<CoinGeckoDirectory>> {
        try {
            // include_platform gives per-chain contract addresses, used to drive the MetaMask
            // token scan (covers tokens the small Uniswap list omits, e.g. XAUT/Tether Gold).
            const url = apiBaseUrl + apiPrefix + "/coins/list";
            const response: AxiosResponse<CoinGeckoCurrencyResponse[]> = await axios.get(url, {
                ...inTime(LIST_MS),
                params: {include_platform: true},
            });
            if (response.data?.length) {
                return ApiResponse.success(200, makeDirectory(response.data, caps))
            } else {
                return ApiResponse.fail(
                    0,
                    "empty response",
                )
            }
        } catch (caught) {
            const error = failedRequest(caught);
            console.warn(`Error fetching currencies from ${name}:`, error.message || caught);
            return ApiResponse.fail(
                statusOf(error),
                error.message || error.response?.data?.errorDescription || '',
            )
        }
    },
    /** The market caps of the coins on page `page` (from 1) of all of them, the biggest first: MARKET_PAGE_SIZE
     *  of them. (Only the first pages are asked for, of the ~15k coins with a market: a page with hardly any is
     *  a broken answer.) */
    async fetchMarketCaps(page: number): Promise<ApiResponse<MarketCaps>> {
        try {
            const response: AxiosResponse<{ id?: unknown; market_cap?: unknown }[]> = await axios.get(
                apiBaseUrl + apiPrefix + "/coins/markets",
                {...inTime(), params: {vs_currency: "usd", order: "market_cap_desc", per_page: MARKET_PAGE_SIZE, page}},
            );
            if (!Array.isArray(response.data)) return ApiResponse.fail(0, "broken answer");
            const caps: MarketCaps = {};
            response.data.forEach((c) => {
                if (typeof c?.id === "string" && typeof c.market_cap === "number" && c.market_cap > 0) caps[c.id] = c.market_cap;
            });
            if (Object.keys(caps).length < MARKET_PAGE_MIN) return ApiResponse.fail(0, "the page came back nearly empty");
            return ApiResponse.success(200, caps);
        } catch (caught) {
            const error = failedRequest(caught);
            console.warn(`Error fetching market caps from ${name}:`, error.message || caught);
            return ApiResponse.fail(statusOf(error), error.message || '');
        }
    },
    /** USD prices by coin id; a coin without one is left out of the answer. */
    async fetchUsdPricesById(ids: string[]): Promise<ApiResponse<{ [id: string]: number }>> {
        try {
            const response: AxiosResponse<{ [id: string]: { usd?: number } }> = await axios.get(
                apiBaseUrl + apiPrefix + "/simple/price",
                {...inTime(), params: {ids: ids.join(","), vs_currencies: "usd", precision: "full"}},
            );
            const prices: { [id: string]: number } = {};
            Object.entries(response.data || {}).forEach(([id, p]) => {
                if (typeof p?.usd === "number" && p.usd > 0) prices[id] = p.usd;
            });
            return ApiResponse.success(200, prices);
        } catch (caught) {
            const error = failedRequest(caught);
            console.warn(`Error fetching prices from ${name}:`, error.message || caught);
            return ApiResponse.fail(statusOf(error), error.message || '');
        }
    },
    /** The stocks, funds and commodities there are (see stocks). */
    async fetchStocks(): Promise<ApiResponse<Stock[]>> {
        try {
            const response: AxiosResponse<unknown> = await axios.get(apiBaseUrl + apiPrefix + "/rwas/list", inTime(LIST_MS));
            return ApiResponse.success(200, readStocks(response.data));
        } catch (caught) {
            const error = failedRequest(caught);
            console.warn(`Error fetching stocks from ${name}:`, error.message || caught);
            return ApiResponse.fail(statusOf(error), error.message || '');
        }
    },
    /** Their prices by id; one without a price is left out of the answer. */
    async fetchStockPrices(ids: string[]): Promise<ApiResponse<StockPrices>> {
        try {
            const prices: StockPrices = {};
            for (let i = 0; i < ids.length; i += STOCKS_PER_REQUEST) {
                const response: AxiosResponse<unknown> = await axios.get(apiBaseUrl + apiPrefix + "/rwas/markets", {
                    ...inTime(),
                    // (as many a page as are asked for: it gives 100 unless told)
                    params: {ids: ids.slice(i, i + STOCKS_PER_REQUEST).join(","), per_page: STOCKS_PER_REQUEST},
                });
                if (!Array.isArray(response.data)) return ApiResponse.fail(0, "broken answer");
                Object.assign(prices, readStockPrices(response.data));
            }
            return ApiResponse.success(200, prices);
        } catch (caught) {
            const error = failedRequest(caught);
            console.warn(`Error fetching stock prices from ${name}:`, error.message || caught);
            return ApiResponse.fail(statusOf(error), error.message || '');
        }
    },
    /** What 1 unit of each fiat currency is worth in USD, by its code ("EUR"); USD itself is 1. CoinGecko
     *  gives every rate against Bitcoin: that against USD over that against the currency. */
    async fetchFiatRates(): Promise<ApiResponse<FiatRates>> {
        try {
            const response: AxiosResponse<{ rates?: { [code: string]: { value?: number, type?: string } } }> =
                await axios.get(apiBaseUrl + apiPrefix + "/exchange_rates", inTime());
            const all = response.data?.rates ?? {};
            const usd = all.usd?.value;
            if (!(typeof usd === "number" && usd > 0 && isFinite(usd))) return ApiResponse.fail(0, "no USD rate");
            const rates: FiatRates = {};
            Object.entries(all).forEach(([code, r]) => {
                const value = r?.value;
                if (r?.type === "fiat" && typeof value === "number" && value > 0 && isFinite(value)) {
                    rates[code.toUpperCase()] = usd / value;
                }
            });
            rates.USD = 1;
            return ApiResponse.success(200, rates);
        } catch (caught) {
            const error = failedRequest(caught);
            console.warn(`Error fetching exchange rates from ${name}:`, error.message || caught);
            return ApiResponse.fail(statusOf(error), error.message || '');
        }
    },
    async fetchSubCurrencies(): Promise<ApiResponse<string[]>> {
        try {
            const urlVsCurrencies = apiBaseUrl + apiPrefix + "/simple/supported_vs_currencies";
            const response: AxiosResponse<string[]> = await axios.get(urlVsCurrencies, inTime());
            if (response.data?.length) {
                return ApiResponse.success(200, response.data,)
            } else {
                return ApiResponse.fail(
                    0,
                    "empty response",
                )
            }
        } catch (caught) {
            const error = failedRequest(caught);
            console.warn(`Error fetching currencies from ${name}:`, error.message || caught);
            return ApiResponse.fail(
                statusOf(error),
                error.message || error.response?.data?.errorDescription || '',
            )
        }
    },

}

export default apiClient;
