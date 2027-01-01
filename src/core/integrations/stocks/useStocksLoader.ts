// integrations/stocks/useStocksLoader.ts — the prices of the stocks and funds held (see stocks), and the list of those there
// are. Nothing is asked for while none is held and none is looked for.
import {useCallback, useMemo, useRef} from "react";
import StorageFactory from "../../domain/StorageFactory";
import coinGecko from "../coingecko/apiClient";
import {coinGeckoFailed, coinGeckoTurn} from "../coingecko/gate";
import binanceStocks, {contractOf} from "./binanceStocks";
import gateStocks from "./gateStocks";
import {bestOfThree, bestPrice, isReliable, type Stock, type StockPrices} from "./stocks";
import useContracts, {isYoung} from "./useContracts";
import useHeldPrices, {STOCK_PRICES_MS} from "./useHeldPrices";
import {RETRY_DELAYS_MS} from "../../refresh/refreshState";

/** as often as a coin's price (all of them in one answer, 11 KB) */
export const BINANCE_PRICES_MS = 15_000;
export const COINGECKO_RETRY_MS = [60_000, 5 * 60_000, 10 * 60_000];
/** (where it turns the device's address away, as in the US, it goes on doing so) */
export const BINANCE_RETRY_MS = [60_000, 10 * 60_000, 60 * 60_000];
/** fewer than this is a broken answer, not the list (it has some 1,900) */
const STOCKS_MIN = 500;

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
    const binanceContracts = useContracts(storageFactory, "binanceStockContracts", () => binanceStocks.fetchContracts());
    const gateContracts = useContracts(storageFactory, "gateStockContracts", () => gateStocks.fetchContracts());
    const wallet = {storage: walletStorage, read: walletStorageRead};

    // CoinGecko counts all requests to it together: these go in turn with the coins' prices (see gate)
    const fromCoinGecko = useHeldPrices({
        key: "coinGeckoStockPrices", held: held.map((s) => s.id), active, wallet, everyMs: STOCK_PRICES_MS, retryMs: COINGECKO_RETRY_MS,
        ask: async (ids, stillWanted) => {
            if (!await coinGeckoTurn() || !stillWanted()) return 'later';
            const response = await coinGecko.fetchStockPrices(ids);
            if (response.success && response.result) return response.result;
            coinGeckoFailed();
            return null;
        },
    });

    /** on this visit: then it doesn't turn the device away, and a failure is a lost connection (asked again as for coins) */
    const binanceAnswered = useRef(false);
    const fromBinance = useHeldPrices({
        key: "binanceStockPrices", held: held.flatMap((s) => contractOf(s) ?? []), active, wallet, everyMs: BINANCE_PRICES_MS,
        retryMs: binanceAnswered.current ? RETRY_DELAYS_MS : BINANCE_RETRY_MS,
        // (at once: it answers first, and the market-data screen waits for it. CoinGecko is asked about the coins before)
        settleMs: 0,
        ask: async (names) => {
            const known = await binanceContracts();
            if (!known) return null;
            const has = names.filter((name) => known.includes(name));
            if (!has.length) return {};
            const response = await binanceStocks.fetchPrices(has);
            if (!response.success || !response.result) return null;
            binanceAnswered.current = true;
            return response.result;
        },
    });

    type Paper = Pick<Stock, 'id' | 'ticker' | 'type'>;
    /** the two were asked about it, whatever came of it */
    const bothAsked = (s: Paper) => { const c = contractOf(s); return !!fromCoinGecko.asked[s.id] && (!c || !!fromBinance.asked[c]); };
    /** one of the two has a price of it to count on */
    const bothSuffice = (s: Paper) => {
        const price = bestPrice(fromCoinGecko.prices[s.id], fromBinance.prices[contractOf(s) ?? '']);
        return !!price && isReliable(price);
    };
    /** Gate is asked only about what neither gave a price to count on of: its answer is half a megabyte */
    const forGate = held.flatMap((s) => {
        const contract = contractOf(s);
        return contract && bothAsked(s) && !bothSuffice(s) ? [contract] : [];
    });
    const fromGate = useHeldPrices({
        key: "gateStockPrices", held: forGate, active, wallet, everyMs: STOCK_PRICES_MS, retryMs: COINGECKO_RETRY_MS,
        ask: async (names) => {
            const known = await gateContracts();
            if (!known) return null;
            const has = names.filter((name) => known.includes(name));
            if (!has.length) return {};
            const response = await gateStocks.fetchPrices(has);
            return response.success && response.result ? response.result : null;
        },
    });

    /** a price to count on may come from Gate any moment: what there is meanwhile isn't one to record */
    const gateToCome = (s: Paper): boolean => {
        const contract = contractOf(s);
        return !!contract && !bothSuffice(s) && !(bothAsked(s) && fromGate.asked[contract]);
    };
    const toComeKey = held.filter(gateToCome).map((s) => s.id).sort().join('\n');

    const heldKey = held.map((s) => `${s.id} ${s.type} ${s.ticker}`).sort().join('\n');
    /** by CoinGecko's id */
    const stockPrices = useMemo(() => {
        const prices: StockPrices = {};
        held.forEach((s) => {
            const contract = contractOf(s) ?? '';
            const best = bestOfThree(fromCoinGecko.prices[s.id], fromBinance.prices[contract], fromGate.prices[contract],
                Date.now(), gateToCome(s));
            if (best) prices[s.id] = best;
        });
        return prices;
        // (the same holdings may come in a new list)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [heldKey, fromCoinGecko.prices, fromBinance.prices, fromGate.prices, toComeKey]);

    /** when a price of it last came on this visit, from any of them; 0: none has */
    const stockCame = useCallback((s: Paper): number => {
        const contract = contractOf(s) ?? '';
        return Math.max(fromCoinGecko.cameAt[s.id] ?? 0, fromBinance.cameAt[contract] ?? 0, fromGate.cameAt[contract] ?? 0);
    }, [fromCoinGecko.cameAt, fromBinance.cameAt, fromGate.cameAt]);
    /** All that are to be were asked about it: 'tried', whatever came of it; 'answered', CoinGecko said (Binance and Gate,
     *  which have few of them and turn some countries away, aren't waited for once they failed). */
    const stockAsked = (s: Paper, how: 'tried' | 'answered'): boolean => {
        const contract = contractOf(s);
        return bothAsked(s) && (how === 'tried' || fromCoinGecko.asked[s.id] === 'answered')
            && (!contract || !forGate.includes(contract) || !!fromGate.asked[contract]);
    };
    /** Its first price may come any moment: it is worth holding the market-data screen for. Not where a source has answered
     *  this wallet on an earlier visit (what it has no price of then would hold up every opening), nor while CoinGecko has to
     *  be left alone and Binance was asked. */
    const firstPriceComing = (s: Paper): boolean => {
        if (fromCoinGecko.answeredEarlier || fromBinance.answeredEarlier || stockAsked(s, 'tried')) return false;
        const contract = contractOf(s);
        return !fromCoinGecko.heldBack || (!!contract && !fromBinance.asked[contract]);
    };
    const refreshStockPrices = () => Promise.all([fromCoinGecko.refresh(), fromBinance.refresh(), fromGate.refresh()]);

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

    return {stocks, loadStocks, stockPrices, stockCame, stockAsked, gateToCome, firstPriceComing, refreshStockPrices};
}
