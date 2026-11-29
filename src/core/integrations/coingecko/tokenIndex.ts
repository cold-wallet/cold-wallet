import CoinGeckoCurrencyResponse from "./CoinGeckoCurrencyResponse";
import PLATFORM_CHAINID from "./platforms";

/** Contracts of the coins the directory leaves out (it keeps one coin per symbol, so e.g. WETH on
 *  Polygon, a coin of its own on CoinGecko, isn't in it), per chain:
 *  `{ [chainId]: { [SYMBOL]: [contract, coinId][] } }`.
 *  Every such coin of a symbol on a chain is listed: the list order says nothing about which one is
 *  the real copy. None where the directory's coin already has a contract, nor where the chain's own
 *  coin goes by that symbol (ETH on Ethereum): a balance there is that coin's. */
export type CoinGeckoTokenIndex = { [chainId: string]: { [symbol: string]: [`0x${string}`, string][] } };

const CONTRACT = /^0x[0-9a-f]{40}$/;

/** The chain's own coin goes by this symbol there; it is searched as such, never as a contract. */
export const isNativeCoin = (chainId: number, symbol: string) => chainId === 1 && symbol === "ETH";

export function buildTokenIndex(
    list: CoinGeckoCurrencyResponse[],
    directory: { [symbol: string]: CoinGeckoCurrencyResponse },
): CoinGeckoTokenIndex {
    const chosen = new Set(Object.values(directory).map(c => c.id));
    const covered = new Set<string>();
    Object.entries(directory).forEach(([symbol, coin]) => Object.keys(coin.platforms || {}).forEach(p => {
        if (PLATFORM_CHAINID[p]) covered.add(`${PLATFORM_CHAINID[p]}|${symbol}`);
    }));
    const index: CoinGeckoTokenIndex = {};
    list.forEach(coin => {
        if (chosen.has(coin.id) || !coin.platforms) return;
        const symbol = coin.symbol.toUpperCase();
        Object.entries(coin.platforms).forEach(([platform, rawAddress]) => {
            const chainId = PLATFORM_CHAINID[platform];
            const contract = rawAddress?.toLowerCase();
            if (!chainId || !contract || !CONTRACT.test(contract)) return;
            if (covered.has(`${chainId}|${symbol}`) || isNativeCoin(chainId, symbol)) return;
            const candidates = ((index[chainId] ||= {})[symbol] ||= []);
            if (!candidates.some(([c]) => c === contract)) candidates.push([contract as `0x${string}`, coin.id]);
        });
    });
    return index;
}

/** The left-out coin with this symbol on this chain, when there is exactly one (with several, a
 *  balance saved without its contract can't tell which one it is). */
export function indexedToken(
    index: CoinGeckoTokenIndex | null | undefined,
    chainId: number,
    symbol: string,
): { token: `0x${string}`, coinId: string } | null {
    const candidates = index?.[chainId]?.[symbol];
    return candidates?.length === 1 ? {token: candidates[0][0], coinId: candidates[0][1]} : null;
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
