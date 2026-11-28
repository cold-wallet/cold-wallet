import CoinGeckoCurrencyResponse from "./CoinGeckoCurrencyResponse";
import PLATFORM_CHAINID from "./platforms";

/** Contracts of the coins the directory leaves out (it keeps one coin per symbol, so e.g. WETH on
 *  Polygon, a coin of its own on CoinGecko, isn't in it), per chain:
 *  `{ [chainId]: { [SYMBOL]: [contract, coinId] } }`.
 *  At most one per symbol and chain, and never one where the directory's coin already has a
 *  contract: a MetaMask balance is kept by symbol and chain, so it always names a single contract. */
export type CoinGeckoTokenIndex = { [chainId: string]: { [symbol: string]: [`0x${string}`, string] } };

const CONTRACT = /^0x[0-9a-f]{40}$/;

export function buildTokenIndex(
    list: CoinGeckoCurrencyResponse[],
    directory: { [symbol: string]: CoinGeckoCurrencyResponse },
): CoinGeckoTokenIndex {
    const chosen = new Set(Object.values(directory).map(c => c.id));
    const index: CoinGeckoTokenIndex = {};
    const taken = new Set<string>();
    Object.entries(directory).forEach(([symbol, coin]) => Object.keys(coin.platforms || {}).forEach(p => {
        if (PLATFORM_CHAINID[p]) taken.add(`${PLATFORM_CHAINID[p]}|${symbol}`);
    }));
    list.forEach(coin => {
        if (chosen.has(coin.id) || !coin.platforms) return;
        const symbol = coin.symbol.toUpperCase();
        Object.entries(coin.platforms).forEach(([platform, rawAddress]) => {
            const chainId = PLATFORM_CHAINID[platform];
            const contract = rawAddress?.toLowerCase();
            if (!chainId || !contract || !CONTRACT.test(contract)) return;
            const key = `${chainId}|${symbol}`;
            if (taken.has(key)) return; // the first coin listed keeps it (the list order is arbitrary, but stable)
            taken.add(key);
            (index[chainId] ||= {})[symbol] = [contract as `0x${string}`, coin.id];
        });
    });
    return index;
}

/** The left-out coin with this symbol on this chain, if there is one. */
export function indexedToken(
    index: CoinGeckoTokenIndex | null | undefined,
    chainId: number,
    symbol: string,
): { token: `0x${string}`, coinId: string } | null {
    const entry = index?.[chainId]?.[symbol];
    return entry ? {token: entry[0], coinId: entry[1]} : null;
}

/** How far a left-out coin's price may stray from the directory coin's and still count as the same
 *  asset (a bridged copy such as WETH on Polygon trades within a fraction of a percent of WETH). */
export const SAME_ASSET_TOLERANCE = 0.03;

/** Is the left-out coin `coinId` the same asset as the directory's coin `mainId` of its symbol, by
 *  their USD prices? A coin of its own that merely took a famous symbol is not, nor is one with no
 *  price. Undefined: can't tell (the directory's coin has no price). */
export function sameAsset(usdPrices: { [id: string]: number }, coinId: string, mainId: string): boolean | undefined {
    const main = usdPrices[mainId];
    if (!main) return undefined;
    const own = usdPrices[coinId];
    if (!own) return false;
    return Math.abs(own / main - 1) <= SAME_ASSET_TOLERANCE;
}
