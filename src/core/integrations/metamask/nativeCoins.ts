// integrations/metamask/nativeCoins.ts — each searched chain's own coin (it has no contract: its balance is
// the address's balance on that chain, 18 decimals on all of these), and the contracts searched under a
// symbol of their own.

/** The chain's own coin, read as such, per chain id. Polygon's POL and Celo's CELO aren't here: each has a
 *  contract that gives the very same balance (CoinGecko names it), and they are found through it. */
export const NATIVE_COINS: { readonly [chainId: number]: string } = {
    1: "ETH",       // Ethereum
    10: "ETH",      // OP Mainnet
    25: "CRO",      // Cronos
    56: "BNB",      // BNB Smart Chain
    100: "XDAI",    // Gnosis
    130: "ETH",     // Unichain
    250: "FTM",     // Fantom
    8453: "ETH",    // Base
    42161: "ETH",   // Arbitrum One
    43114: "AVAX",  // Avalanche
};

/** The chain's own coin goes by this symbol there: it is searched as such, never as a contract (a token
 *  that took its symbol there, as "ETH" on Ethereum, is another coin). */
export const isNativeCoin = (chainId: number, symbol: string) => NATIVE_COINS[chainId] === symbol;

/** Contracts searched under a symbol of their own, not the coin's the directory names them for: CoinGecko
 *  gives WXDAI (wrapped xDAI) as its xDAI coin's contract on Gnosis, where XDAI is the chain's own coin. */
const OWN_SYMBOLS: { readonly [chainId: number]: { readonly [contract: string]: string } } = {
    100: {"0xe91d153e0b41518a2ce8dd3d7944fa863463a97d": "WXDAI"},
};

/** The symbol a contract is searched under on a chain: its own one where it has it, else the coin's. */
export const searchedSymbol = (chainId: number, contract: string, symbol: string) =>
    OWN_SYMBOLS[chainId]?.[contract.toLowerCase()] ?? symbol;

/** Coins with no price of their own that are worth one of another (wrapped 1:1): priced as that one. */
export const PRICED_AS: { readonly [symbol: string]: string } = {
    WXDAI: "XDAI",
};
