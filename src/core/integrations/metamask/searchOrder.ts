// integrations/metamask/searchOrder.ts — the order the tokens of an address are searched in: the ones a
// wallet most likely holds first, so they show within seconds; the long tail (most of the ~18 000 contracts
// the coin directory names) after. Popular: the top ERC-20 list's symbols, in its order, then the coins
// Binance lists. Each symbol on the busiest chains first.
import erc20top100 from "../../../resources/erc20top100_2023.json";

/** The token search's own requests, as far as the order goes. */
interface Searched {
    symbol: string;
    chainId: number;
    token?: string;
    coinId?: string;
}

/** The chains by how much is held on them; one not here comes after them. */
const CHAINS = [1, 42161, 8453, 10, 137, 56, 43114, 130, 100, 42220, 25, 250];
const chainRank = (chainId: number) => {
    const i = CHAINS.indexOf(chainId);
    return i < 0 ? CHAINS.length : i;
};

const TOP: string[] = erc20top100.map((s: string) => s.toUpperCase());

/** How popular a symbol is: its place in the top list, then listed on Binance, then the long tail. */
function popularity(symbol: string, listed: ReadonlySet<string>): number {
    const i = TOP.indexOf(symbol);
    if (i >= 0) return i;
    return listed.has(symbol) ? TOP.length : TOP.length + 1;
}
const LONG_TAIL = TOP.length + 1;

/** The requests in search order (a new array), and how many of them are the popular ones. The chains' own
 *  coins (with no contract) first of all, then ETH's contracts; then by popularity; then by chain; the
 *  directory's coin of a symbol before the coins it leaves out (a copy is counted only after a price check);
 *  then by symbol and contract, so the order is the same every time (a search's place in it is kept between
 *  visits). */
export function searchOrder<T extends Searched>(requests: T[], listed: ReadonlySet<string>): { list: T[], popular: number } {
    const rank = new Map<T, number>();
    // each chain's own coin first, then ETH on every chain (WETH and the bridged copies of it come with the
    // top list)
    requests.forEach(r => rank.set(r, !r.token ? -2 : r.symbol === 'ETH' ? -1 : popularity(r.symbol, listed)));
    const list = [...requests].sort((a, b) =>
        ((rank.get(a) ?? 0) - (rank.get(b) ?? 0))
        || (chainRank(a.chainId) - chainRank(b.chainId))
        || (a.chainId - b.chainId)
        || (Number(!!a.coinId) - Number(!!b.coinId))
        || (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0)
        || ((a.token || '') < (b.token || '') ? -1 : (a.token || '') > (b.token || '') ? 1 : 0));
    const popular = list.filter(r => (rank.get(r) ?? 0) < LONG_TAIL).length;
    return {list, popular};
}
