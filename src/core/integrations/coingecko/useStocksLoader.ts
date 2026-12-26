// integrations/coingecko/useStocksLoader.ts — the prices of the stocks and funds held (see stocks), and the list of those
// there are. Nothing is asked for while none is held and none is looked for.
import {useEffect, useMemo, useRef, useState} from "react";
import useInterval from "../../utils/useInterval";
import StorageFactory from "../../domain/StorageFactory";
import apiClient from "./apiClient";
import {coinGeckoFailed, coinGeckoTurn} from "./gate";
import type {Stock, StockPrices} from "./stocks";

/** The coins' prices go every half minute, and CoinGecko counts all requests together: these change slower, and go in
 *  turn with the rest (see gate). */
export const STOCK_PRICES_MS = 5 * 60_000;
/** after a failed request, one after another */
export const STOCK_PRICES_RETRY_MS = [60_000, 5 * 60_000, 10 * 60_000];
const TICK_MS = 15_000;
/** the holdings of a wallet come one after another as it opens: asked for once they have settled */
const SETTLE_MS = 500;
export const STOCKS_TTL_MS = 7 * 24 * 3_600_000;
/** fewer than this is a broken answer, not the list (it has some 1,900) */
const STOCKS_MIN = 500;

export default function useStocksLoader(
    storageFactory: StorageFactory,
    /** CoinGecko's ids of the stocks and funds held */
    needed: string[],
    /** false while the wallet is locked */
    active = true,
    /** where the wallet's own values are kept, encrypted: the prices saved name what it holds */
    walletStorage: StorageFactory = storageFactory,
    /** what is saved there has been read (nothing is saved over it before that) */
    walletStorageRead = true,
) {
    const [stocks, setStocks] = storageFactory.createStorageNullable<Stock[]>("coinGeckoStocks");
    const [stocksAt, setStocksAt] = storageFactory.createStorage<number>("coinGeckoStocksAt", () => 0);
    const [savedPrices, savePrices] = walletStorage.createStorage<StockPrices>("coinGeckoStockPrices", () => ({}));
    // those that came on this visit, over the saved ones
    const [visitPrices, setVisitPrices] = useState<StockPrices>({});
    const stockPrices = useMemo(() => ({...savedPrices, ...visitPrices}), [savedPrices, visitPrices]);

    // (the latest, for an answer that comes after a later render)
    const now = useRef({needed, active, walletStorageRead, stockPrices, savePrices});
    now.current = {needed, active, walletStorageRead, stockPrices, savePrices};
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);

    /** when CoinGecko last answered about each, with a price or without */
    const answeredAt = useRef(new Map<string, number>());
    const notBefore = useRef(0);
    const failures = useRef(0);
    const busy = useRef(false);
    /** (a time "in the future", the device's clock put back since, counts as long ago) */
    const isDue = (id: string) => {
        const age = Date.now() - (answeredAt.current.get(id) ?? 0);
        return age < 0 || age >= STOCK_PRICES_MS;
    };
    const wanted = () => now.current.active && mounted.current && now.current.needed.some(isDue);

    async function loadPrices(): Promise<void> {
        if (busy.current || !wanted() || Date.now() < notBefore.current) return;
        busy.current = true;
        try {
            // (CoinGecko asked to wait, or locked meanwhile: with a later tick)
            if (!await coinGeckoTurn() || !wanted()) return;
            const ids = [...new Set(now.current.needed)].sort();
            const response = await apiClient.fetchStockPrices(ids);
            if (!mounted.current) return;
            if (!response.success || !response.result) {
                coinGeckoFailed();
                notBefore.current = Date.now() + STOCK_PRICES_RETRY_MS[Math.min(failures.current, STOCK_PRICES_RETRY_MS.length - 1)];
                failures.current += 1;
                return;
            }
            failures.current = 0;
            ids.forEach((id) => answeredAt.current.set(id, Date.now()));
            // (one it now leaves out keeps the price it had, with its time: by that it is no longer relied on)
            const all = {...now.current.stockPrices, ...response.result};
            setVisitPrices((was) => ({...was, ...response.result}));
            if (now.current.walletStorageRead) {
                now.current.savePrices(Object.fromEntries(now.current.needed.filter((id) => all[id]).map((id) => [id, all[id]])));
            }
        } finally {
            busy.current = false;
        }
        // (one added while the request was on its way)
        if (wanted()) void loadPrices();
    }
    const load = useRef(loadPrices);
    load.current = loadPrices;

    const neededKey = [...needed].sort().join(',');
    useEffect(() => {
        if (!active || !neededKey) return;
        const t = setTimeout(() => void load.current(), SETTLE_MS);
        return () => clearTimeout(t);
    }, [active, neededKey]);
    useInterval(() => void load.current(), active && neededKey ? TICK_MS : null);

    // The list, for the search: asked for once it is needed, at most weekly.
    const listOnItsWay = useRef<Promise<boolean> | null>(null);
    /** @returns whether there is a list to search: the one saved serves while a new one can't be had */
    const loadStocks = (): Promise<boolean> => {
        const have = !!stocks?.length;
        const age = Date.now() - stocksAt;
        if (have && age >= 0 && age < STOCKS_TTL_MS) return Promise.resolve(true);
        listOnItsWay.current ??= (async () => {
            if (!await coinGeckoTurn()) return have;
            const response = await apiClient.fetchStocks();
            if (!response.success) coinGeckoFailed();
            if (!response.success || !response.result || response.result.length < STOCKS_MIN) return have;
            setStocks(response.result);
            setStocksAt(Date.now());
            return true;
        })().finally(() => { listOnItsWay.current = null; });
        return listOnItsWay.current;
    };

    return {stocks, loadStocks, stockPrices};
}
