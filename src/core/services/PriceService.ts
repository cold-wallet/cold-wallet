import fiatCurrencies from "../fiatCurrencies";
import MonobankCurrencyResponse from "../integrations/monobank/MonobankCurrencyResponse";
import CoinGeckoPriceResponse from "../integrations/coingecko/CoinGeckoPriceResponse";
import type {AssetKind} from "../domain/currencyKind";
import {isReliable, type StockPrices} from "../integrations/stocks/stocks";
import type {FiatRates} from "../integrations/coingecko/apiClient";
import {PRICED_AS} from "../domain/pricedAs";

const uahNumCode = 980;
const eurNumCode = 978;
const BTC = "BTC";
const EUR = "EUR";
const USDT = "USDT";
const USD = "USD";


function isFiat(currency: string) {
    return !!fiatCurrencies.getByStringCode(currency)
}

/** a price was found: not 0 (none), NaN or Infinity (a rate missing on the way) */
const known = (n: number) => isFinite(n) && n !== 0;

/** The prices of each source (see PriceService.of). */
export interface SourcePrices {
    /** Binance's, by its pair ("BTCUSDT") */
    binance: { [p: string]: string },
    /** Monobank's rates of fiat (to UAH) */
    monobank: MonobankCurrencyResponse[],
    /** OKX's, by its pair ("BTC-USDT") */
    okx: { [p: string]: string },
    coinGecko: CoinGeckoPriceResponse,
    /** USD for 1 unit of each fiat currency (CoinGecko's) */
    fiatRates: FiatRates,
    /** the stocks', by ticker */
    stocks?: StockPrices,
}

export default class PriceService {
    constructor(
        private binancePrices: { [p: string]: string },
        private monobankPrices: MonobankCurrencyResponse[],
        private okxPrices: { [p: string]: string },
        private coingeckoPrices: CoinGeckoPriceResponse,
        /** USD for 1 unit of each fiat currency (CoinGecko's): before Monobank's rates, which are the
         *  fallback for a currency missing here (Monobank's are 1.3–1.6% off for some, as GBP and PLN) */
        private fiatRates: FiatRates = {},
        /** asked where these prices give none (see `or`) */
        private fallback: PriceService | null = null,
        /** USD for 1 of each stock, by its ticker: a kind of its own, never looked for among the coins */
        private stockPrices: StockPrices = {},
    ) {
    }

    /** The prices of each source, by name. */
    static of(p: SourcePrices): PriceService {
        return new PriceService(p.binance, p.monobank, p.okx, p.coinGecko, p.fiatRates, null, p.stocks);
    }

    /** These prices, and `fallback`'s where they give none: the prices that came on this visit first, and one
     *  saved on an earlier visit only for what none of them prices (a source that doesn't answer here keeps no
     *  say in a price another one gave). */
    or(fallback: PriceService): PriceService {
        return new PriceService(this.binancePrices, this.monobankPrices, this.okxPrices, this.coingeckoPrices,
            this.fiatRates, fallback, this.stockPrices);
    }

    /**
     * USD for `amount` of a holding's currency, priced as what the holding is (`kind`, its type): a coin
     * whose ticker is a fiat's code (ALL, BOB) as the coin. A fiat holding whose code isn't a known
     * fiat's has no fiat rate, and is priced as a coin.
     */
    usdOf(currency: string, kind: AssetKind, amount = 1): number {
        const usd = kind === 'stock' ? amount * (this.stockPrice(currency)?.usd ?? 0)
            : this.convert(currency, kind === 'fiat' && isFiat(currency), amount, USD);
        return this.fallback && !known(usd) ? this.fallback.usdOf(currency, kind, amount) : usd;
    }

    /** Its price is only about what it is worth: a stock with little trade at the sources of prices, or a price grown old. */
    isApproximate(currency: string, kind: AssetKind): boolean {
        const price = kind === 'stock' ? this.stockPrice(currency) ?? this.fallback?.stockPrice(currency) : undefined;
        return !!price && !isReliable(price);
    }

    private stockPrice(ticker: string) {
        return Object.prototype.hasOwnProperty.call(this.stockPrices, ticker) ? this.stockPrices[ticker] : undefined;
    }

    /** `amount` of one currency in another, where there is no holding (a rate): the codes decide what they are. */
    transform(currencyFrom: string, amount: number, currencyTo: string): number {
        const to = this.convert(currencyFrom, isFiat(currencyFrom), amount, currencyTo);
        return this.fallback && !known(to) ? this.fallback.transform(currencyFrom, amount, currencyTo) : to;
    }

    private convert(fromCode: string, fromFiat: boolean, amount: number, toCode: string): number {
        // a coin with no price of its own, worth one of another (WXDAI: XDAI), is priced as that one
        const currencyFrom = fromFiat ? fromCode : PRICED_AS[fromCode] ?? fromCode;
        const currencyTo = PRICED_AS[toCode] ?? toCode;
        const toFiat = isFiat(currencyTo);
        // by USD where both sides have a USD price: a fiat's from fiatRates, a coin's from the markets
        const usdFrom = fromFiat ? this.usdPerFiat(currencyFrom) : 0;
        const usdTo = toFiat ? this.usdPerFiat(currencyTo) : 0;
        if (usdFrom || usdTo) {
            if (fromFiat && toFiat && currencyFrom === currencyTo) return amount;
            const from = usdFrom || (fromFiat ? 0 : this.getCryptoPriceUSD(currencyFrom));
            const to = usdTo || (toFiat ? 0 : this.getCryptoPriceUSD(currencyTo));
            if (from && to) return amount * from / to;
        }

        if (fromFiat) {
            return toFiat
                ? this.transformFiatToFiat(currencyFrom, amount, currencyTo)
                : this.transformFiatToCrypto(currencyFrom, amount, currencyTo)
        } else {
            return toFiat
                ? this.transformCryptoToFiat(currencyFrom, amount, currencyTo)
                : this.transformCryptoToCrypto(currencyFrom, amount, currencyTo)
        }
    }

    /** USD for 1 unit of a fiat currency by fiatRates; 0 when there is none */
    private usdPerFiat(currency: string): number {
        if (currency === USD) return 1;
        const rate = this.fiatRates[currency];
        return rate !== undefined && isFinite(rate) && rate > 0 ? rate : 0;
    }

    private findFiatRate(left: number, right: number) {
        const rate = this.monobankPrices.filter(r => (r.currencyCodeA === left)
            && (r.currencyCodeB === right))[0];

        return rate ? rate.rateCross || rate.rateBuy : 0;
    }

    private findFiatRateToEUR(currencyNumCode: number) {
        if (currencyNumCode === eurNumCode) {
            return 1
        }
        const currencyToUAH = (currencyNumCode === uahNumCode) ? 1
            : this.findFiatRate(currencyNumCode, uahNumCode);
        const eurToUAH = this.findFiatRate(eurNumCode, uahNumCode);
        return currencyToUAH / eurToUAH;
    }

    private transformFiatToFiat(currencyFrom: string, amount: number, currencyTo: string): number {
        const outputCurrencyNumCode = +(fiatCurrencies.getByStringCode(currencyTo)?.numCode || 0);
        const currencyNumCode = +(fiatCurrencies.getByStringCode(currencyFrom)?.numCode || 0);

        if (currencyNumCode === outputCurrencyNumCode) {
            return amount
        }
        const amountInEUR = (currencyNumCode === eurNumCode) ? amount : (isFiat(currencyFrom)
            ? (amount * this.findFiatRateToEUR(currencyNumCode))
            : this.transformCryptoToCrypto(currencyFrom, amount, EUR))

        if (outputCurrencyNumCode === eurNumCode) {
            return amountInEUR
        }
        const rateCross = this.findFiatRateToEUR(outputCurrencyNumCode);
        return amountInEUR / rateCross;
    }

    /** 1 `left` in `right`, by the sources that have either way round; 0 where none does. (Nothing is said of that in
     *  the console: it is asked at every render, and the dashboard shows which prices are missing.) */
    private getCryptoPrice(left: string, right: string) {
        const fetchPrice = (receiver: (left: string, right: string) => number) => {
            try {
                return receiver(left, right)
            } catch (e) {
                console.error(e)
            }
        }
        const prices = [
            () => this.getCryptoPriceBinance(left, right),
            () => this.getCryptoPriceOKX(left, right),
            () => this.getCryptoPriceCoingecko(left, right),]
            .map(fetchPrice)
            .filter(o => o) as number[]

        if (!prices.length) {
            return 0
        }
        const pricesSum = prices.reduce((a, b) => a + b, 0)
        return pricesSum / prices.length
    }

    private getCryptoPriceBinance(left: string, right: string) {
        let price = +(this.binancePrices[`${left}${right}`]);
        if (price && !isNaN(price)) {
            return price;
        }
        price = +(this.binancePrices[`${right}${left}`]);

        if (price && !isNaN(price)) {
            return 1 / price;
        }
        const price1 = +(this.binancePrices[`${left}${USDT}`]);
        const price2 = +(this.binancePrices[`${right}${USDT}`]);
        price = price1 / price2;
        return price;
    }

    private getCryptoPriceOKX(left: string, right: string) {
        let price = +(this.okxPrices[`${left}-${right}`]);
        if (price && !isNaN(price)) {
            return price;
        }
        price = +(this.okxPrices[`${right}-${left}`]);

        if (price && !isNaN(price)) {
            return 1 / price;
        }
        const price1 = +(this.okxPrices[`${left}-${USDT}`]);
        const price2 = +(this.okxPrices[`${right}-${USDT}`]);
        price = price1 / price2;
        return price;
    }

    private getCryptoPriceCoingecko(left: string, right: string) {
        const leftLower = left.toLowerCase();
        const rightLower = right.toLowerCase();
        const pricesLeft = this.coingeckoPrices[leftLower];
        const pricesRight = this.coingeckoPrices[rightLower];
        let price = pricesLeft
            ? pricesLeft[rightLower]
            : pricesRight ? (pricesRight[leftLower] && (1 / pricesRight[leftLower])) : undefined;
        if (price) {
            return price;
        }
        if (!pricesLeft || !pricesRight) {
            // smth wrong
            return 0
        }
        const price1 = pricesLeft['uah'];
        const price2 = pricesRight['uah'];
        price = price1 / price2;
        return price;
    }

    private transformFiatToCrypto(currencyFrom: string, amount: number, currencyTo: string): number {
        if (currencyFrom === currencyTo) {
            return amount
        }
        const eurAmount = (currencyFrom === EUR) ? amount
            : this.transformFiatToFiat(currencyFrom, amount, EUR);

        const btcEurPrice = this.getCryptoPrice(BTC, EUR);
        const btcAmount = eurAmount / btcEurPrice;

        if (currencyTo === BTC) {
            return btcAmount
        }
        return this.transformCrypto(btcAmount, BTC, currencyTo);
    }

    private transformCrypto(amountFrom: number, currencyFrom: string, currencyTo: string) {
        return amountFrom * this.getCryptoPrice(currencyFrom, currencyTo);
    }

    /**
     * USD for 1 unit of a coin straight from market data, without fiat FX rates; 0 when no
     * source quotes it. Binance and OKX quote coins in USDT, CoinGecko in `usd` directly.
     *
     * USDT ≈ USD: a USDT quote is turned into USD with CoinGecko's own USDT price when it is
     * known, otherwise taken 1:1 (the peg). The same rule prices USDT itself, so a USDT
     * holding is worth CoinGecko's USDT price, or $1 when that is not loaded.
     */
    private getCryptoPriceUSD(coin: string): number {
        const positive = (n: number | undefined) => (n !== undefined && isFinite(n) && n > 0) ? n : 0;
        const usdtUsd = positive(this.coingeckoPrices[USDT.toLowerCase()]?.[USD.toLowerCase()]) || 1;
        if (coin === USDT) {
            return usdtUsd;
        }
        const quotes = [
            positive(+this.binancePrices[`${coin}${USDT}`]) * usdtUsd,
            positive(+this.okxPrices[`${coin}-${USDT}`]) * usdtUsd,
            positive(this.coingeckoPrices[coin.toLowerCase()]?.[USD.toLowerCase()]),
        ].filter(p => p > 0);
        return quotes.length ? quotes.reduce((a, b) => a + b, 0) / quotes.length : 0;
    }

    private transformCryptoToFiat(currencyFrom: string, amount: number, currencyTo: string): number {
        if (currencyTo === USD) {
            // direct USD/USDT market price first: works before (or without) Monobank's FX rates
            const usdPrice = this.getCryptoPriceUSD(currencyFrom);
            if (usdPrice) {
                return amount * usdPrice;
            }
        }
        const btcAmount = (currencyFrom === BTC)
            ? amount
            : this.transformCrypto(amount, currencyFrom, BTC);

        const btcEurPrice = this.getCryptoPrice(BTC, EUR);
        const amountInEur = btcAmount * btcEurPrice;

        if (currencyFrom === BTC && currencyTo === EUR) {
            return amountInEur;
        }
        return this.transformFiatToFiat(EUR, amountInEur, currencyTo);
    }

    private transformCryptoToCrypto(currencyFrom: string, amount: number, currencyTo: string): number {
        if (currencyFrom === currencyTo) {
            return amount
        }
        const resultAmount = this.transformCrypto(amount, currencyFrom, currencyTo);
        if (resultAmount) {
            return resultAmount
        }
        const btcAmount = this.transformCrypto(amount, currencyFrom, BTC);
        return this.transformCrypto(btcAmount, BTC, currencyTo);
    }
}
