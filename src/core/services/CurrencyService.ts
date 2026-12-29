import BinanceCurrencyResponse from "../integrations/binance/BinanceCurrencyResponse";
import FiatCurrency from "../fiatCurrencies/FiatCurrency";
import OkxCurrencyResponse from "../integrations/okx/OkxCurrencyResponse";
import CoinGeckoCurrencyResponse from "../integrations/coingecko/CoinGeckoCurrencyResponse";
import fiatCurrencies from "../fiatCurrencies";
import {CurrencyKind, isFiatCode} from "../domain/currencyKind";
import {compareStringsIgnoreCase} from "../utils/compareStrings";

/** A currency the Add asset search offers: a code and what it is. One code can be both (ALL is the lek
 *  and a coin), and then it's offered twice. */
export interface CurrencyChoice {
    code: string;
    kind: CurrencyKind;
    /** its full name, when known ("Albanian Lek", "Bitcoin") */
    name?: string;
}

/** CoinGecko gives a rate for these too, but nobody holds them: a bolívar replaced in 2018, and what central banks
 *  reckon in. */
const NOT_HELD = new Set(['VEF', 'XDR']);

export class CurrencyService {
    constructor(
        public binanceCurrencies: { [index: string]: BinanceCurrencyResponse },
        public monobankCurrencies: { [index: string]: FiatCurrency },
        public okxCurrencies: { [index: string]: OkxCurrencyResponse },
        public coingeckoCurrencies: { [index: string]: CoinGeckoCurrencyResponse },
        /** the codes CoinGecko has an exchange rate for */
        public ratedFiat: readonly string[] = [],
    ) {
    }

    /** The currencies of each source, by name. */
    static of(c: {
        binance: { [index: string]: BinanceCurrencyResponse },
        monobank: { [index: string]: FiatCurrency },
        okx: { [index: string]: OkxCurrencyResponse },
        coinGecko: { [index: string]: CoinGeckoCurrencyResponse },
        ratedFiat?: readonly string[],
    }): CurrencyService {
        return new CurrencyService(c.binance, c.monobank, c.okx, c.coinGecko, c.ratedFiat);
    }

    /**
     * Every currency and coin, by code (a fiat before a coin of the same code). Monobank's are fiat. An
     * exchange's are coins, except those with a fiat's code: exchanges hold fiat too (EUR on Binance).
     * CoinGecko lists only coins, so one of its with a fiat's code is a coin as well; the fiat it has a rate for is
     * offered whether or not Monobank answers here.
     */
    getCurrencyChoices(): CurrencyChoice[] {
        const fiat = new Set([...Object.keys(this.monobankCurrencies),
            ...this.ratedFiat.filter((code) => isFiatCode(code) && !NOT_HELD.has(code))]);
        const coins = new Set(Object.keys(this.coingeckoCurrencies));
        [...Object.keys(this.binanceCurrencies), ...Object.keys(this.okxCurrencies)]
            .forEach((code) => (isFiatCode(code) ? fiat : coins).add(code));
        const choices: CurrencyChoice[] = [
            ...[...fiat].filter(Boolean).map((code): CurrencyChoice =>
                ({code, kind: 'fiat', name: this.monobankCurrencies[code]?.name || fiatCurrencies.getByStringCode(code.toUpperCase())?.name})),
            ...[...coins].filter(Boolean).map((code): CurrencyChoice =>
                ({code, kind: 'crypto', name: this.coingeckoCurrencies[code]?.name})),
        ];
        return choices.sort((a, b) => compareStringsIgnoreCase(a.code, b.code)
            || (a.kind === b.kind ? 0 : a.kind === 'fiat' ? -1 : 1));
    }
}
