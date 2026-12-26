// components/coldWallet/useWalletHistory.ts — the open wallet's balance history: recorded as it goes (see
// useBalanceHistory), read for the dashboard, a point deleted from the History view; a made-up one in the demo.
import {type Dispatch, type SetStateAction, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type AssetDTO from '../../domain/AssetDTO';
import type {HistoryStore} from '../../domain/HistoryStore';
import type {AssetKind} from '../../domain/currencyKind';
import type UserData from '../../domain/UserData';
import type {ServerTime} from '../../history/historyClock';
import useBalanceHistory from '../../history/useBalanceHistory';
import useStoredHistory, { UNREADABLE } from '../../history/useStoredHistory';
import {demoHistory} from '../../utils/DemoAssetsGenerator/demoHistory';
import {justLanded, lastKnownPrices, LATELY_MS, loadedLately, rateCurrencies, takeSnapshot} from '../../history/snapshot';
import {historySources, scopeHolds} from '../../history/historySources';
import {type BalanceHistory, emptyHistory} from '../../history/balanceHistory';
import PriceService from '../../services/PriceService';
import type {RefreshTracker} from '../../refresh/useRefreshTracker';
import type useBinanceLoader from '../../integrations/binance/useBinanceLoader';
import type useOkxLoader from '../../integrations/okx/useOkxLoader';
import type useMonobankLoader from '../../integrations/monobank/useMonobankLoader';
import type useCcxtLoader from '../../integrations/ccxt/useCcxtLoader';
import type useCoinGeckoLoader from '../../integrations/coingecko/useCoinGeckoLoader';
import type useHeldStocks from './useHeldStocks';
import type {PriceSources} from './usePrices';

/** the history of a wallet that keeps none on this device */
const NO_HISTORY = emptyHistory();

export default function useWalletHistory({
    serverTime, historyStore, keysWanted, historyKey, newHistoryKey, setNewHistoryKey, isDemoMode, userData,
    open, since, refreshTracker, allAssets, heldCoins, addressSources, priceService, pricePending, syncing, ...s
}: Pick<ReturnType<typeof useBinanceLoader>, 'binanceUserData' | 'binancePrices'>
    & Pick<ReturnType<typeof useOkxLoader>, 'okxUserData' | 'okxPrices'>
    & Pick<ReturnType<typeof useMonobankLoader>, 'monobankRates' | 'monobankCurrencies'>
    & Pick<ReturnType<typeof useCcxtLoader>, 'ccxtUserData'>
    & Pick<ReturnType<typeof useCoinGeckoLoader>, 'coinGeckoMayHavePrice' | 'coinGeckoPricesSince'>
    & Pick<ReturnType<typeof useHeldStocks>, 'stockMayHavePrice' | 'stockPricesSince'>
    & Pick<PriceSources, 'savedCoinGeckoRates'>
    & {
    /** a server's time, for the history's points (see historyClock); none in the demo */
    serverTime: (() => Promise<ServerTime | null>) | undefined,
    /** where the history is kept; none in the demo */
    historyStore: HistoryStore | undefined,
    /** a wallet of the user's own is open (see useWalletStores) */
    keysWanted: boolean,
    /** the wallet's history key, and one made on this visit (see useWalletStores) */
    historyKey: string | null,
    newHistoryKey: string | null,
    setNewHistoryKey: Dispatch<SetStateAction<string | null>>,
    isDemoMode: boolean,
    userData: UserData,
    /** the wallet is open and its balances may load */
    open: boolean,
    /** changes when its balances start loading anew (see useWalletOpenings) */
    since: unknown,
    refreshTracker: RefreshTracker,
    allAssets: AssetDTO[],
    /** the coins held, priced as coins (upper case) */
    heldCoins: Set<string>,
    /** each address, as a source of its own (see historySources) */
    addressSources: Parameters<typeof historySources>[0]['addresses'],
    /** the prices the dashboard counts with, and whether one may still arrive (see usePrices) */
    priceService: PriceService,
    pricePending: (currency: string, kind: AssetKind) => boolean,
    syncing: boolean,
}): {totalHistory: BalanceHistory | null, historyGrows: boolean, deleteHistoryPoint?: (at: number) => Promise<void>} {
    // (the history as last read: a price that hasn't come yet on this visit is recorded as it had it lately,
    // see lastKnownPrices)
    const historyRead = useRef<BalanceHistory | null>(null);
    const pointsSaved = useBalanceHistory({
        serverTime,
        store: historyStore,
        historyKey: keysWanted ? historyKey : null,
        open,
        since,
        manual: userData.assets,
        take: (now, waited, at) => {
            const status = refreshTracker.current();
            if (justLanded(status, now)) return null;
            const fresh = (source: string) => loadedLately(status, `prices/${source}`, now);
            const stocksLately = s.stockPricesSince(now - LATELY_MS);
            return takeSnapshot({
                at, waited, pricePending,
                mayHavePrice: (currency, kind) => (kind === 'stock' ? s.stockMayHavePrice(currency) : syncing
                    || (heldCoins.has(currency.toUpperCase()) && s.coinGeckoMayHavePrice(currency))),
                assets: allAssets,
                sources: historySources({
                    status, settings: userData.settings, now,
                    addresses: addressSources,
                    holds: (scope) => scopeHolds(scope, s.binanceUserData, s.okxUserData, s.ccxtUserData),
                }),
                fresh: PriceService.of({
                    binance: (fresh('binance') && s.binancePrices) || {},
                    monobank: (fresh('monobank') && s.monobankRates) || [],
                    okx: (fresh('okx') && s.okxPrices) || {},
                    // (each coin's own: one CoinGecko stopped answering for keeps its price of then)
                    coinGecko: (fresh('coingecko') && s.coinGeckoPricesSince(now - LATELY_MS)) || {},
                    fiatRates: (fresh('coingecko-rates') && s.savedCoinGeckoRates) || {},
                    stocks: stocksLately,
                }),
                anyFresh: ['binance', 'okx', 'monobank', 'coingecko', 'coingecko-rates'].some(fresh) || Object.keys(stocksLately).length > 0,
                lastKnown: lastKnownPrices(historyRead.current, at),
                shown: priceService,
                rates: rateCurrencies(s.monobankCurrencies, s.savedCoinGeckoRates, fresh('coingecko-rates')),
            });
        },
    });
    // (a point deleted from the History view: read again, as after a point saved)
    const [pointsDeleted, setPointsDeleted] = useState(0);
    const storedHistory = useStoredHistory(historyStore, keysWanted ? historyKey : null, pointsSaved + pointsDeleted);
    useEffect(() => { historyRead.current = storedHistory; }, [storedHistory]);
    // once read, a new key's history is as any other's: it grows, and is read again after an unlock
    useEffect(() => { if (storedHistory && newHistoryKey !== null) setNewHistoryKey(null); }, [storedHistory, newHistoryKey, setNewHistoryKey]);
    // (the demo has no history of its own: a made-up one shows what the change of the total looks like; a
    // wallet that keeps none on this device, with no storage for it, an empty one rather than one still being
    // read, so that nothing waits for it; so is one whose key is being made, or was just made, until it is
    // first read)
    const keepsHistory = !!historyStore && keysWanted && !!historyKey;
    const keyIsNew = historyKey !== null && historyKey === newHistoryKey;
    const totalHistory = useMemo(() => (isDemoMode ? demoHistory(allAssets, priceService, Date.now())
        : keepsHistory ? storedHistory ?? (keyIsNew ? NO_HISTORY : null) : NO_HISTORY),
        [isDemoMode, allAssets, priceService, storedHistory, keepsHistory, keyIsNew]);
    // (none for the demo's made-up history; the same one while nothing it needs changes: what the History view
    // draws is kept by it)
    const canDeletePoint = !isDemoMode && keepsHistory;
    const deletePoint = useCallback(async (at: number) => {
        if (!historyStore || !historyKey) return;
        await historyStore.remove(historyKey, at);
        setPointsDeleted((n) => n + 1);
    }, [historyStore, historyKey]);
    // (a wallet's own history, kept here and read: it grows while the wallet is open)
    const historyGrows = !isDemoMode && keepsHistory && storedHistory !== UNREADABLE;
    return {totalHistory, historyGrows, deleteHistoryPoint: canDeletePoint ? deletePoint : undefined};
}
