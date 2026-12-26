// integrations/stocks/useStocksLoader.ts — the prices of the stocks and funds held (see stocks), and the list of those there
// are. Nothing is asked for while none is held and none is looked for.
import {useCallback, useMemo, useRef} from "react";
import StorageFactory from "../../domain/StorageFactory";
import coinGecko from "../coingecko/apiClient";
import {coinGeckoFailed, coinGeckoTurn} from "../coingecko/gate";
import binanceStocks, {contractOf} from "./binanceStocks";
import {bestPrice, type Stock, type StockPrices} from "./stocks";
import useHeldPrices from "./useHeldPrices";

export const COINGECKO_RETRY_MS = [60_000, 5 * 60_000, 10 * 60_000];
/** (where it turns the device's address away, as in the US, it goes on doing so) */
export const BINANCE_RETRY_MS = [60_000, 10 * 60_000, 60 * 60_000];
export const LISTS_TTL_MS = 7 * 24 * 3_600_000;
/** fewer than this is a broken answer, not the list (it has some 1,900) */
const STOCKS_MIN = 500;
/** (some 220) */
const CONTRACTS_MIN = 50;

const isYoung = (at: number) => { const age = Date.now() - at; return age >= 0 && age < LISTS_TTL_MS; };

export default function useStocksLoader(
    storageFactory: StorageFactory,
    /** the stocks and funds held */
    held: Pick<Stock, 'id' | 'ticker' | 'type'>[],
    /** false while the wallet is locked */
    active = true,
    /** where the wallet's own values are kept, encrypted (see WalletValues) */
    walletStorage: StorageFactory = storageFactory,
    walletStorageRead = true,
) {
    const [stocks, setStocks] = storageFactory.createStorageNullable<Stock[]>("coinGeckoStocks");
    const [stocksAt, setStocksAt] = storageFactory.createStorage<number>("coinGeckoStocksAt", () => 0);
    const [contracts, setContracts] = storageFactory.createStorageNullable<string[]>("binanceStockContracts");
    const [contractsAt, setContractsAt] = storageFactory.createStorage<number>("binanceStockContractsAt", () => 0);
    const wallet = {storage: walletStorage, read: walletStorageRead};

    // CoinGecko counts all requests to it together: these go in turn with the coins' prices (see gate)
    const fromCoinGecko = useHeldPrices({
        key: "coinGeckoStockPrices", held: held.map((s) => s.id), active, wallet, retryMs: COINGECKO_RETRY_MS,
        ask: async (ids, stillWanted) => {
            if (!await coinGeckoTurn() || !stillWanted()) return 'later';
            const response = await coinGecko.fetchStockPrices(ids);
            if (response.success && response.result) return response.result;
            coinGeckoFailed();
            return null;
        },
    });

    const fromBinance = useHeldPrices({
        key: "binanceStockPrices", held: held.flatMap((s) => contractOf(s) ?? []), active, wallet, retryMs: BINANCE_RETRY_MS,
        ask: async (names) => {
            let known = contracts;
            if (!known?.length || !isYoung(contractsAt)) {
                const list = await binanceStocks.fetchContracts();
                if (list.success && list.result && list.result.length >= CONTRACTS_MIN) {
                    known = list.result;
                    setContracts(known);
                    setContractsAt(Date.now());
                } else if (!known?.length) return null;
            }
            const has = names.filter((name) => known?.includes(name));
            if (!has.length) return {};
            const response = await binanceStocks.fetchPrices(has);
            return response.success && response.result ? response.result : null;
        },
    });

    const heldKey = held.map((s) => `${s.id} ${s.type} ${s.ticker}`).sort().join('\n');
    /** by CoinGecko's id */
    const stockPrices = useMemo(() => {
        const prices: StockPrices = {};
        held.forEach((s) => {
            const best = bestPrice(fromCoinGecko.prices[s.id], fromBinance.prices[contractOf(s) ?? '']);
            if (best) prices[s.id] = best;
        });
        return prices;
        // (the same holdings may come in a new list)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [heldKey, fromCoinGecko.prices, fromBinance.prices]);

    type Paper = Pick<Stock, 'id' | 'ticker' | 'type'>;
    /** when a price of it last came on this visit, from either; 0: none has */
    const stockCame = useCallback((s: Paper): number =>
        Math.max(fromCoinGecko.cameAt[s.id] ?? 0, fromBinance.cameAt[contractOf(s) ?? ''] ?? 0),
        [fromCoinGecko.cameAt, fromBinance.cameAt]);
    /** Both were asked about it: 'tried', whatever came of it; 'answered', CoinGecko said (Binance, which has few of them
     *  and turns some countries away, isn't waited for once it failed). */
    const stockAsked = (s: Paper, how: 'tried' | 'answered'): boolean => {
        const contract = contractOf(s);
        const said = fromCoinGecko.asked[s.id];
        return (how === 'tried' ? !!said : said === 'answered') && (!contract || !!fromBinance.asked[contract]);
    };
    const refreshStockPrices = () => Promise.all([fromCoinGecko.refresh(), fromBinance.refresh()]);

    // The list, for the search: asked for once it is needed, at most weekly.
    const listOnItsWay = useRef<Promise<boolean> | null>(null);
    /** @returns whether there is a list to search: the one saved serves while a new one can't be had */
    const loadStocks = (): Promise<boolean> => {
        const have = !!stocks?.length;
        if (have && isYoung(stocksAt)) return Promise.resolve(true);
        listOnItsWay.current ??= (async () => {
            if (!await coinGeckoTurn()) return have;
            const response = await coinGecko.fetchStocks();
            if (!response.success) coinGeckoFailed();
            if (!response.success || !response.result || response.result.length < STOCKS_MIN) return have;
            setStocks(response.result);
            setStocksAt(Date.now());
            return true;
        })().finally(() => { listOnItsWay.current = null; });
        return listOnItsWay.current;
    };

    return {stocks, loadStocks, stockPrices, stockCame, stockAsked, refreshStockPrices};
}
