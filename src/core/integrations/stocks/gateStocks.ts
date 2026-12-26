// integrations/stocks/gateStocks.ts — Gate's contracts on stocks and funds: some 350, Vanguard's VOO among them, which the
// others have no price of to count on. Few of them are traded there, so the price is that of the paper each goes by: the
// average of several exchanges and of the paper's own market (0.03% from Binance's, 0.11% for 9 of 10, on 26.12.2026). All
// of them are asked for at once, so it isn't told which are held.
import axios, {AxiosResponse} from "axios";
import ApiResponse from "../../domain/ApiResponse";
import {inTime, LIST_MS} from "../answerTime";
import {failedAsk} from "./binanceStocks";
import type {StockPrices} from "./stocks";

const BASE = "https://api.gateio.ws/api/v4/futures/usdt";
const QUOTE = "_USDT";
/** What it calls so isn't the paper of this ticker in the US: BYD is the maker of cars, not Boyd Gaming; TFC is TFC
 *  Communication of Shenzhen, not Truist (as what the price is made of says: /index_constituents). */
const OTHER_PAPERS: ReadonlySet<string> = new Set(["BYD", "TFC"]);

const gateStocks = {
    /** What it has contracts on, named as Binance's are (see contractOf). 1.3 MB. */
    async fetchContracts(): Promise<ApiResponse<string[]>> {
        try {
            type Contract = { name?: unknown, contract_type?: unknown, status?: unknown, in_delisting?: unknown, is_pre_market?: unknown };
            const response: AxiosResponse<Contract[]> = await axios.get(BASE + "/contracts", inTime(LIST_MS));
            return ApiResponse.success(200, (Array.isArray(response.data) ? response.data : []).flatMap((c) => {
                // (a coin may have the ticker of a paper; a company that isn't on an exchange yet has no price to go by)
                if (c?.contract_type !== "stocks" || c.status !== "trading" || c.in_delisting || c.is_pre_market) return [];
                const name = typeof c.name === "string" && c.name.endsWith(QUOTE) ? c.name.slice(0, -QUOTE.length) : "";
                return name && !OTHER_PAPERS.has(name) ? ["stock:" + name] : [];
            }));
        } catch (caught) {
            return failedAsk("gate", "contracts on stocks", caught);
        }
    },
    /** The prices of the papers of `contracts`, by the contract. 0.5 MB. */
    async fetchPrices(contracts: string[]): Promise<ApiResponse<StockPrices>> {
        try {
            const response: AxiosResponse<{ contract?: unknown, index_price?: unknown, cur_time?: unknown }[]> =
                await axios.get(BASE + "/tickers", inTime(LIST_MS));
            if (!Array.isArray(response.data)) return ApiResponse.fail(0, "broken answer");
            const wanted = new Map(contracts.map((c) => [c.slice(c.indexOf(":") + 1) + QUOTE, c]));
            const prices: StockPrices = {};
            response.data.forEach((t) => {
                const contract = typeof t?.contract === "string" ? wanted.get(t.contract) : undefined;
                const usd = Number(t?.index_price);
                if (!contract || !(usd > 0) || !isFinite(usd)) return;
                prices[contract] = {usd, busy: true, at: typeof t.cur_time === "number" ? t.cur_time : 0};
            });
            return ApiResponse.success(200, prices);
        } catch (caught) {
            return failedAsk("gate", "prices of stocks", caught);
        }
    },
};

export default gateStocks;
