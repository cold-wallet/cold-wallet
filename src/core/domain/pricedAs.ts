// domain/pricedAs.ts — coins with no price of their own that are worth one of another (wrapped 1:1).

/** Such coins, each priced as the one given. WXDAI (wrapped xDAI on Gnosis, see nativeCoins) has no coin
 *  of its own on CoinGecko, and no market quotes it. */
export const PRICED_AS: { readonly [symbol: string]: string } = {
    WXDAI: "XDAI",
};

/** The coin whose price is `symbol`'s, in upper case: its own, or the one it is priced as. */
export const priceTicker = (symbol: string) => {
    const ticker = symbol.toUpperCase();
    return PRICED_AS[ticker] ?? ticker;
};
