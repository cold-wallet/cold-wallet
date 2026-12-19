import ApiResponse from "../../domain/ApiResponse";
import axios, {AxiosResponse} from "axios";
import {inTime, LIST_MS} from "../answerTime";
import CoinGeckoCurrencyResponse from "./CoinGeckoCurrencyResponse";
import CoinGeckoPriceResponse from "./CoinGeckoPriceResponse";
import {isKeptPlatform} from "./platforms";
import {buildTokenIndex, CoinGeckoTokenIndex} from "./tokenIndex";
import {coinsBySymbol} from "./coinChoice";

/** USD for 1 unit of a fiat currency, by its code ("EUR"). */
export interface FiatRates {
    [code: string]: number;
}

/** The coin directory (one coin per symbol) and the contracts of the coins it leaves out. */
export interface CoinGeckoDirectory {
    currencies: { [symbol: string]: CoinGeckoCurrencyResponse };
    tokens: CoinGeckoTokenIndex;
}

/** Market caps in USD, by coin id: of the biggest coins (see fetchMarketCaps). */
export type MarketCaps = { [id: string]: number };
/** How many coins a page of market caps has. */
export const MARKET_PAGE_SIZE = 250;

const name = "coingecko"
const apiBaseUrl = "https://api.coingecko.com"
const apiPrefix = "/api/v3"

// CoinGecko's /coins/list has thousands of symbol collisions (dozens of coins share "ETH",
// "BTC", …) and is NOT ordered by anything useful, so a positional tiebreak picks a random
// impostor (e.g. "the-ticker-is-eth" / "osmosis-allbtc"). Pin the canonical CoinGecko id for
// the symbols that matter; these win over whatever the generic merge picked. Verified against
// the live /coins/list. Anything not listed is the coin of the symbol worth the most (see
// coinChoice), or the first of the list where none of them has a market cap known.
const CANONICAL_IDS: { [symbol: string]: string } = {
    BTC: "bitcoin", ETH: "ethereum", USDT: "tether", BNB: "binancecoin", SOL: "solana",
    USDC: "usd-coin", XRP: "ripple", DOGE: "dogecoin", ADA: "cardano", TRX: "tron",
    AVAX: "avalanche-2", SHIB: "shiba-inu", LINK: "chainlink", DOT: "polkadot", BCH: "bitcoin-cash",
    LTC: "litecoin", NEAR: "near", MATIC: "matic-network", POL: "polygon-ecosystem-token", UNI: "uniswap",
    ICP: "internet-computer", APT: "aptos", XLM: "stellar", ETC: "ethereum-classic", ATOM: "cosmos",
    FIL: "filecoin", HBAR: "hedera-hashgraph", CRO: "crypto-com-chain", ARB: "arbitrum", OP: "optimism",
    VET: "vechain", MKR: "maker", INJ: "injective-protocol", AAVE: "aave", GRT: "the-graph",
    STX: "blockstack", RENDER: "render-token", RNDR: "render-token", IMX: "immutable-x", SUI: "sui",
    SEI: "sei-network", TIA: "celestia", TON: "the-open-network", WBTC: "wrapped-bitcoin", DAI: "dai",
    LDO: "lido-dao", FTM: "fantom", ALGO: "algorand", QNT: "quant-network", FLOW: "flow",
    SAND: "the-sandbox", MANA: "decentraland", AXS: "axie-infinity", XTZ: "tezos", EOS: "eos",
    RUNE: "thorchain", PEPE: "pepe", WIF: "dogwifcoin", BONK: "bonk", FLOKI: "floki",
    JUP: "jupiter-exchange-solana", ENA: "ethena", ONDO: "ondo-finance", KAS: "kaspa", TWT: "trust-wallet-token",
    GALA: "gala", CHZ: "chiliz", SNX: "havven", CRV: "curve-dao-token", FET: "fetch-ai",
    EGLD: "elrond-erd-2", THETA: "theta-token", KAVA: "kava", BUSD: "binance-usd", TUSD: "true-usd",
    FDUSD: "first-digital-usd", USDD: "usdd", WETH: "weth", WSTETH: "wrapped-steth", STETH: "staked-ether",
};

const apiClient = {
    async fetchPrices(
        currencies: { [index: string]: CoinGeckoCurrencyResponse },
        subCurrencies: string[],
    ): Promise<ApiResponse<CoinGeckoPriceResponse | any>> {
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
        } catch (error: any) {
            console.warn(`Error fetching prices from ${name}:`, error.message || error);
            return ApiResponse.fail(
                error?.response?.status,
                error.message || error.response?.data?.errorDescription,
            )
        }
    },
    /** The directory; each symbol's coin the one of `caps` worth the most (see coinChoice: none known, the first
     *  of the list). */
    async fetchCurrencies(caps?: MarketCaps | null): Promise<ApiResponse<CoinGeckoDirectory | any>> {
        try {
            // include_platform gives per-chain contract addresses, used to drive the MetaMask
            // token scan (covers tokens the small Uniswap list omits, e.g. XAUT/Tether Gold).
            const url = apiBaseUrl + apiPrefix + "/coins/list";
            const response: AxiosResponse<CoinGeckoCurrencyResponse[]> = await axios.get(url, {
                ...inTime(LIST_MS),
                params: {include_platform: true},
            });
            if (response.data?.length) {
                const list = response.data;
                const byId = list.reduce((m: { [id: string]: CoinGeckoCurrencyResponse }, c) => {
                    m[c.id] = c;
                    return m;
                }, {});
                // Keep only the platforms whose addresses are read (the EVM chains searched, Tron, TON; drop
                // Solana/Sui/… and testnets) so the persisted map stays ~1.6MB instead of ~2.1MB, and copy to a
                // fresh object so we never mutate the raw response.
                const trim = (c: CoinGeckoCurrencyResponse): CoinGeckoCurrencyResponse => {
                    const platforms: { [p: string]: string } = {};
                    if (c.platforms) Object.entries(c.platforms).forEach(([p, addr]) => {
                        if (isKeptPlatform(p) && addr) platforms[p] = addr;
                    });
                    return {id: c.id, symbol: c.symbol, name: c.name,
                        ...(Object.keys(platforms).length ? {platforms} : {})};
                };
                // each symbol's coin: the one worth the most (see coinChoice) …
                const currencies = Object.fromEntries(Object.entries(coinsBySymbol(list, new Map(Object.entries(caps ?? {}))))
                    .map(([symbol, coin]) => [symbol, trim(coin)]));
                // … then force the canonical coin for well-known symbols, so e.g. ETH is
                // always Ethereum and BTC always Bitcoin regardless of impostor entries.
                Object.entries(CANONICAL_IDS).forEach(([symbol, id]) => {
                    if (byId[id]) currencies[symbol] = trim(byId[id]);
                });
                const directory: CoinGeckoDirectory = {currencies, tokens: buildTokenIndex(list, currencies)};
                return ApiResponse.success(200, directory)
            } else {
                return ApiResponse.fail(
                    0,
                    "empty response",
                )
            }
        } catch (error: any) {
            console.warn(`Error fetching currencies from ${name}:`, error.message || error);
            return ApiResponse.fail(
                error?.response?.status,
                error.message || error.response?.data?.errorDescription,
            )
        }
    },
    /** The market caps of the coins on page `page` (from 1) of all of them, the biggest first: MARKET_PAGE_SIZE
     *  of them (fewer: the last page). */
    async fetchMarketCaps(page: number): Promise<ApiResponse<MarketCaps | any>> {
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
            return ApiResponse.success(200, caps);
        } catch (error: any) {
            console.warn(`Error fetching market caps from ${name}:`, error.message || error);
            return ApiResponse.fail(error?.response?.status, error.message);
        }
    },
    /** USD prices by coin id; a coin without one is left out of the answer. */
    async fetchUsdPricesById(ids: string[]): Promise<ApiResponse<{ [id: string]: number } | any>> {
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
        } catch (error: any) {
            console.warn(`Error fetching prices from ${name}:`, error.message || error);
            return ApiResponse.fail(error?.response?.status, error.message);
        }
    },
    /** What 1 unit of each fiat currency is worth in USD, by its code ("EUR"); USD itself is 1. CoinGecko
     *  gives every rate against Bitcoin: that against USD over that against the currency. */
    async fetchFiatRates(): Promise<ApiResponse<FiatRates | any>> {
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
        } catch (error: any) {
            console.warn(`Error fetching exchange rates from ${name}:`, error.message || error);
            return ApiResponse.fail(error?.response?.status, error.message);
        }
    },
    async fetchSubCurrencies(): Promise<ApiResponse<string[] | any>> {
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
        } catch (error: any) {
            console.warn(`Error fetching currencies from ${name}:`, error.message || error);
            return ApiResponse.fail(
                error?.response?.status,
                error.message || error.response?.data?.errorDescription,
            )
        }
    },

}

export default apiClient;
