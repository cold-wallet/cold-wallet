// components/coldWallet/useHeldStocks.ts — the stocks and funds of the wallet: their prices, by ticker (as a coin's go by its
// code, see PriceService), and what Add asset offers.
import {useMemo, useState} from 'react';
import type AssetDTO from '../../domain/AssetDTO';
import {kindOf} from '../../domain/currencyKind';
import type StorageFactory from '../../domain/StorageFactory';
import useStocksLoader from '../../integrations/stocks/useStocksLoader';
import type {Stock, StockPrices} from '../../integrations/stocks/stocks';

type Paper = Pick<Stock, 'id' | 'ticker' | 'type'>;

/** What Add asset does with stocks. */
export interface StocksOffered {
    /** those there are; null: the list isn't here yet */
    list: Stock[] | null;
    /** asks for the list, if it isn't here or is old; says whether there is one */
    load: () => Promise<boolean>;
    /** one picked, not held yet: its price is asked for too (null: none any more) */
    lookAt: (stock: Stock | null) => void;
}

/** The stock a holding is of; null for a currency (and for one a damaged backup says nothing of). */
export function paperOf(a: AssetDTO): Paper | null {
    const {id, type} = (a.stock ?? {}) as Partial<NonNullable<AssetDTO['stock']>>;
    return kindOf(a) === 'stock' && typeof id === 'string' && id ? {id, ticker: a.currency, type: type === 'etf' ? 'etf' : 'stock'} : null;
}

export default function useHeldStocks({assets, storageFactory, active, walletStorage, walletStorageRead}: {
    /** the balances typed in: stocks are only among them */
    assets: AssetDTO[],
    storageFactory: StorageFactory,
    active: boolean,
    /** the wallet's own values, encrypted, and whether they are read (see useStocksLoader) */
    walletStorage: StorageFactory,
    walletStorageRead: boolean,
}) {
    const [lookedAt, lookAt] = useState<Stock | null>(null);
    const papers = useMemo(() => {
        const byId = new Map<string, Paper>();
        [...assets.map(paperOf), lookedAt].forEach((p) => { if (p && !byId.has(p.id)) byId.set(p.id, p); });
        return [...byId.values()];
    }, [assets, lookedAt]);
    const {stocks, loadStocks, stockPrices, stockCame, stockAsked, gateToCome, firstPriceComing, refreshStockPrices} =
        useStocksLoader(storageFactory, papers, active, walletStorage, walletStorageRead);

    const byTicker = (wanted: (p: Paper) => boolean): StockPrices => Object.fromEntries(papers
        .filter((p) => stockPrices[p.id] && wanted(p)).map((p) => [p.ticker, stockPrices[p.id]]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const heldStockPrices = useMemo(() => byTicker(() => true), [papers, stockPrices]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const stockVisitPrices = useMemo(() => byTicker((p) => stockCame(p) > 0), [papers, stockPrices, stockCame]);
    const isAsked = (ticker: string, how: 'tried' | 'answered') => papers.every((p) => p.ticker !== ticker || stockAsked(p, how));
    return {
        heldStockPrices,
        /** those of them that came on this visit */
        stockVisitPrices,
        /** those that came since then, to be recorded: not one that Gate's, more exact, is about to replace */
        stockPricesSince: (since: number) => byTicker((p) => stockCame(p) >= since && !gateToCome(p)),
        /** it may come any moment */
        stockPricePending: (ticker: string) => !isAsked(ticker, 'tried'),
        /** its first price may: the market-data screen waits for that one (see useStocksLoader) */
        firstStockPriceComing: (ticker: string) => papers.some((p) => p.ticker === ticker && firstPriceComing(p)),
        /** nobody has said yet that there is none */
        stockMayHavePrice: (ticker: string) => !isAsked(ticker, 'answered'),
        refreshStockPrices,
        stocksOffered: {list: stocks, load: loadStocks, lookAt} as StocksOffered,
    };
}
