// integrations/stocks/binanceStocks.ts — Binance's contracts on stocks and funds, for the price of the paper itself they go
// by (its index price). All of them are asked for at once, so it isn't told which are held.
import axios, {AxiosResponse} from "axios";
import ApiResponse from "../../domain/ApiResponse";
import {inTime, LIST_MS} from "../answerTime";
import {failedRequest, statusOf} from "../../utils/errorKind";
import type {Stock, StockPrices} from "./stocks";

const BASE = "https://fapi.binance.com/fapi/v1";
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

function failed<T>(what: string, caught: unknown): ApiResponse<T> {
    const error = failedRequest(caught);
    console.warn(`Error fetching ${what} from binance:`, error.message || caught);
    return ApiResponse.fail<T>(statusOf(error), error.message || '');
}

const binanceStocks = {
    /** What it has contracts on (see contractOf). */
    async fetchContracts(): Promise<ApiResponse<string[]>> {
        try {
            type Contract = { baseAsset?: unknown, quoteAsset?: unknown, underlyingType?: string, status?: unknown };
            const response: AxiosResponse<{ symbols?: Contract[] }> = await axios.get(BASE + "/exchangeInfo", inTime(LIST_MS));
            const symbols = response.data?.symbols;
            return ApiResponse.success(200, (Array.isArray(symbols) ? symbols : []).flatMap((s) =>
                (s && ON[s.underlyingType ?? ""] && s.quoteAsset === QUOTE && s.status === "TRADING" && typeof s.baseAsset === "string"
                    ? [ON[s.underlyingType ?? ""] + ":" + s.baseAsset] : [])));
        } catch (caught) {
            return failed("contracts on stocks", caught);
        }
    },
    /** The prices of the papers of `contracts`, by the contract. */
    async fetchPrices(contracts: string[]): Promise<ApiResponse<StockPrices>> {
        try {
            const response: AxiosResponse<{ symbol?: unknown, indexPrice?: unknown, time?: unknown }[]> =
                await axios.get(BASE + "/premiumIndex", inTime());
            if (!Array.isArray(response.data)) return ApiResponse.fail(0, "broken answer");
            const wanted = new Map(contracts.map((c) => [c.slice(c.indexOf(":") + 1) + QUOTE, c]));
            const prices: StockPrices = {};
            response.data.forEach((p) => {
                const contract = typeof p?.symbol === "string" ? wanted.get(p.symbol) : undefined;
                if (!contract) return;
                const usd = Number(p.indexPrice);
                if (!(usd > 0) || !isFinite(usd)) return;
                prices[contract] = {usd, busy: true, at: typeof p.time === "number" ? p.time : 0};
            });
            return ApiResponse.success(200, prices);
        } catch (caught) {
            return failed("prices of stocks", caught);
        }
    },
};

export default binanceStocks;
