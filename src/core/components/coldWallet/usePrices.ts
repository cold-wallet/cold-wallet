// components/coldWallet/usePrices.ts — what the sums are counted with: the prices and rates of every source, how
// fresh they are, and the market-data screen at start.
import {useMemo} from 'react';
import type AssetDTO from '../../domain/AssetDTO';
import {AssetType} from '../../domain/AssetDTO';
import {type AssetKind, kindOf} from '../../domain/currencyKind';
import {isPriced} from '../../ui/portfolio';
import {CurrencyChoice, CurrencyService} from '../../services/CurrencyService';
import PriceService from '../../services/PriceService';
import {fiatFresh, fiatPricesFresh, type FiatSources, usableCoinGeckoRates} from '../../services/fiatRateSource';
import useOnStartupLoader from '../useOnStartupLoader';
import type useBinanceLoader from '../../integrations/binance/useBinanceLoader';
import type useOkxLoader from '../../integrations/okx/useOkxLoader';
import type useMonobankLoader from '../../integrations/monobank/useMonobankLoader';
import type useCoinGeckoLoader from '../../integrations/coingecko/useCoinGeckoLoader';
import type useHeldStocks from './useHeldStocks';
import type useCoinGeckoRatesLoader from '../../integrations/coingecko/useCoinGeckoRatesLoader';

type Rates = ReturnType<typeof useCoinGeckoRatesLoader>;

export type PriceSources =
    Pick<ReturnType<typeof useBinanceLoader>, 'binancePrices' | 'binancePricesLoaded' | 'binancePricesAnswered'
        | 'binanceCurrenciesAnswered' | 'binanceCurrencies'>
    & Pick<ReturnType<typeof useOkxLoader>, 'okxPrices' | 'okxPricesLoaded' | 'okxPricesAnswered' | 'okxCurrenciesAnswered'
        | 'okxCurrencies'>
    & Pick<ReturnType<typeof useMonobankLoader>, 'monobankRates' | 'monobankCurrencies' | 'monobankRatesFresh' | 'monobankRatesAt'>
    & Pick<ReturnType<typeof useCoinGeckoLoader>, 'coinGeckoPrices' | 'coinGeckoVisitPrices' | 'coinGeckoCurrencies'
        | 'coinGeckoPricePending'>
    & Pick<ReturnType<typeof useHeldStocks>, 'heldStockPrices' | 'stockVisitPrices' | 'stockPricePending'
        | 'firstStockPriceComing'>
    & {
        /** CoinGecko's rates as they were saved (see useCoinGeckoRatesLoader) */
        savedCoinGeckoRates: Rates['coinGeckoRates'],
        coinGeckoRatesAt: Rates['coinGeckoRatesAt'],
        coinGeckoRatesFresh: Rates['coinGeckoRatesFresh'],
    };

export default function usePrices({allAssets, heldCoins, dashboardOpen, ...s}: PriceSources & {
    /** every holding the dashboard shows */
    allAssets: AssetDTO[],
    /** the coins held, priced as coins (upper case) */
    heldCoins: Set<string>,
    /** the dashboard is (to be) shown: the wallet is open, and has a PIN or is the demo */
    dashboardOpen: boolean,
}) {
    // (the codes alone: the rates themselves change every few minutes, and the list below would be sorted anew)
    const ratedFiat = Object.keys(s.savedCoinGeckoRates || {}).sort().join(',');
    const currencyService = useMemo(() => CurrencyService.of({
        binance: s.binanceCurrencies || {},
        monobank: s.monobankCurrencies || {},
        okx: s.okxCurrencies || {},
        coinGecko: s.coinGeckoCurrencies || {},
        ratedFiat: ratedFiat ? ratedFiat.split(',') : [],
    }), [s.binanceCurrencies,
        s.monobankCurrencies,
        s.okxCurrencies,
        s.coinGeckoCurrencies,
        ratedFiat])

    // CoinGecko's rates price fiat while they are young; old ones give way to Monobank's that came after
    // them on this visit (see fiatRateSource)
    const ratesNow = Date.now();
    const coinGeckoRates = usableCoinGeckoRates(s.savedCoinGeckoRates, s.coinGeckoRatesAt, s.monobankRatesAt, ratesNow);
    // Crypto is priced by the prices that came on this visit; one saved on an earlier visit only where none of
    // them prices the coin (at start, before any answer; a coin only an exchange that doesn't answer here
    // lists). So an exchange that turns the device away has no say in a price CoinGecko
    // just gave, and the price isn't called outdated (see pricesStale). Nor have CoinGecko's old rates once Monobank's
    // took their place, but for a currency Monobank has no rate for.
    const visitPrices = useMemo(() => PriceService.of({
        binance: (s.binancePricesLoaded && s.binancePrices) || {},
        monobank: s.monobankRates || [],
        okx: (s.okxPricesLoaded && s.okxPrices) || {},
        coinGecko: s.coinGeckoVisitPrices,
        fiatRates: coinGeckoRates || {},
        stocks: s.stockVisitPrices,
    }), [s.binancePricesLoaded, s.binancePrices, s.monobankRates, s.okxPricesLoaded, s.okxPrices, s.coinGeckoVisitPrices, coinGeckoRates, s.stockVisitPrices]);
    const priceService = useMemo(() => visitPrices.or(PriceService.of({
        binance: s.binancePrices || {},
        monobank: s.monobankRates || [],
        okx: s.okxPrices || {},
        coinGecko: s.coinGeckoPrices || {},
        // (CoinGecko's however old: Monobank's, which they gave way to, have no rate for some)
        fiatRates: s.savedCoinGeckoRates || {},
        stocks: s.heldStockPrices,
    })), [visitPrices, s.binancePrices, s.monobankRates, s.okxPrices, s.coinGeckoPrices, s.savedCoinGeckoRates, s.heldStockPrices]);

    // whether some holding has no price yet
    const pricesMissing = useMemo(
        () => allAssets.some((a) => !isPriced(a.currency, priceService, kindOf(a))),
        [allAssets, priceService]);
    // the stocks and funds held: how many have a price, and whether the first ones of others may come any moment
    const stocksHeld = useMemo(
        () => [...new Set(allAssets.filter((a) => kindOf(a) === 'stock').map((a) => a.currency))], [allAssets]);
    const unpricedStocks = stocksHeld.filter((ticker) => !isPriced(ticker, priceService, 'stock'));
    const stockPricesComing = unpricedStocks.some((ticker) => s.firstStockPriceComing(ticker));
    const heldStocks = stocksHeld.length ? {priced: stocksHeld.length - unpricedStocks.length, coming: stockPricesComing} : null;
    // a fiat holding's price is fresh by the source that prices it: CoinGecko's rates, or Monobank's for a
    // currency they don't have (or once they are old)
    const fiatSources: FiatSources = {
        coinGeckoRates, coinGeckoFresh: s.coinGeckoRatesFresh, coinGeckoAt: s.coinGeckoRatesAt,
        monobankFresh: s.monobankRatesFresh, now: ratesNow,
    };
    const fiatRatesFresh = fiatPricesFresh(
        allAssets.filter((a) => a.type === AssetType.fiat).map((a) => a.currency), fiatSources);
    const {loaded, syncing, waited} = useOnStartupLoader({
        binancePricesAnswered: s.binancePricesAnswered,
        binanceCurrenciesAnswered: s.binanceCurrenciesAnswered,
        okxPricesAnswered: s.okxPricesAnswered,
        okxCurrenciesAnswered: s.okxCurrenciesAnswered,
        fiatRatesFresh,
        pricesMissing,
        stockPricesComing,
        dashboardOpen,
    });
    // "May be outdated" only when it is true of the sum on screen, once the sources had their time at start: a
    // coin (or a stock) priced only by a price saved on an earlier visit (whichever source didn't answer: Binance where it
    // turns the device away is no reason while another one priced the coin), a fiat by rates that aren't fresh, or by
    // old ones that gave way for the others.
    // (a holding with no price at all says so itself)
    const pricesStale = waited && allAssets.some((a) =>
        (!isPriced(a.currency, visitPrices, kindOf(a)) && isPriced(a.currency, priceService, kindOf(a)))
        || (a.type === AssetType.fiat && !fiatFresh(a.currency, fiatSources)));
    /** a price for `currency` may still arrive: some source hasn't answered, or CoinGecko owes it (only a
     *  coin's: it isn't asked about fiat) */
    const pricePending = (currency: string, kind: AssetKind) => (kind === 'stock' ? s.stockPricePending(currency) : syncing
        || (heldCoins.has(currency.toUpperCase()) && s.coinGeckoPricePending(currency)));

    // 16k coin names sorted: only when the Add asset search first asks for them, and once per change
    // of the lists (not each time one of the sources loads at start, behind the lock screen)
    const currencyOptions = useMemo(() => {
        let sorted: CurrencyChoice[] | null = null;
        return () => (sorted ??= currencyService.getCurrencyChoices());
    }, [currencyService])

    return {priceService, loaded, heldStocks, syncing, pricesStale, pricePending, currencyOptions};
}
