// integrations/coingecko/coinChoice.ts — which coin of CoinGecko's directory a symbol stands for. Dozens of coins
// share a symbol ("PUMP", "TRUMP", "W"…), and the list is in no useful order: the coin of a symbol is the one
// worth the most on the market (CoinGecko's own search ranks them so). One with no market cap known (past the
// biggest asked for, or not asked this time) is the first of the list, as before: the long tail is arbitrary
// but stays put. The canonical ids (see apiClient) win over either.
import CoinGeckoCurrencyResponse from "./CoinGeckoCurrencyResponse";

/** Each symbol's coin (in upper case), as the list gives it: the one with the biggest market cap of `caps`
 *  (by coin id), else the first of the list. */
export function coinsBySymbol(list: CoinGeckoCurrencyResponse[], caps: ReadonlyMap<string, number>):
    { [symbol: string]: CoinGeckoCurrencyResponse } {
    const chosen: { [symbol: string]: CoinGeckoCurrencyResponse } = {};
    const capOf = (c: CoinGeckoCurrencyResponse) => caps.get(c.id) ?? 0;
    list.forEach((coin) => {
        if (typeof coin?.symbol !== 'string' || !coin.symbol) return;
        const symbol = coin.symbol.toUpperCase();
        const was = chosen[symbol];
        if (!was || capOf(coin) > capOf(was)) chosen[symbol] = coin;
    });
    return chosen;
}
