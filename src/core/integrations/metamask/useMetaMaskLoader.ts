import {useEffect, useMemo, useRef, useState} from "react";
import UserData from "../../domain/UserData";
import {AddressBalanceResult, MetaMaskAccount} from "./MetaMaskWallet";
import useInterval from "../../utils/useInterval";
import {RefreshTracker, useRetry, useScopedRunner} from "../../refresh/useRefreshTracker";
import {dueForPoll, planManual, stateOf} from "../../refresh/refreshState";
import {DEMO_REFRESH_MS} from "../../refresh/demo";
import {addressScope, assetIdOfAddressScope, isAddressScope, isChainScope, METAMASK, metaMaskScope} from "../../refresh/scopeKeys";
import StorageFactory from "../../domain/StorageFactory";
import AssetDTO, {crypto} from "../../domain/AssetDTO";
import {chainIdToName} from "./MetaMaskChains";
import BinanceCurrencyResponse from "../binance/BinanceCurrencyResponse";
import CoinGeckoCurrencyResponse from "../coingecko/CoinGeckoCurrencyResponse";
import {CoinGeckoTokenIndex} from "../coingecko/tokenIndex";
import type {MetaMaskState} from "../../history/snapshot";
import {createDemoAddressAssets, createDemoMetamaskAssets} from "../../utils/DemoAssetsGenerator";
import {afterBatch, afterCatchUp, askedProgress, askPopular, balancesOf, behindAfter, behindOf, BehindPart, nextScan, popularGrew, readScanStates, scanOf, scanProgress, searchAllAgain, tokenPlaces, uniqueAddresses, wasSearched, wentThrough, withoutAddress} from "./scanQueue";
import {searchOrder} from "./searchOrder";
import {RestingNetworks} from "./networkRefusal";
import {addressesByWallet, addressLabel, addressSourceKey, trackedAddresses} from "./walletAddresses";
import {errorKind} from "../../utils/errorKind";
import {connectedWallets} from "./browserWallets";
import useBrowserWallets from "./useBrowserWallets";
import useBalanceReader, {REDUCE_BATCH_SIZE_ERROR} from "./useBalanceReader";
import {applyBalances, balanceAssetId, BalanceRequest, balanceRequestFor, keptOutsideSearch, nativeRequests, searchOptions, withoutUncheckable} from "./balanceRequests";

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
    /** not a search: a Tron or TON address read in one answer (see useChainAddressLoader), on its way; or why it
     *  couldn't be (`failed`) and when it is asked again */
    reading?: { network: string; failed?: string; retryAt?: number };
}

export default function useMetaMaskLoader(
    isDemoMode: boolean,
    loadingUserDataAllowed: boolean,
    binanceCurrencies: { [symbol: string]: BinanceCurrencyResponse } | null,
    coinGeckoCurrencies: { [symbol: string]: CoinGeckoCurrencyResponse } | null,
    coinGeckoTokens: CoinGeckoTokenIndex | null,
    storageFactory: StorageFactory,
    userData: UserData,
    tracker: RefreshTracker,
    /** false in the demo: no wallet in the browser is looked for or asked anything (not even which account is
     *  connected), and no site permission is given to one */
    providerAllowed = true,
    /** put these accounts on the wallet's list of addresses (it goes into its backups): the accounts
     *  the wallets in the browser give this site that aren't on it yet */
    keepAccounts?: (accounts: string[]) => void,
    /** the coin directory saved on this device was read (or there is none): until then it may yet be here */
    savedListRead = true,
) {

    // The wallets in this browser (MetaMask, Rabby…): those here, and the accounts the connected ones give this site
    const metaMaskKept = !!userData.settings?.metaMask?.enabled;
    const savedWallets = useMemo(() => connectedWallets(userData.settings),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [userData.settings?.metaMask, userData.settings?.browserWallets]);
    const {wallets: walletsHere, searched: walletsSearched, accounts: walletAccounts, givenBy: walletGiven, connect: connectWallet} =
        useBrowserWallets({storageFactory, allowed: providerAllowed, connected: savedWallets, keep: !isDemoMode && loadingUserDataAllowed});
    /** the connected ones, as they call themselves now where they are here */
    const walletsOn = useMemo(() => savedWallets.map((w) => walletsHere.find((here) => here.key === w.key) ?? w), [savedWallets, walletsHere]);

    // the balances asked, read of the networks (see useBalanceReader)
    const {fetchAllBalances, verdictFor} = useBalanceReader(coinGeckoCurrencies);

    const requestForBalance = (b: AddressBalanceResult): BalanceRequest | null =>
        balanceRequestFor(b, coinGeckoCurrencies, coinGeckoTokens);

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


    // The addresses searched: the wallet's (in its backups too, so a wallet opened on a device without MetaMask
    // or another such wallet goes on), and those the connected ones give this site now. In lower case, as MetaMask
    // gives them: one kept in mixed case (an edited backup) whose checksum is wrong would be refused by
    // the token reads (viem checks it), and no token of it would ever be found. They are read whether
    // MetaMask is on or not: switched off, its addresses are the wallet's own.
    // (EVM ones: Tron's and TON's are read by useChainAddressLoader)
    const tracked = useMemo(() => trackedAddresses(userData.settings).filter(a => a.network === 'evm'),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [userData.settings?.addresses, userData.settings?.metaMask?.accounts]);
    const keptAccounts = useMemo(() => tracked.map(a => a.address), [tracked]);
    /** the accounts the connected wallets give now */
    const accountsNow = useMemo(() => uniqueAddresses(savedWallets.flatMap(w => walletAccounts[w.key] ?? [])).map(a => a.toLowerCase()),
        [savedWallets, walletAccounts]);
    const scanAccounts = useMemo(() => uniqueAddresses([...keptAccounts, ...accountsNow]), [keptAccounts, accountsNow]);
    // Those counted under a wallet in the browser: given by it here, while it is on (until it has answered on this
    // visit, those it gave last time). Each of the others is a source of its own (see walletAddresses).
    const givenNow = JSON.stringify(walletsOn.map(w => walletGiven(w.key)));
    const inWallets = useMemo(() => {
        const given = JSON.parse(givenNow) as string[][];
        return addressesByWallet(walletsOn.map((wallet, i) => ({wallet, enabled: true, given: given[i]})));
    }, [walletsOn, givenNow]);
    const names = useMemo(() => new Map(tracked.map(a => [a.address, a.name])), [tracked]);
    /** the source an address's balances are counted under */
    const sourceOf = (address: string) => inWallets.get(address.toLowerCase())?.key ?? addressSourceKey(address);
    const reading = scanAccounts.length > 0;
    /** a holding's refresh scope: under its address (its id ends with it), whichever source counts it, so
     *  that it never changes; the demo's samples of MetaMask's have no address, and are under MetaMask */
    const scopeOf = (assetId: string) => isDemoMode && !assetId.startsWith('metamask ') ? metaMaskScope(assetId)
        : addressScope(addressSourceKey(assetId.slice(assetId.lastIndexOf(' ') + 1)), assetId);

    // a demo session gets one sample set of tokens when it opens (see useBinanceLoader), not a new one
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
            const wallet = inWallets.get(address);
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
                wallet?.key === METAMASK,
            );
            if (wallet && wallet.key !== METAMASK) asset.wallet = wallet;
            asset.address = address;
            asset.addressName = addressLabel(address, names.get(address));
            asset.chainId = balance.chainId;
            return asset;
        })
        // All inputs the memo reads: with only metaMaskUserData here, it froze on the first render
        // (demo mode not on yet / binanceCurrencies still null) and stayed [] until balances changed.
    }, [isDemoMode, metaMaskKept, demoAssets, binanceCurrencies, reading, scanAccounts, inWallets, names, metaMaskUserData])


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
        // (a Tron or TON address's are useChainAddressLoader's)
        const own = keys.filter(k => isAddressScope(k) && !isChainScope(k));
        if (own.length) void loadBalances(own.map(assetIdOfScope), false);
    });


    // The accounts of the wallets in the browser are kept with this wallet as they come (connecting, another account
    // given to the site), while it is open and they are on in it. Only added: an account such a wallet doesn't give
    // now (it gives one, or none while it is locked) stays.
    useEffect(() => {
        if (!keepAccounts || !loadingUserDataAllowed) return;
        const kept = new Set(keptAccounts);
        const added = accountsNow.filter(a => !kept.has(a));
        if (added.length) keepAccounts(added);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [accountsNow, keptAccounts, loadingUserDataAllowed]);

    // The tokens searched for, the same for every address (its own address is put in when searched), the
    // popular ones first (see searchOrder): wait for the CoinGecko token directory — it supplies the
    // contract addresses to scan (until it is here, only the chains' own coins are read, see readFirst). Binance's coins
    // add to which are popular; without them (not loaded yet, or a region Binance doesn't answer from)
    // the top list alone says it. A search's place is kept when the list changes (see tokenPlaces).
    const {list: tokenList, popular: popularTokens, places: tokenListPlaces} = useMemo(() => {
        if (!coinGeckoCurrencies) {
            return {list: [] as BalanceRequest[], popular: 0, places: tokenPlaces([])}
        }
        const {list, popular} = searchOrder(searchOptions('', coinGeckoCurrencies, coinGeckoTokens), new Set(Object.keys(binanceCurrencies || {})));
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
            console.warn("metamask: pausing + reducing batch:", errorKind(e));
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
            if (batchSize < BATCH_SIZE) {
                setBatchSize(b => Math.min(BATCH_SIZE, b * 2));
            }
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            scanPauseUntil.current = Date.now() + FAILURE_PAUSE_MS;
            setBatchSize(b => Math.max(1, Math.floor(b / 2)));
            if (message !== REDUCE_BATCH_SIZE_ERROR) {
                console.warn("metamask: pausing + reducing batch:", errorKind(e))
            }
        } finally {
            scanning.current = false;
        }
    };

    useInterval(
        () => { scanTick().catch(e => console.warn('metamask: the search failed:', errorKind(e))); },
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
        () => { readFirst().catch(e => console.warn('metamask: the balances could not be read:', errorKind(e))); },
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
        /** the wallets in the browser: those here (connected or not), those connected, first the one connected first */
        walletsHere,
        walletsSearched,
        walletsOn,
        /** the accounts each gives now, of those that have answered */
        walletAccounts,
        /** the accounts counted under one on this visit, as the dashboard counts them: those it gives, or until it
         *  answers, those it gave last time */
        walletGiven,
        connectWallet,
    }
}
