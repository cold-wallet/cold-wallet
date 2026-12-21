import {useEffect, useMemo, useRef, useState} from "react";
import detectEthereumProvider from "@metamask/detect-provider";
import UserData from "../../domain/UserData";
import {AddressBalanceResult, MetaMaskAccount, MetaMaskWallet} from "./MetaMaskWallet";
import {getPublicClient, readContracts} from "@wagmi/core";
import {wagmiConfig} from '../../../wagmiConfig';
import useInterval from "../../utils/useInterval";
import {RefreshTracker, useRetry, useScopedRunner} from "../../refresh/useRefreshTracker";
import {dueForPoll, planManual, stateOf} from "../../refresh/refreshState";
import {DEMO_REFRESH_MS} from "../../refresh/demo";
import {addressScope, assetIdOfAddressScope, isAddressScope, isChainScope, METAMASK, metaMaskScope} from "../../refresh/scopeKeys";
import StorageFactory from "../../domain/StorageFactory";
import AssetDTO, {crypto} from "../../domain/AssetDTO";
import {chainIdToName, metaMaskChains} from "./MetaMaskChains";
import BinanceCurrencyResponse from "../binance/BinanceCurrencyResponse";
import CoinGeckoCurrencyResponse from "../coingecko/CoinGeckoCurrencyResponse";
import PLATFORM_CHAINID from "../coingecko/platforms";
import {CoinGeckoTokenIndex, indexedToken, sameAsset} from "../coingecko/tokenIndex";
import {isNativeCoin, NATIVE_COINS, searchedSymbol} from "./nativeCoins";
import coinGeckoApi from "../coingecko/apiClient";
import {coinGeckoFailed, coinGeckoTurn} from "../coingecko/gate";
import type {MetaMaskState} from "../../history/snapshot";
import {createDemoAddressAssets, createDemoMetamaskAssets} from "../../utils/DemoAssetsGenerator";
import {erc20Abi, formatUnits} from "viem";
import {afterBatch, afterCatchUp, askedProgress, askPopular, balancesOf, behindAfter, behindOf, BehindPart, nextScan, popularGrew, readScanStates, scanOf, scanProgress, searchAllAgain, tokenPlaces, uniqueAddresses, wasSearched, wentThrough, withoutAddress} from "./scanQueue";
import {searchOrder} from "./searchOrder";
import {isNetworkRefusal, RestingNetworks} from "./networkRefusal";
import type {MetaMaskAnswer} from "./useMetaMaskSwitch";
import {addressLabel, addressSourceKey, metaMaskAddresses, trackedAddresses} from "./walletAddresses";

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

const BATCH_SIZE = 300;
const REQUEST_DELAY_MS = 2000;
const FAILURE_PAUSE_MS = 60_000;       // back off after a whole-batch RPC failure (no connection etc.)
/** this many networks asked at once, and none answers: it is the device's connection, not they */
const NO_CONNECTION_FROM = 3;
/** a network that answers, but refuses the same tokens this many times in a row: it is these tokens (one that takes
 *  all a request may use, say), and they are passed by */
const SAME_TOKENS_REFUSED = 6;
/** a network that refused everything this many times in a row is told of (see noteOf) */
const TOLD_FROM = 3;
const SCAN_INTERVAL_MS = 30 * 60_000;  // the popular tokens are searched again this often (no re-scan per mount)
const FULL_SCAN_INTERVAL_MS = 24 * 60 * 60_000; // all of them (the long tail too) this often, or when asked
/** how often the chains' own coins are read while there is no list of tokens to search yet (see readFirst) */
const FIRST_READ_GAP_MS = 60_000;
/** Within `ms` before now (a time ahead of the clock, set back since, isn't). */
const within = (at: number | undefined, now: number, ms: number) => !!at && now >= at && now - at < ms;
const ASK_GAP_MS = 60_000; // a click on refresh searches an address's popular tokens at most this often
const KNOWN_INTERVAL_MS = 10 * 60_000; // the tokens already found are read again this often

// Scan only chains we can and should query: configured in wagmi AND live mainnets.
// (PLATFORM_CHAINID already limits us to EVM mainnets; this also drops anything wagmi no
// longer knows, which otherwise produced ChainNotConfiguredError.)
const SCANNABLE_CHAIN_IDS = new Set(
    metaMaskChains.filter(c => !c.testnet).map(c => c.id)
);

/** The requests reading each searched chain's own coin of `address` (see NATIVE_COINS). */
const nativeRequests = (address: string): BalanceRequest[] => Object.entries(NATIVE_COINS)
    .filter(([chainId]) => SCANNABLE_CHAIN_IDS.has(Number(chainId)))
    .map(([chainId, symbol]) => ({address: address as `0x${string}`, chainId: Number(chainId), symbol}));

// The AssetDTO id for a stored balance. Kept in one place so the per-asset refresh can
// match an asset id back to its balance entry without parsing the name string.
const balanceAssetId = (b: AddressBalanceResult) =>
    `metamask ${b.symbol} ${chainIdToName[b.chainId] || b.chainId} ${b.address}`;

const REDUCE_BATCH_SIZE_ERROR = "error, reduce batch size";

/** none given (one list, so that what is worked out of it isn't worked out again on every render) */
const NONE_GIVEN: string[] = [];

const assetIdOfScope = assetIdOfAddressScope;

/** An address as a source in the history (MetaMask's in the demo): whether its balances are all there are. */
export interface AddressSource {
    /** the address's own (see addressSourceKey); METAMASK for the demo's samples */
    key: string;
    state: MetaMaskState;
}

/** Progress of the token search: how many of the known token contracts were checked so far. */
export interface MetaMaskScanProgress {
    done: number;
    total: number;
    /** nothing can be searched yet: the list of tokens (CoinGecko's directory) isn't here (see readFirst) */
    waiting?: boolean;
    /** not a search: a Tron or TON address read in one answer (see ChainAddressLoader), on its way; or why it
     *  couldn't be (`failed`) and when it is asked again */
    reading?: { network: string; failed?: string; retryAt?: number };
}

/** MetaMask's answer to a request while the site's earlier one is still open in it (EIP-1474: resource
 *  unavailable) */
const ALREADY_ASKING = -32002;

export default function MetaMaskLoader(
    isDemoMode: boolean,
    loadingUserDataAllowed: boolean,
    binanceCurrencies: { [symbol: string]: BinanceCurrencyResponse } | null,
    coinGeckoCurrencies: { [symbol: string]: CoinGeckoCurrencyResponse } | null,
    coinGeckoTokens: CoinGeckoTokenIndex | null,
    storageFactory: StorageFactory,
    userData: UserData,
    tracker: RefreshTracker,
    /** false in the demo: the MetaMask extension is never asked anything (not even which account is
     *  connected), and no site permission is given to it */
    providerAllowed = true,
    /** put these accounts on the wallet's list of addresses (it goes into its backups): the accounts
     *  MetaMask gives this site that aren't on it yet */
    keepAccounts?: (accounts: string[]) => void,
    /** the coin directory saved on this device was read (or there is none): until then it may yet be here */
    savedListRead = true,
) {

    const [hasProvider, setHasProvider] = useState<boolean>(false)
    const initialState = {} as MetaMaskWallet
    const [wallet, setWallet] = useState(initialState)
    // The accounts MetaMask gave this site the last time it was asked, on this device (kept with the wallet's
    // balances here, not in its backups): until it answers on this visit, its addresses are counted under
    // it as they were, not shown as addresses of their own for a moment and then moved.
    const [lastGiven, setLastGiven] = storageFactory.createStorage<string[]>("metamaskGiven", () => [])
    const [answered, setAnswered] = useState(false)

    useEffect(() => {
        const refreshAccounts = (accounts: any) => {
            setAnswered(true)
            if (Array.isArray(accounts) && accounts.length > 0) {
                updateWallet(accounts)
            } else {
                // if length 0, user is disconnected (a balance still on its way for the last accounts stays out)
                walletAsked.current++
                setWallet(initialState)
            }
        }

        const refreshChain = (chainId: any) => {
            setWallet((wallet) => ({...wallet, chainId}))
        }

        // closed before MetaMask is found (React runs each effect twice in development): that run follows
        // and asks nothing, as its cleanup has nothing left to remove then
        let closed = false
        const getProvider = async () => {
            if (!providerAllowed) return
            const provider = await detectEthereumProvider({silent: true})
            if (closed) return
            setHasProvider(Boolean(provider))
            const ethereum = window.ethereum
            if (!provider || !ethereum) return
            // followed first: whatever the first ask comes to, the accounts it gives later come in
            ethereum.on('accountsChanged', refreshAccounts)
            ethereum.on("chainChanged", refreshChain)
            // (one that fails, MetaMask busy with another request, is as none given)
            const accounts = await Promise.resolve()
                .then(() => ethereum.request({method: 'eth_accounts'}))
                .catch(() => [])
            if (!closed) refreshAccounts(accounts)
        }

        getProvider()
            .catch(e => console.warn('metamask: could not ask for its accounts', e))
            // however it went (none on this device, none allowed here, a failure), MetaMask has had its say:
            // what it gave last time no longer stands in for it
            .finally(() => { if (!closed) setAnswered(true) })

        return () => {
            closed = true
            window.ethereum?.removeListener('accountsChanged', refreshAccounts)
            window.ethereum?.removeListener("chainChanged", refreshChain)
        }
    }, [])

    // The accounts are what is read: taken at once. The balance and chain only come along, asked of the
    // network MetaMask is on, which may answer late or not at all (a custom one whose node is down).
    const walletAsked = useRef(0);
    const updateWallet = async (accounts: string[]) => {
        const asked = ++walletAsked.current;
        setWallet((wallet) => ({...wallet, accounts}))
        const ask = (method: string, params?: unknown[]) =>
            window.ethereum!.request({method, params}).catch(() => undefined)
        const [rawBalance, chainId] = await Promise.all([ask("eth_getBalance", [accounts[0], "latest"]), ask("eth_chainId")])
        if (asked !== walletAsked.current) return // other accounts came meanwhile: theirs is the wallet
        const balance = rawBalance === undefined ? "" : formatBalance(rawBalance)
        const newWallet = {accounts, balance, chainId} as MetaMaskWallet;
        setWallet(newWallet)
    }

    /** Ask MetaMask for its accounts. Refused without MetaMask on this device (or in the demo) too. */
    const handleConnect = async (): Promise<MetaMaskAnswer> => {
        if (!providerAllowed || !window.ethereum) return 'refused'
        try {
            const accounts: string[] = await window.ethereum.request({method: "eth_requestAccounts"})
            if (!accounts?.length) return 'refused'
            void updateWallet(accounts) // the accounts are set at once; the rest comes when it comes
            return 'given'
        } catch (err: any) {
            return err?.code === ALREADY_ASKING ? 'asking' : 'refused'
        }
    }

    // ERC-20 decimals never change for a deployed contract, so resolve them once (lazily, only
    // for tokens the wallet actually holds) and reuse. Keyed chainId:contract (lowercased).
    const decimalsCache = useRef<Map<string, number>>(new Map());
    const decimalsKey = (chainId: number, token: string) => `${chainId}:${token.toLowerCase()}`;

    // Build the scan list from the CoinGecko per-chain contract addresses (covers ~all popular
    // tokens, e.g. XAUT, that the small Uniswap list omitted). No decimals here — fetched lazily.
    const getAllOptions = (address: string): BalanceRequest[] => {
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

    const requestForBalance = (b: AddressBalanceResult): BalanceRequest | null =>
        balanceRequestFor(b, coinGeckoCurrencies, coinGeckoTokens);

    // Coins the directory leaves out that were found on the wallet: is each the same asset as the
    // directory's coin of its symbol ('same'), another coin that took the symbol ('other'), or can't
    // it be told because the directory's coin has no price ('unpriced')?
    // By the coin and the directory's coin it is judged against (that one can change: see coinChoice).
    const sameAssetVerdicts = useRef(new Map<string, 'same' | 'other' | 'unpriced'>());
    const verdictFor = (req: BalanceRequest) => {
        const mainId = coinGeckoCurrencies?.[req.symbol]?.id;
        return req.coinId && mainId ? sameAssetVerdicts.current.get(`${req.coinId}|${mainId}`) : undefined;
    };
    const judgeSameAsset = async (requests: BalanceRequest[]) => {
        const pairs: { coinId: string, mainId: string }[] = [];
        requests.forEach(({coinId, symbol}) => {
            const mainId = coinGeckoCurrencies?.[symbol]?.id;
            if (coinId && mainId && !sameAssetVerdicts.current.has(`${coinId}|${mainId}`)
                && !pairs.some(p => p.coinId === coinId && p.mainId === mainId)) pairs.push({coinId, mainId});
        });
        if (!pairs.length) return;
        // after the other requests to CoinGecko, not while it is asked to wait (see gate): asked next time
        if (!(await coinGeckoTurn())) return;
        const response = await coinGeckoApi.fetchUsdPricesById([...new Set(pairs.flatMap(p => [p.coinId, p.mainId]))]);
        if (!response.success) {
            coinGeckoFailed();
            return; // asked again next time
        }
        pairs.forEach(p => {
            const verdict = sameAsset(response.result, p.coinId, p.mainId);
            sameAssetVerdicts.current.set(`${p.coinId}|${p.mainId}`, verdict === undefined ? 'unpriced' : verdict ? 'same' : 'other');
        });
    };

    const [batchSize, setBatchSize] = useState(BATCH_SIZE)

    const [
        metaMaskUserData,
        setMetaMaskUserData
    ] = storageFactory.createStorage<MetaMaskAccount>("metamaskUserData", () => ({} as MetaMaskAccount));

    // Persisted scan progress so we don't re-scan the whole list on every mount: one per address, by
    // address (see scanQueue for its fields). NOT tied to the token-universe size: the CoinGecko
    // directory drifts day-to-day, and tying the cursor to its length would silently discard a
    // half-finished sweep on reload. Saved before each address had its own: one over all of them.
    const [savedScans, setScanState] = storageFactory.createStorage<unknown>("metamaskScan", () => ({}));
    const scanStates = useMemo(() => readScanStates(savedScans), [savedScans]);
    const scanPauseUntil = useRef(0); // RPC backoff after a whole-batch failure
    const networks = useRef(new RestingNetworks()).current; // those that refused, each resting on its own
    /** how many times in a row the same tokens were refused, by address and network (see SAME_TOKENS_REFUSED) */
    const sameRefused = useRef(new Map<string, { at: number, times: number }>());
    const scanning = useRef(false);   // prevent overlapping ticks when a batch runs > REQUEST_DELAY_MS


    // The addresses searched: the wallet's (in its backups too, so a wallet opened on a device without
    // MetaMask goes on), and those MetaMask gives this site now, while it is on. In lower case, as MetaMask
    // gives them: one kept in mixed case (an edited backup) whose checksum is wrong would be refused by
    // the token reads (viem checks it), and no token of it would ever be found. They are read whether
    // MetaMask is on or not: switched off, its addresses are the wallet's own.
    const metaMaskKept = !!userData.settings?.metaMask?.enabled;
    // (EVM ones: Tron's and TON's are read by ChainAddressLoader)
    const tracked = useMemo(() => trackedAddresses(userData.settings).filter(a => a.network === 'evm'),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [userData.settings?.addresses, userData.settings?.metaMask?.accounts]);
    const keptAccounts = useMemo(() => tracked.map(a => a.address), [tracked]);
    const scanAccounts = useMemo(
        () => uniqueAddresses([...keptAccounts, ...(metaMaskKept ? wallet?.accounts || [] : [])]).map(a => a.toLowerCase()),
        [keptAccounts, wallet, metaMaskKept]);
    // Those counted under MetaMask: given by it here, while it is on (until it has answered on this visit,
    // those it gave last time). Each of the others is a source of its own (see walletAddresses).
    const given = (answered ? wallet?.accounts : Array.isArray(lastGiven) ? lastGiven : null) || NONE_GIVEN;
    const inMetaMask = useMemo(() => metaMaskAddresses(metaMaskKept, given), [metaMaskKept, given]);
    // what it answers is kept for next time, while the wallet is open (locked, the wallet's store keeps
    // nothing)
    useEffect(() => {
        if (isDemoMode || !answered || !loadingUserDataAllowed) return;
        const now = wallet?.accounts || NONE_GIVEN;
        if (JSON.stringify(now) !== JSON.stringify(lastGiven)) setLastGiven(now);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isDemoMode, answered, wallet?.accounts, loadingUserDataAllowed, lastGiven]);
    const names = useMemo(() => new Map(tracked.map(a => [a.address, a.name])), [tracked]);
    /** the source an address's balances are counted under */
    const sourceOf = (address: string) => inMetaMask.has(address.toLowerCase()) ? METAMASK : addressSourceKey(address);
    const reading = scanAccounts.length > 0;
    /** a holding's refresh scope: under its address (its id ends with it), whichever source counts it, so
     *  that it never changes; the demo's samples of MetaMask's have no address, and are under MetaMask */
    const scopeOf = (assetId: string) => isDemoMode && !assetId.startsWith('metamask ') ? metaMaskScope(assetId)
        : addressScope(addressSourceKey(assetId.slice(assetId.lastIndexOf(' ') + 1)), assetId);

    // a demo session gets one sample set of tokens when it opens (see BinanceLoader), not a new one
    // whenever the market list or the settings change
    const [demoAssets, setDemoAssets] = useState<AssetDTO[]>([]);
    useEffect(() => {
        setDemoAssets(isDemoMode ? [...createDemoMetamaskAssets(), ...keptAccounts.flatMap(createDemoAddressAssets)] : []);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isDemoMode]);

    const metaMaskAssets = useMemo(() => {
        if (isDemoMode) {
            // (a sample of MetaMask's, which the demo can switch off, and of an address's own, which can be
            // renamed and taken off)
            return demoAssets.filter(a => a.address ? names.has(a.address) : metaMaskKept)
                .map(a => a.address ? Object.assign(new AssetDTO(a.id, a.currency, a.amount, a.name, a.decimalScale, a.type),
                    {address: a.address, addressName: addressLabel(a.address, names.get(a.address)), chainId: a.chainId}) : a);
        }
        // (Binance's coins only give the decimals shown: without them, 8. A region Binance doesn't answer from
        // sees the balances too)
        if (!reading) {
            return []
        }
        // only the wallet's addresses (one taken off takes its balances with it, see forgetMetaMaskAddress)
        const listed = new Set(scanAccounts);
        const balances = Object.entries(metaMaskUserData)
            .filter(([address]) => listed.has(address.toLowerCase()))
            .map(([, e]) => Object.values(e))
            .reduce((a, b) => a.concat(b), [])
            .map(e => Object.values(e))
            .reduce((a, b) => a.concat(b), []);
        return balances.map(balance => {
            const id = balanceAssetId(balance);
            const name = id.replace(/^metamask /, "");
            const decimalScale = binanceCurrencies?.[balance.symbol]?.precision || 8;
            const address = balance.address.toLowerCase();
            // The id is the same whichever way it is counted (MetaMask's, or the address's own): a holding
            // keeps its history when MetaMask is switched off, locked, or not on the device the wallet
            // is opened on.
            const asset = new AssetDTO(
                id,
                balance.symbol,
                balance.formatted,
                name,
                decimalScale,
                crypto,
                false,
                false,
                false,
                false,
                null,
                inMetaMask.has(address),
            );
            asset.address = address;
            asset.addressName = addressLabel(address, names.get(address));
            asset.chainId = balance.chainId;
            return asset;
        })
        // All inputs the memo reads: with only metaMaskUserData here, it froze on the first render
        // (demo mode not on yet / binanceCurrencies still null) and stayed [] until balances changed.
    }, [isDemoMode, metaMaskKept, demoAssets, binanceCurrencies, reading, scanAccounts, inMetaMask, names, metaMaskUserData])

    /** The balances, one for each request (null: not read), and which of the requests the network's nodes refused
     *  (`refused`: they are to be asked again; a contract's own error isn't one). */
    const fetchAllBalances = async (requests: BalanceRequest[]): Promise<{ results: Array<AddressBalanceResult | null>, refused: Set<number> }> => {
        const refused = new Set<number>();
        const tokenRequests = requests
            .map((req, index) => ({req, index}))
            .filter(({req}) => !!req.token);

        // Phase A — balanceOf (raw bigint; detecting non-zero needs no decimals)
        const contracts = tokenRequests.map(({req}) => ({
            address: req.token!,
            abi: erc20Abi,
            functionName: 'balanceOf',
            args: [req.address],
            chainId: req.chainId,
        }));

        let tokenResults;
        try {
            tokenResults = contracts.length ? await readContracts(wagmiConfig(), {contracts, allowFailure: true}) : [];
        } catch (e) {
            console.warn("Error fetching token balance", e)
            if (requests.length === 1) {
                return {results: [null], refused: new Set([0])};
            }
            throw new Error(REDUCE_BATCH_SIZE_ERROR);
        }

        tokenResults.forEach((res, idx) => {
            if (res.status !== 'success' && isNetworkRefusal(res.error)) refused.add(tokenRequests[idx].index);
        });
        // non-zero hits (a revert / down RPC / etc. stays null and is skipped)
        const hits = tokenResults
            .map((res, idx) => ({res, ...tokenRequests[idx]}))
            .filter(({res}) => res.status === 'success' && (res.result as bigint) > 0n)
            .map(({req, index, res}) => ({req, index, value: res.result as bigint}));
        await judgeSameAsset(hits.map(h => h.req));

        // Phase B — resolve decimals ONLY for the non-zero hits we haven't seen before
        const needDecimals = hits.filter(h => !decimalsCache.current.has(decimalsKey(h.req.chainId, h.req.token!)));
        if (needDecimals.length) {
            let decResults: any[] = [];
            try {
                decResults = await readContracts(wagmiConfig(), {
                    contracts: needDecimals.map(h => ({
                        address: h.req.token!, abi: erc20Abi, functionName: 'decimals', chainId: h.req.chainId,
                    })),
                    allowFailure: true,
                });
            } catch { needDecimals.forEach(h => refused.add(h.index)); }
            decResults.forEach((res, i) => {
                if (res && res.status !== 'success' && isNetworkRefusal(res.error)) refused.add(needDecimals[i].index);
                if (res && res.status === 'success') {
                    const h = needDecimals[i];
                    decimalsCache.current.set(decimalsKey(h.req.chainId, h.req.token!), Number(res.result));
                }
            });
        }

        const nativePromises = (requests.map((req, index) => {
            if (req.token) return null;
            const client = getPublicClient(wagmiConfig(), {chainId: req.chainId});
            if (!client) return Promise.resolve({index, result: null});
            return client.getBalance({address: req.address})
                .then(result => ({index, result}))
                // chain RPC down / flaky → skip this native balance, never reject the batch
                .catch(() => { refused.add(index); return {index, result: null}; });
        }).filter(Boolean)) as Promise<{ index: number, result: bigint | null }>[];

        const nativeResults = await Promise.all(nativePromises);
        const results: Array<AddressBalanceResult | null> = new Array(requests.length).fill(null);

        hits.forEach(({req, index, value}) => {
            if (req.coinId || req.otherCoin) {
                const verdict = req.otherCoin ? 'other' : verdictFor(req);
                // not judged yet (retried next round), or nothing to compare its price with: not
                // counted when new, and a balance kept from before stays as it is
                if (verdict === undefined || verdict === 'unpriced') return;
                if (verdict === 'other') {
                    // another coin under a famous symbol: not counted as that coin, so not shown
                    results[index] = {
                        chainId: req.chainId, address: req.address, symbol: req.symbol,
                        decimals: 0, formatted: "0", value: "0", token: req.token,
                    };
                    return;
                }
            }
            const decimals = decimalsCache.current.get(decimalsKey(req.chainId, req.token!));
            if (decimals === undefined) return; // decimals unresolved (rare) → skip; retried next round
            results[index] = {
                chainId: req.chainId,
                address: req.address,
                decimals,
                formatted: formatUnits(value, decimals),
                symbol: req.symbol,
                value: value.toString(),
                token: req.token,
            }
        });

        // confirmed-zero tokens (success but balance 0) → a "0" marker, distinct from null
        // (errored/skipped). Lets the sweep / refresh DROP a sold-out token without re-fetching
        // decimals, while never removing a token whose chain just errored.
        tokenResults.forEach((res, idx) => {
            const {req, index} = tokenRequests[idx];
            if (res.status === 'success' && (res.result as bigint) === 0n) {
                results[index] = {
                    chainId: req.chainId, address: req.address, symbol: req.symbol,
                    decimals: 0, formatted: "0", value: "0", token: req.token,
                }
            }
        });

        nativeResults.forEach(({index, result}) => {
            const req = requests[index];
            if (result !== null) {
                results[index] = {
                    chainId: req.chainId,
                    address: req.address,
                    decimals: 18,
                    formatted: formatUnits(result, 18),
                    symbol: req.symbol,
                    value: result.toString(),
                }
            }
        });

        return {results, refused};
    }

    // Addresses taken off the wallet (see forgetMetaMaskAddress), or of a wallet another one replaced (see
    // clearMetaMaskData): the answers of reads still on their way for them don't land, nor once one is on the
    // list again: it is searched from the start then, what was found before being gone. (How many times each
    // was forgotten; a read begun before the last one is of what was forgotten.)
    const timesForgotten = useRef(new Map<string, number>());
    const forget = (address: string) => timesForgotten.current.set(address.toLowerCase(), (timesForgotten.current.get(address.toLowerCase()) ?? 0) + 1);
    /** tells, after a wait, whether an address was forgotten since this was called */
    const forgottenSince = () => {
        const then = new Map(timesForgotten.current);
        return (address: string) => timesForgotten.current.get(address.toLowerCase()) !== then.get(address.toLowerCase());
    };

    // The latest balances, also between a set and the render that shows it.
    const latestData = useRef(metaMaskUserData);
    latestData.current = metaMaskUserData;
    const runner = useScopedRunner(tracker, false);

    /** Re-fetch already-known balances by asset id (one RPC call per token, batched), instead of
     *  rescanning the whole token list. A confirmed zero drops the token; an error keeps it. */
    const loadBalances = (assetIds: string[], manual: boolean): Promise<void> => {
        if (!assetIds.length) return Promise.resolve();
        if (isDemoMode) {
            // no real wallet behind demo data — just let the UI show its spinner briefly
            return runner(assetIds.map(scopeOf), manual, async (keys, settle) => {
                await new Promise(r => setTimeout(r, DEMO_REFRESH_MS));
                keys.forEach(settle.ok);
            });
        }
        if (!loadingUserDataAllowed || !reading) return Promise.resolve();
        // A failure is shown (the refresh buttons turn yellow) after a click, and on its retries; one of a
        // read nobody asked for is quiet, as while loading: the public nodes fail now and then, and
        // there is nothing to do about it.
        const before = tracker.current();
        const loud = (key: string) => {
            const e = stateOf(before, key).error;
            return manual || (!!e && e.kind === 'retry' && !e.quiet);
        };
        return runner(assetIds.map(scopeOf), manual, async (keys, settle) => {
            const known = new Map<string, AddressBalanceResult>();
            Object.values(latestData.current).forEach(bySymbol =>
                Object.values(bySymbol).forEach(byChain =>
                    Object.values(byChain).forEach(b => known.set(balanceAssetId(b), b))));
            const asked: { key: string, request: BalanceRequest }[] = [];
            keys.forEach(key => {
                const balance = known.get(assetIdOfScope(key));
                const request = balance && requestForBalance(balance);
                if (request) asked.push({key, request});
                else settle.fail(key, 'This token is no longer in the token list', 'unavailable');
            });
            if (!asked.length) return;
            const isForgotten = forgottenSince();
            let results: Array<AddressBalanceResult | null>;
            try {
                results = (await fetchAllBalances(asked.map(a => a.request))).results;
            } catch {
                // the whole batch failed (a network that doesn't answer): each is tried again
                asked.forEach(a => settle.fail(a.key, 'The network did not answer', 'retry', !loud(a.key)));
                return;
            }
            // the wallet was locked or replaced meanwhile: its balances must not land
            if (!settle.live()) {
                asked.forEach(a => settle.skip(a.key));
                return;
            }
            // nor those of an address taken off the wallet meanwhile
            asked.forEach((a, i) => {
                if (!isForgotten(a.request.address)) return;
                results[i] = null;
                settle.skip(a.key);
            });
            if (results.some(r => r)) {
                setMetaMaskUserData(prev => {
                    // an errored answer (null) keeps its row; a confirmed zero drops it
                    const next = JSON.parse(JSON.stringify(prev)) as MetaMaskAccount;
                    if (!applyBalances(next, results)) return prev;
                    latestData.current = next;
                    return next;
                });
            }
            results.forEach((r, i) => {
                const {key, request} = asked[i];
                if (isForgotten(request.address)) return;
                const verdict = request.coinId ? verdictFor(request) : null;
                if (r) settle.ok(key);
                else if (verdict === 'unpriced') settle.fail(key, 'There is no price to check this token against', 'unavailable');
                else if (verdict === undefined) settle.fail(key, 'The price check for this token did not go through', 'retry', !loud(key));
                else settle.fail(key, 'The network did not answer', 'retry', !loud(key));
            });
        });
    };

    /** Manual refresh of one holding. Answered at once when it loaded seconds ago. */
    const refreshMetaMaskAsset = async (assetId: string): Promise<boolean> => {
        const plan = planManual(tracker.current(), [scopeOf(assetId)], Date.now());
        tracker.pulse(plan.fresh);
        await loadBalances(plan.fetch.map(assetIdOfScope), true);
        return true;
    };

    // (those of MetaMask, and of each address of its own)
    useRetry(tracker, '', keys => {
        // (a Tron or TON address's are ChainAddressLoader's)
        const own = keys.filter(k => isAddressScope(k) && !isChainScope(k));
        if (own.length) void loadBalances(own.map(assetIdOfScope), false);
    });


    // MetaMask's accounts are kept with the wallet as they come (connecting, another account given to
    // the site), while it is open and MetaMask is on in it. Only added: an account MetaMask doesn't give
    // now (it gives one, or none while it is locked) stays.
    useEffect(() => {
        if (!keepAccounts || !loadingUserDataAllowed || !metaMaskKept || !wallet?.accounts?.length) return;
        const kept = new Set(keptAccounts);
        const added = uniqueAddresses(wallet.accounts).filter(a => !kept.has(a.toLowerCase()));
        if (added.length) keepAccounts(added);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [wallet, keptAccounts, metaMaskKept, loadingUserDataAllowed]);

    // The tokens searched for, the same for every address (its own address is put in when searched), the
    // popular ones first (see searchOrder): wait for the CoinGecko token directory — it supplies the
    // contract addresses to scan (until it is here, only the chains' own coins are read, see readFirst). Binance's coins
    // add to which are popular; without them (not loaded yet, or a region Binance doesn't answer from)
    // the top list alone says it. A search's place is kept when the list changes (see tokenPlaces).
    const {list: tokenList, popular: popularTokens, places: tokenListPlaces} = useMemo(() => {
        if (!coinGeckoCurrencies) {
            return {list: [] as BalanceRequest[], popular: 0, places: tokenPlaces([])}
        }
        const {list, popular} = searchOrder(getAllOptions(''), new Set(Object.keys(binanceCurrencies || {})));
        return {list, popular, places: tokenPlaces(list)};
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [coinGeckoCurrencies, coinGeckoTokens, binanceCurrencies])
    // the list as it is now, for a batch that was sent with an earlier one (see scanTick)
    const listNow = useRef(tokenList);
    listNow.current = tokenList;
    // Binance's coins came after the list was made: a search past its popular tokens goes back to the ones
    // that moved up among them (see popularGrew)
    const popularBefore = useRef(popularTokens);
    useEffect(() => {
        const before = popularBefore.current;
        popularBefore.current = popularTokens;
        if (before > 0 && popularTokens > before) {
            // (every saved search: the wallet's addresses may not be known yet)
            setScanState((prev: unknown) => { const states = readScanStates(prev); return popularGrew(states, Object.keys(states), before); });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [popularTokens]);
    const optionsCache = useRef<{ list: BalanceRequest[], address: string, options: BalanceRequest[] } | null>(null);
    const optionsFor = (address: string): BalanceRequest[] => {
        const cached = optionsCache.current;
        if (cached && cached.list === tokenList && cached.address === address) return cached.options;
        const options = tokenList.map(o => ({...o, address: address as `0x${string}`}));
        optionsCache.current = {list: tokenList, address, options};
        return options;
    };

    /** the networks an address's search went on without */
    const behindNow = (address: string) => behindOf(scanOf(scanStates, address), tokenList.length, Date.now(), SCAN_INTERVAL_MS,
        popularTokens, FULL_SCAN_INTERVAL_MS, tokenListPlaces);

    /** Ask a network the search went on without for its tokens again, from where it refused. */
    const catchUp = async (address: string, {chainId, at, end}: BehindPart) => {
        const options = optionsFor(address);
        const isForgotten = forgottenSince();
        /** the network's next `count` places of the list from `from` on */
        const placesFrom = (from: number, count: number) => {
            const found: number[] = [];
            for (let i = from; i < end && found.length < count; i++) if (options[i].chainId === chainId) found.push(i);
            return found;
        };
        scanning.current = true;
        try {
            const asked = placesFrom(at, batchSize);
            const last = asked[asked.length - 1] ?? end;
            /** where it is after this (null: nothing of it is missing any more) */
            let then: number | null = placesFrom(last + 1, 1)[0] ?? null;
            if (asked.length) {
                // (and the address's own balance there: does the network answer at all?)
                const {results, refused} = await fetchAllBalances([...asked.map(i => options[i]), {address: address as `0x${string}`, chainId, symbol: ''}]);
                if (isForgotten(address)) return;
                const read = results.slice(0, asked.length);
                setMetaMaskUserData(prev => {
                    const updated = JSON.parse(JSON.stringify(prev)) as MetaMaskAccount;
                    const out = applyBalances(updated, read) ? updated : prev;
                    latestData.current = out;
                    return out;
                });
                const same = `${address}|${chainId}`;
                const first = asked.findIndex((_, i) => refused.has(i));
                if (first < 0) {
                    networks.answered(chainId);
                    sameRefused.current.delete(same);
                } else {
                    const answers = refused.size <= asked.length; // (something of it all was answered)
                    networks.refused(chainId, Date.now(), first > 0);
                    const was = sameRefused.current.get(same);
                    const times = !answers ? 0 : was?.at === asked[first] ? was.times + 1 : 1;
                    then = asked[first];
                    if (times >= SAME_TOKENS_REFUSED) {
                        const beyond = asked.findIndex((_, i) => i > first && !refused.has(i));
                        then = placesFrom(beyond < 0 ? last + 1 : asked[beyond], 1)[0] ?? null;
                        console.warn(`metamask: ${chainIdToName[chainId] || chainId} doesn't read some tokens, passed by`);
                        networks.answered(chainId); // (it does, for the rest)
                        sameRefused.current.delete(same);
                    } else {
                        sameRefused.current.set(same, {at: asked[first], times});
                    }
                }
            }
            if (listNow.current === tokenList) {
                setScanState((prev: unknown) => afterCatchUp(readScanStates(prev), address, chainId, then, tokenListPlaces));
            }
        } catch (e) {
            scanPauseUntil.current = Date.now() + FAILURE_PAUSE_MS;
            setBatchSize(b => Math.max(1, Math.floor(b / 2)));
            console.log("metamask: pausing + reducing batch", e instanceof Error ? e.message : String(e));
        } finally {
            scanning.current = false;
        }
    };

    // One sweep slice per tick, of one address at a time. Resumes from the persisted cursor, backs off
    // on RPC failure, and leaves an address alone while it rests: its popular tokens are searched again
    // after half an hour, all of them after a day (no re-scan on every mount).
    const scanTick = async () => {
        if (scanning.current) return;
        if (!reading || !tokenList.length || !loadingUserDataAllowed) return;
        const now = Date.now();
        if (now < scanPauseUntil.current) return;

        // Which address, where and up to where: a half-finished sweep is resumed ONLY when still mid-list
        // and recent (last tick < half an hour ago — older means its head data has aged out); see nextScan.
        const next = nextScan(scanStates, scanAccounts, tokenList.length, now, SCAN_INTERVAL_MS,
            popularTokens, FULL_SCAN_INTERVAL_MS, tokenListPlaces);
        // a network the search went on without, once it has rested: before the long tail, after the popular tokens
        if (!next || next.index >= popularTokens) {
            for (const a of scanAccounts) {
                const part = behindNow(a).find(p => !networks.isResting(p.chainId, now));
                if (part) return catchUp(a, part);
            }
        }
        if (!next) return;
        const {address, index, until} = next;
        const options = optionsFor(address);
        const isForgotten = forgottenSince();

        scanning.current = true;
        try {
            // The next tokens, but for those of the networks it goes on without: behind already (from their place
            // on), or resting after they refused (behind from here).
            const parts = behindNow(address);
            const behindFrom = new Map(parts.map(p => [p.chainId, p.at]));
            const missed = new Map<number, number>(); // by network: the first place of it not read
            const miss = (chainId: number, at: number) => { if (at < (missed.get(chainId) ?? Infinity)) missed.set(chainId, at); };
            const slice: BalanceRequest[] = [];
            const placeOf: number[] = [];
            const size = batchSize === 2 ? 1 : batchSize;
            let nextIndex = index;
            for (; nextIndex < until && slice.length < size; nextIndex++) {
                const {chainId} = options[nextIndex];
                if (nextIndex >= (behindFrom.get(chainId) ?? Infinity)) continue;
                if (networks.isResting(chainId, now)) { miss(chainId, nextIndex); continue; }
                slice.push(options[nextIndex]);
                placeOf.push(nextIndex);
            }
            const complete = nextIndex >= options.length;
            // a search of the popular tokens alone ends at the end of them
            const ended = complete || nextIndex >= until;
            // The last batch of a pass also re-checks balances kept by their saved contract that the
            // search no longer covers, so they don't freeze (see keptOutsideSearch).
            const extra = complete
                ? keptOutsideSearch(balancesOf(latestData.current, address), options, coinGeckoCurrencies, coinGeckoTokens) : [];
            const {results, refused} = await fetchAllBalances([...slice, ...extra]);
            // the address was taken off the wallet meanwhile (and maybe put on it again): nothing of it comes back
            if (isForgotten(address)) return;
            const answering = new Set(slice.filter((_, i) => !refused.has(i)).map(r => r.chainId));
            const refusing = new Set(slice.filter((_, i) => refused.has(i)).map(r => r.chainId));
            if (!answering.size && refusing.size >= NO_CONNECTION_FROM) {
                // none answers: this batch is asked again later
                scanPauseUntil.current = Date.now() + FAILURE_PAUSE_MS;
                return;
            }
            slice.forEach((r, i) => { if (refused.has(i)) miss(r.chainId, placeOf[i]); });
            refusing.forEach(chainId => networks.refused(chainId, Date.now(), answering.has(chainId)));
            answering.forEach(chainId => { if (!refusing.has(chainId)) networks.answered(chainId); });
            // Applied to the latest balances, not a copy from when this batch started: a token
            // refreshed by hand meanwhile keeps its new amount.
            setMetaMaskUserData(prev => {
                // errored/skipped answers (null) keep their rows; confirmed zeros drop them
                const updated = JSON.parse(JSON.stringify(prev)) as MetaMaskAccount;
                const changed = applyBalances(updated, results);
                // a whole pass of this address is done: drop its balances the pass no longer covers and
                // that can't be checked any other way (see withoutUncheckable). Not while the contracts
                // of the coins the directory leaves out are missing (not loaded yet, or the browser
                // couldn't keep them): a balance saved without its contract may be checkable there.
                const cleaned = complete && coinGeckoTokens
                    ? withoutUncheckable(balancesOf(updated, address), options, coinGeckoCurrencies, coinGeckoTokens) : null;
                if (cleaned) {
                    Object.keys(balancesOf(updated, address)).forEach(k => delete updated[k]);
                    Object.assign(updated, cleaned);
                }
                const out = cleaned || changed ? updated : prev;
                latestData.current = out;
                return out;
            });

            // (the list changed meanwhile: where this batch ends is a place in the old one. The search goes on
            // where it is now, and this slice is searched again)
            if (listNow.current === tokenList) {
                setScanState((prev: unknown) => afterBatch(readScanStates(prev), address, nextIndex, complete, Date.now(), ended,
                    tokenListPlaces, popularTokens, index, behindAfter(parts, missed, tokenListPlaces)));
            }
            if (complete) {
                console.log(`metamask scan complete: ${options.length} tokens`);
            } else if (index === 0) {
                console.log(`metamask scan: sweeping ${until} of ${options.length} tokens`);
            }
            if (batchSize < BATCH_SIZE) {
                setBatchSize(b => Math.min(BATCH_SIZE, b * 2));
            }
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            scanPauseUntil.current = Date.now() + FAILURE_PAUSE_MS;
            setBatchSize(b => Math.max(1, Math.floor(b / 2)));
            if (message !== REDUCE_BATCH_SIZE_ERROR) {
                console.log("metamask: pausing + reducing batch", message)
            }
        } finally {
            scanning.current = false;
        }
    };

    useInterval(
        () => { scanTick().catch(e => console.warn(e)); },
        (reading && loadingUserDataAllowed) ? REQUEST_DELAY_MS : null
    );

    // Until the coin directory is here (the first visit on a device, CoinGecko not giving it yet) there is no
    // list of tokens to search, but the chains' own coins have no contract to look up: they are read
    // meanwhile, so an address shows them at once. The search itself, and its saved place, begin once the
    // directory is here. (Not while the one saved here is being read: the search reads them first anyway.)
    const firstReadAt = useRef(new Map<string, number>());
    const readFirst = async () => {
        if (coinGeckoCurrencies) return;
        const now = Date.now();
        const due = scanAccounts.filter(a => !within(firstReadAt.current.get(a), now, FIRST_READ_GAP_MS));
        if (!due.length) return;
        due.forEach(a => firstReadAt.current.set(a, now));
        const isForgotten = forgottenSince();
        const {results} = await fetchAllBalances(due.flatMap(nativeRequests));
        // (an address taken off the wallet meanwhile: nothing of it comes back)
        const kept = results.map(r => (r && !isForgotten(r.address) ? r : null));
        setMetaMaskUserData(prev => {
            const updated = JSON.parse(JSON.stringify(prev)) as MetaMaskAccount;
            const out = applyBalances(updated, kept) ? updated : prev;
            latestData.current = out;
            return out;
        });
    };
    useInterval(
        () => { readFirst().catch(e => console.warn(e)); },
        (reading && loadingUserDataAllowed && !isDemoMode && savedListRead && !coinGeckoCurrencies) ? REQUEST_DELAY_MS : null
    );

    // Holdings that can be re-fetched on their own: the token's contract was saved with it, or is in the
    // CoinGecko directory or its left-out coins for that chain (or it's the chain's own coin). A balance found
    // under an older directory (a token renamed since, or a bridged copy the directory no longer lists for that
    // chain) can't.
    const refreshableIds = useMemo(() => {
        const ids = new Set<string>();
        if (isDemoMode) {
            (metaMaskAssets || []).forEach(a => ids.add(a.id));
            return ids;
        }
        // (only the wallet's addresses: balances kept of another, not shown, aren't read again either)
        const listed = new Set(scanAccounts);
        Object.entries(metaMaskUserData).filter(([address]) => listed.has(address.toLowerCase()))
            .forEach(([, bySymbol]) => Object.values(bySymbol).forEach(byChain =>
                Object.values(byChain).forEach(b => { if (requestForBalance(b)) ids.add(balanceAssetId(b)); })));
        return ids;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isDemoMode, metaMaskAssets, metaMaskUserData, scanAccounts, coinGeckoCurrencies, coinGeckoTokens]);
    /** the holding can be refreshed on its own */
    const metaMaskRefreshable = (assetId: string) => refreshableIds.has(assetId);

    /** Manual refresh of one source (MetaMask's, or an address's own), or of all of them: every holding
     *  already found is read again, and the popular tokens are searched for what came since (a token just
     *  received shows up then, not after the search's rest). The search of all of them keeps its schedule. */
    const refreshMetaMask = (sourceKey?: string): Promise<void> => {
        // (asked for before loading is allowed too, as the wallet opens: it begins once it is. Locked, there is
        // no saved search to ask it of)
        if (!isDemoMode) {
            const asked = scanAccounts.filter(a => !sourceKey || sourceOf(a) === sourceKey);
            setScanState((prev: unknown) => askPopular(readScanStates(prev), asked, Date.now(), ASK_GAP_MS));
        }
        const ids = (metaMaskAssets || [])
            .filter(a => !sourceKey || (a.address ? sourceOf(a.address) : METAMASK) === sourceKey)
            .map(a => a.id).filter(metaMaskRefreshable);
        const plan = planManual(tracker.current(), ids.map(scopeOf), Date.now());
        tracker.pulse(plan.fresh);
        return loadBalances(plan.fetch.map(assetIdOfScope), true);
    };

    // The tokens already found are read again once the wallet opens, then every now and then: a whole
    // search takes longer than most visits. Not before one has been done (it reads them as it goes);
    // what failed is left to its retry.
    const searched = scanAccounts.some(a => wentThrough(scanOf(scanStates, a)));
    const readKnown = () => {
        const status = tracker.current();
        const now = Date.now();
        const due = [...refreshableIds].filter((id) => dueForPoll(stateOf(status, scopeOf(id)), now, KNOWN_INTERVAL_MS));
        if (due.length) void loadBalances(due, false);
    };
    useInterval(readKnown, !isDemoMode && loadingUserDataAllowed && reading && searched && coinGeckoCurrencies
        ? REQUEST_DELAY_MS : null);

    // tokens that went away take their refresh state with them
    const assetScopes = (metaMaskAssets || []).map(a => scopeOf(a.id)).join('\n');
    useEffect(() => {
        const scopes = new Set(assetScopes.split('\n'));
        tracker.forget(k => isAddressScope(k) && !isChainScope(k) && !scopes.has(k));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [assetScopes]);

    // The token search (it goes on while any address is on the wallet's list, MetaMask on or off): null when
    // idle (every address finished recently, none listed, the wallet locked); else how far it is.
    const searchOf = (accounts: string[]): MetaMaskScanProgress | null => !isDemoMode && loadingUserDataAllowed && reading
        ? scanProgress(scanStates, accounts, tokenList.length, Date.now(), SCAN_INTERVAL_MS, FULL_SCAN_INTERVAL_MS,
            popularTokens, tokenListPlaces) : null;
    /** how far the search of the popular tokens is that a click on refresh asked for */
    const askedOf = (accounts: string[]): MetaMaskScanProgress | null => !isDemoMode && loadingUserDataAllowed && reading
        ? askedProgress(scanStates, accounts, tokenList.length, Date.now(), SCAN_INTERVAL_MS, popularTokens) : null;
    /** an address never searched, while there is no list of tokens to search it by */
    const waitingOf = (accounts: string[]): MetaMaskScanProgress | null => !isDemoMode && loadingUserDataAllowed && reading
        && !coinGeckoCurrencies && accounts.some(a => !wasSearched(scanOf(scanStates, a))) ? {done: 0, total: 0, waiting: true} : null;
    /** any of them */
    const shownSearchOf = (accounts: string[]) => searchOf(accounts) ?? askedOf(accounts) ?? waitingOf(accounts);
    const metaMaskScan = searchOf(scanAccounts);

    // Each address is a source of its own in the history, MetaMask's too (see historySource): for each,
    // whether its balances are all there are. (The demo's samples are MetaMask's.)
    const ready = !!coinGeckoCurrencies;
    const isRead = (a: string) => wasSearched(scanOf(scanStates, a));
    const historyState = (accounts: string[], own: AssetDTO[]): MetaMaskState => ({
        ready,
        // every token of its addresses was looked for; before the first pass of each is done some are
        // still missing
        searched: accounts.length > 0 && accounts.every(a => wasSearched(scanOf(scanStates, a))),
        tokens: own.map(a => a.id).filter(id => refreshableIds.has(id)).map(scopeOf),
        unchecked: own.map(a => a.id).filter(id => !refreshableIds.has(id)),
        // searched before (what was found is shown)
        asRead: accounts.length > 0 && accounts.every(isRead),
    });
    const addressSources: AddressSource[] = isDemoMode
        ? [...new Set((metaMaskAssets || []).map(a => a.address ? addressSourceKey(a.address) : METAMASK))].map(key =>
            ({key, state: historyState([], (metaMaskAssets || []).filter(a => (a.address ? addressSourceKey(a.address) : METAMASK) === key))}))
        : scanAccounts.map(a => ({key: addressSourceKey(a), state: historyState([a], (metaMaskAssets || []).filter(h => h.address === a))}));

    // On the dashboard the addresses MetaMask gives here are MetaMask's (one source), each other one its
    // own: a source's addresses, the refresh scopes its button shows, and how far their search is.
    const accountsOf = (sourceKey: string) => scanAccounts.filter(a => sourceOf(a) === sourceKey);
    /** the parts of a source's refresh state: its addresses' (MetaMask's in the demo) */
    const scopesOf = (sourceKey: string): string[] => isDemoMode ? [sourceKey] : accountsOf(sourceKey).map(addressSourceKey);
    /** how far the search of a source's tokens is; null when none is going on */
    const searchOfSource = (sourceKey: string) => shownSearchOf(accountsOf(sourceKey));
    /** how far the search of one address's tokens is, whichever source it is counted under */
    const searchOfAddress = (address: string) => shownSearchOf(scanAccounts.filter(a => a === address.toLowerCase()));
    /** the same for a source that shows nothing: its first search (an address just added: nothing is known of
     *  it yet), or one a click on refresh asked for */
    const awaitedSearchOf = (sourceKey: string) => {
        const accounts = accountsOf(sourceKey);
        return (accounts.some(a => wasSearched(scanOf(scanStates, a))) ? null : searchOf(accounts)) ?? askedOf(accounts)
            ?? waitingOf(accounts);
    };

    /** an address's tokens were looked for, and what was found is shown: one that shows none has none */
    const addressRead = (address: string) => isDemoMode || isRead(address.toLowerCase());

    /** what to say, quietly, of an address whose search went on without some networks: they don't answer, and what
     *  it holds there may be missing; null: nothing (nor while the search goes on, or for a refusal or two) */
    const noteOf = (address: string): string | null => {
        const a = address.toLowerCase();
        if (isDemoMode || !scanAccounts.includes(a) || searchOf([a])) return null;
        const names = behindNow(a)
            .filter(p => !wasSearched(scanOf(scanStates, a)) || networks.timesRefused(p.chainId) >= TOLD_FROM)
            .map(p => chainIdToName[p.chainId] || String(p.chainId));
        if (!names.length) return null;
        const listed = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
        return `Not all tokens on ${listed} are checked yet: ${names.length > 1 ? 'the networks aren’t' : 'the network isn’t'} answering. The app keeps asking.`;
    };

    // Forget the cached balances and scan progress (a new wallet replaced the old one). The answers still
    // on their way for the old one's addresses don't land in the new one (those it has too are searched
    // from the start, see timesForgotten).
    const clearMetaMaskData = () => {
        scanAccounts.forEach(forget);
        setMetaMaskUserData({} as MetaMaskAccount);
        setScanState({});
    };

    // Search all the tokens of every address again, from their start, without waiting for the day's rest
    // to end (asked for in Settings → Addresses).
    const searchAllMetaMaskTokens = () => {
        setScanState((prev: unknown) => searchAllAgain(readScanStates(prev), scanAccounts));
    };

    // Forget one address's cached balances and token search (it was taken off the wallet).
    const forgetMetaMaskAddress = (address: string) => {
        forget(address);
        setMetaMaskUserData(prev => withoutAddress(prev || {}, address) as MetaMaskAccount);
        setScanState((prev: unknown) => withoutAddress(readScanStates(prev), address));
    };

    return {
        clearMetaMaskData,
        forgetMetaMaskAddress,
        searchAllMetaMaskTokens,
        metaMaskSettingsEnabled: metaMaskKept,
        metaMaskAssets,
        refreshMetaMaskAsset,
        refreshMetaMask,
        metaMaskRefreshable,
        metaMaskScan,
        addressSources,
        scopesOf,
        searchOfSource,
        searchOfAddress,
        awaitedSearchOf,
        addressRead,
        noteOf,
        metaMaskWallet: wallet,
        /** the accounts counted under MetaMask's on this visit, as the dashboard counts them: those it
         *  gives, or until it answers, those it gave last time */
        metaMaskGiven: given,
        metaMaskHandleConnect: handleConnect,
        metaMaskHasProvider: hasProvider,
    }
}

export const formatBalance = (rawBalance: string) => {
    return String(parseInt(rawBalance) / 1000000000000000000)
}
