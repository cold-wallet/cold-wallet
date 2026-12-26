// integrations/stocks/binanceStocks.ts — Binance's contracts on stocks and funds: what one is traded for is what its paper is
// worth (0.02% from the price of the paper it goes by, 0.2% at most, on 26.12.2026). All of them are asked for at once, so
// it isn't told which are held.
import axios, {AxiosResponse} from "axios";
import ApiResponse from "../../domain/ApiResponse";
import {inTime, LIST_MS} from "../answerTime";
import {failedRequest, statusOf} from "../../utils/errorKind";
import type {Stock, StockPrices} from "./stocks";

const BASE = "https://fapi.binance.com/fapi";
const QUOTE = "USDT";
/** Binance says itself what a contract is on. By the ticker alone AT&T, "T", would be a coin's (33 papers share theirs with
 *  one), and Kanzhun, "BZ", crude oil: so what it is on goes into its name here ("stock:AAPL", "commodity:XAU"). */
const ON: Record<string, string> = {EQUITY: "stock", COMMODITY: "commodity"};

/** The contract on a paper: "BRK.B" is BRKB. Null: a paper of another exchange ("IB01.L"), which it has none on. */
export function contractOf({ticker, type}: Pick<Stock, 'ticker' | 'type'>): string | null {
    const name = ticker.replace(/[.-]([A-C])$/, "$1");
    // (funds are among the stocks)
    return /^[A-Z0-9]+$/.test(name) ? (type === "commodity" ? ON.COMMODITY : ON.EQUITY) + ":" + name : null;
}

export function failedAsk<T>(source: string, what: string, caught: unknown): ApiResponse<T> {
    const error = failedRequest(caught);
    console.warn(`Error fetching ${what} from ${source}:`, error.message || caught);
    return ApiResponse.fail<T>(statusOf(error), error.message || '');
}

const binanceStocks = {
    /** What it has contracts on (see contractOf). */
    async fetchContracts(): Promise<ApiResponse<string[]>> {
        try {
            type Contract = { baseAsset?: unknown, quoteAsset?: unknown, underlyingType?: string, status?: unknown };
            const response: AxiosResponse<{ symbols?: Contract[] }> = await axios.get(BASE + "/v1/exchangeInfo", inTime(LIST_MS));
            const symbols = response.data?.symbols;
            return ApiResponse.success(200, (Array.isArray(symbols) ? symbols : []).flatMap((s) =>
                (s && ON[s.underlyingType ?? ""] && s.quoteAsset === QUOTE && s.status === "TRADING" && typeof s.baseAsset === "string"
                    ? [ON[s.underlyingType ?? ""] + ":" + s.baseAsset] : [])));
        } catch (caught) {
            return failedAsk("binance", "contracts on stocks", caught);
        }
    },
    /** The prices of the papers of `contracts`, by the contract. */
    async fetchPrices(contracts: string[]): Promise<ApiResponse<StockPrices>> {
        try {
            // (with the time of the last trade, and without the contracts that have stopped: /premiumIndex goes on giving
            // those, a price that no longer changes and the time of its answer)
            const response: AxiosResponse<{ symbol?: unknown, price?: unknown, time?: unknown }[]> =
                await axios.get(BASE + "/v2/ticker/price", inTime());
            if (!Array.isArray(response.data)) return ApiResponse.fail(0, "broken answer");
            const wanted = new Map(contracts.map((c) => [c.slice(c.indexOf(":") + 1) + QUOTE, c]));
            const prices: StockPrices = {};
            response.data.forEach((p) => {
                const contract = typeof p?.symbol === "string" ? wanted.get(p.symbol) : undefined;
                if (!contract) return;
                const usd = Number(p.price);
                if (!(usd > 0) || !isFinite(usd)) return;
                prices[contract] = {usd, busy: true, at: typeof p.time === "number" ? p.time : 0};
            });
            return ApiResponse.success(200, prices);
        } catch (caught) {
            return failedAsk("binance", "prices of stocks", caught);
        }
    },
};

export default binanceStocks;
