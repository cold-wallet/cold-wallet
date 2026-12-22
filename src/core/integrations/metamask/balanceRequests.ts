// integrations/metamask/balanceRequests.ts — what is asked of the networks for an address's balances (a chain's own
// coin, or a token's contract), and how the answers go into what is kept of them (see useMetaMaskLoader).
import {AddressBalanceResult, MetaMaskAccount} from "./MetaMaskWallet";
import {chainIdToName, metaMaskChains} from "./MetaMaskChains";
import CoinGeckoCurrencyResponse from "../coingecko/CoinGeckoCurrencyResponse";
import PLATFORM_CHAINID from "../coingecko/platforms";
import {CoinGeckoTokenIndex, indexedToken} from "../coingecko/tokenIndex";
import {isNativeCoin, NATIVE_COINS, searchedSymbol} from "./nativeCoins";

/** Rebuild the request that re-checks a stored balance (single-token refresh, search clean-up):
 *  from its saved contract, or — for a balance saved before contracts were kept — by looking its
 *  symbol up in the CoinGecko coin list for that chain, then among the coins that list leaves out.
 *  Null: it can't be checked any more. */
export function balanceRequestFor(
    b: AddressBalanceResult,
    coinGeckoCurrencies: { [symbol: string]: CoinGeckoCurrencyResponse } | null,
    coinGeckoTokens?: CoinGeckoTokenIndex | null,
): BalanceRequest | null {
    // the chain's own coin (it has no contract): never mistaken for a token that took its symbol. Before
    // each chain's own coin was read, a contract was kept under its symbol (WXDAI as XDAI on Gnosis): the row
    // is the coin's now.
    if (isNativeCoin(b.chainId, b.symbol)) {
        return {address: b.address, chainId: b.chainId, symbol: b.symbol};
    }
    const coin = coinGeckoCurrencies?.[b.symbol];
    const entry = coin?.platforms && Object.entries(coin.platforms)
        .find(([p, addr]) => PLATFORM_CHAINID[p] === b.chainId && addr);
    const listed = entry ? entry[1].toLowerCase() as `0x${string}` : null;
    if (b.token) {
        const token = b.token.toLowerCase();
        // The symbol's coin can be another one than when the balance was found (each symbol's coin is the one worth
        // the most, see coinChoice). Then a contract the directory leaves out is judged as such (see tokenIndex), and
        // where the symbol's coin has a contract of its own there, the row is another coin's: not counted as this
        // one, as the search of the address wouldn't. (Not a contract searched under a symbol of its own, as WXDAI.)
        if (listed !== token && !searchedSymbol(b.chainId, token, '')) {
            const candidates = coinGeckoTokens?.[b.chainId]?.[b.symbol];
            const indexed = Array.isArray(candidates) ? candidates.find((c) => Array.isArray(c) && c[0] === token) : undefined;
            if (indexed) return {address: b.address, token: b.token, chainId: b.chainId, symbol: b.symbol, coinId: indexed[1]};
            if (listed) return {address: b.address, token: b.token, chainId: b.chainId, symbol: b.symbol, otherCoin: true};
        }
        return {address: b.address, token: b.token, chainId: b.chainId, symbol: b.symbol};
    }
    if (listed) {
        return {address: b.address, token: listed, chainId: b.chainId, symbol: b.symbol};
    }
    const indexed = indexedToken(coinGeckoTokens, b.chainId, b.symbol);
    if (indexed) {
        return {address: b.address, token: indexed.token, chainId: b.chainId, symbol: b.symbol, coinId: indexed.coinId};
    }
    return null;
}

/** After a complete token search: the stored balances minus those it no longer covers and that
 *  can't be checked otherwise (no saved contract, not in today's coin list). Such a balance was
 *  found under an older coin list — a coin renamed since (MATIC → POL on Polygon, whose old entry
 *  doubles the new one), or a copy the list no longer names for that chain — and would stay frozen,
 *  counted in the totals, for good. Null when nothing goes. */
export function withoutUncheckable(
    data: MetaMaskAccount,
    searched: BalanceRequest[],
    coinGeckoCurrencies: { [symbol: string]: CoinGeckoCurrencyResponse } | null,
    coinGeckoTokens?: CoinGeckoTokenIndex | null,
): MetaMaskAccount | null {
    const id = (address: string, chainId: number, symbol: string) => `${address.toLowerCase()}|${chainId}|${symbol}`;
    const covered = new Set(searched.map(r => id(r.address, r.chainId, r.symbol)));
    const stale: AddressBalanceResult[] = [];
    Object.values(data).forEach(bySymbol => Object.values(bySymbol).forEach(byChain =>
        Object.values(byChain).forEach(b => {
            if (!covered.has(id(b.address, b.chainId, b.symbol)) && !balanceRequestFor(b, coinGeckoCurrencies, coinGeckoTokens)) {
                stale.push(b);
            }
        })));
    if (!stale.length) return null;
    const next = JSON.parse(JSON.stringify(data)) as MetaMaskAccount;
    stale.forEach(b => {
        delete next[b.address]?.[b.symbol]?.[b.chainId];
        if (next[b.address]?.[b.symbol] && !Object.keys(next[b.address][b.symbol]).length) delete next[b.address][b.symbol];
        if (next[b.address] && !Object.keys(next[b.address]).length) delete next[b.address];
    });
    return next;
}

/** Requests re-checking the stored balances that have a saved contract but that a search over
 *  `searched` doesn't ask (the coin list stopped naming that contract): without these, such a
 *  balance would stay as it was found, counted in the totals even after it was sold. */
export function keptOutsideSearch(
    data: MetaMaskAccount,
    searched: BalanceRequest[],
    coinGeckoCurrencies?: { [symbol: string]: CoinGeckoCurrencyResponse } | null,
    coinGeckoTokens?: CoinGeckoTokenIndex | null,
): BalanceRequest[] {
    const id = (address: string, chainId: number, token: string) => `${address.toLowerCase()}|${chainId}|${token.toLowerCase()}`;
    const asked = new Set(searched.flatMap(r => r.token ? [id(r.address, r.chainId, r.token)] : []));
    const requests: BalanceRequest[] = [];
    Object.values(data).forEach(bySymbol => Object.values(bySymbol).forEach(byChain =>
        Object.values(byChain).forEach(b => {
            // (a contract kept under the chain's own coin's symbol: the search reads the coin into that row)
            if (b.token && !isNativeCoin(b.chainId, b.symbol) && !asked.has(id(b.address, b.chainId, b.token))) {
                // (judged, or not counted, when the symbol's coin is another one now: see balanceRequestFor)
                const request = coinGeckoCurrencies ? balanceRequestFor(b, coinGeckoCurrencies, coinGeckoTokens) : null;
                requests.push(request?.token === b.token ? request
                    : {address: b.address, token: b.token, chainId: b.chainId, symbol: b.symbol});
            }
        })));
    return requests;
}

/** Is `r` an answer about the balance `stored`? A stored balance belongs to the contract it was found
 *  with: an answer from another contract under the same symbol and chain (a bridged copy) leaves it. */
const sameContract = (stored: AddressBalanceResult, r: { token?: string }) =>
    !stored.token || !r.token || stored.token.toLowerCase() === r.token.toLowerCase();

/** Store a non-zero balance, unless the row holds another contract's balance. */
export function putBalance(acc: MetaMaskAccount, b: AddressBalanceResult): boolean {
    const stored = acc[b.address]?.[b.symbol]?.[b.chainId];
    if (stored && !sameContract(stored, b)) return false;
    ((acc[b.address] ||= {})[b.symbol] ||= {})[b.chainId] = b;
    return true;
}

/** Drop a balance confirmed empty, unless the row holds another contract's balance. */
export function dropBalance(acc: MetaMaskAccount, b: { address: `0x${string}`; symbol: string; chainId: number; token?: string }): boolean {
    const stored = acc[b.address]?.[b.symbol]?.[b.chainId];
    if (!stored || !sameContract(stored, b)) return false;
    delete acc[b.address][b.symbol][b.chainId];
    if (!Object.keys(acc[b.address][b.symbol]).length) delete acc[b.address][b.symbol];
    if (!Object.keys(acc[b.address]).length) delete acc[b.address];
    return true;
}

/** Apply a batch of answers: the empty ones first, then the held ones. So when the wallet moved from
 *  one copy of a token to another, the old copy's zero clears the row before the new copy is put in
 *  (in the other order the new copy would be refused, the row still being the old one's). */
export function applyBalances(acc: MetaMaskAccount, results: Array<AddressBalanceResult | null>): boolean {
    let changed = false;
    results.forEach(r => { if (r && !Number(r.value) && dropBalance(acc, r)) changed = true; });
    results.forEach(r => { if (r && Number(r.value) && putBalance(acc, r)) changed = true; });
    return changed;
}

export interface BalanceRequest {
    token?: `0x${string}` // undefined → native balance
    chainId: number
    symbol: string
    address: `0x${string}` // the WALLET address being scanned
    /** a coin the CoinGecko directory leaves out (see tokenIndex): its balance counts under `symbol`
     *  only once its price shows it is the same asset as the directory's coin of that symbol */
    coinId?: string
    /** a contract kept from when the symbol's coin was another one (see balanceRequestFor): not that coin, so its
     *  balance isn't counted under `symbol`, and the row goes */
    otherCoin?: true
}

// Scan only chains we can and should query: configured in wagmi AND live mainnets.
// (PLATFORM_CHAINID already limits us to EVM mainnets; this also drops anything wagmi no
// longer knows, which otherwise produced ChainNotConfiguredError.)
const SCANNABLE_CHAIN_IDS = new Set(
    metaMaskChains.filter(c => !c.testnet).map(c => c.id)
);

/** The requests reading each searched chain's own coin of `address` (see NATIVE_COINS). */
export const nativeRequests = (address: string): BalanceRequest[] => Object.entries(NATIVE_COINS)
    .filter(([chainId]) => SCANNABLE_CHAIN_IDS.has(Number(chainId)))
    .map(([chainId, symbol]) => ({address: address as `0x${string}`, chainId: Number(chainId), symbol}));

// The AssetDTO id for a stored balance. Kept in one place so the per-asset refresh can
// match an asset id back to its balance entry without parsing the name string.
export const balanceAssetId = (b: AddressBalanceResult) =>
    `metamask ${b.symbol} ${chainIdToName[b.chainId] || b.chainId} ${b.address}`;

// Build the scan list from the CoinGecko per-chain contract addresses (covers ~all popular
// tokens, e.g. XAUT, that the small Uniswap list omitted). No decimals here — fetched lazily.
export function searchOptions(
    address: string,
    coinGeckoCurrencies: { [symbol: string]: CoinGeckoCurrencyResponse } | null,
    coinGeckoTokens?: CoinGeckoTokenIndex | null,
): BalanceRequest[] {
    const natives = nativeRequests(address);
    if (!coinGeckoCurrencies) {
        return natives;
    }
    const tokenOptions: BalanceRequest[] = [];
    Object.values(coinGeckoCurrencies).forEach(coin => {
        if (!coin.platforms) return;
        Object.entries(coin.platforms).forEach(([platform, rawAddr]) => {
            const chainId = PLATFORM_CHAINID[platform];
            if (!chainId || !SCANNABLE_CHAIN_IDS.has(chainId) || !rawAddr) return;
            const token = rawAddr.toLowerCase();
            if (!/^0x[0-9a-f]{40}$/.test(token)) return;
            const symbol = searchedSymbol(chainId, token, coin.symbol.toUpperCase());
            if (isNativeCoin(chainId, symbol)) return; // (read as the chain's own coin)
            tokenOptions.push({
                address: address as `0x${string}`,
                token: token as `0x${string}`,
                chainId,
                symbol,
            });
        });
    });
    // … and those of the coins the directory leaves out: bridged copies such as WETH on Polygon
    Object.entries(coinGeckoTokens || {}).forEach(([chain, bySymbol]) => {
        const chainId = Number(chain);
        if (!SCANNABLE_CHAIN_IDS.has(chainId)) return;
        Object.entries(bySymbol).forEach(([symbol, candidates]) => {
            if (isNativeCoin(chainId, symbol) || !Array.isArray(candidates?.[0])) return; // (not a list of [contract, coin] pairs)
            candidates.forEach(([token, coinId]) => tokenOptions.push({
                address: address as `0x${string}`, token, chainId, symbol, coinId,
            }));
        });
    });
    return [...natives, ...tokenOptions];
}
