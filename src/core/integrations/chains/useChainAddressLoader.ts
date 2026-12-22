// integrations/chains/useChainAddressLoader.ts — the balances of the wallet's Tron, TON, Bitcoin, Litecoin and Solana addresses
// (and its Bitcoin and Litecoin keys: see utxoKeys): read once it opens, every ten minutes after that, and when asked
// (a click on refresh). Each address is a source of its own, as an EVM address is (see useMetaMaskLoader): its group on
// the dashboard, its line in the history. Its holdings are all read at once, so one refresh scope covers them (see
// chainScope). What was read is kept on this device, not in the wallet's backups: it is read again on another.
//
// Each network's addresses are read one after another, and every server is asked in turn, a moment between its
// requests (see paced and esplora); the networks' at the same time: a key's long read holds no other network's back.
import axios from "axios";
import {useEffect, useMemo, useRef} from "react";
import UserData, {TrackedAddress} from "../../domain/UserData";
import AssetDTO, {crypto} from "../../domain/AssetDTO";
import StorageFactory from "../../domain/StorageFactory";
import BinanceCurrencyResponse from "../binance/BinanceCurrencyResponse";
import CoinGeckoCurrencyResponse from "../coingecko/CoinGeckoCurrencyResponse";
import {RefreshTracker, useRetry, useScopedRunner} from "../../refresh/useRefreshTracker";
import {dueForPoll, planManual, retryAt, stateOf} from "../../refresh/refreshState";
import {addressSourceKey, assetIdOfAddressScope, chainScope, isChainHolding, isChainScope} from "../../refresh/scopeKeys";
import useInterval from "../../utils/useInterval";
import {DEMO_REFRESH_MS} from "../../refresh/demo";
import {createDemoChainBalances} from "../../utils/DemoAssetsGenerator";
import type {MetaMaskState} from "../../history/snapshot";
import type {AddressSource, MetaMaskScanProgress} from "../metamask/useMetaMaskLoader";
import {addressLabel, trackedAddress, trackedAddresses} from "../metamask/walletAddresses";
import {CHAIN_IDS, CHAIN_NAMES, ChainNetwork} from "./chainAddresses";
import {ChainBalance, ChainRead, ChainReadError, chainTokens, failure, readTon, readTron, tronDecimals} from "./readChains";
import {Esplora, readUtxo, ServerChoice, UtxoFinds, UtxoFound, UtxoRead} from "./readUtxo";
import {inTime} from "../answerTime";
import type {UtxoNetwork} from "./utxoKeys";
import {readJupiter, readNode, SolanaRead} from "./readSolana";

/** What was read of each address (by its key, see keyOf): when, its balances, and whether its tokens were all
 *  told then (none are without the coin directory; a TRC-20 token whose decimals didn't come isn't). A Bitcoin
 *  or Litecoin key's: what was found of it on each network (see readUtxo; one network's alone, as it was kept
 *  before keys were read on both), and when it was last read on the network it isn't on the list as. A Solana
 *  address's: the accounts of its tokens (account → mint: read by the node when Jupiter doesn't answer, see
 *  readSolana), when Jupiter last gave them all with the coin directory here, and whether all were kept then. */
export type ChainData = { [key: string]: {
    readAt: number; balances: ChainBalance[]; tokensRead?: boolean; found?: UtxoFinds | UtxoFound; otherCheckedAt?: number;
    accounts?: { [account: string]: string }; listedAt?: number; wholeList?: false;
} };

/** What was found of a key on each network, as kept (`network`: the one it is on the list as). */
const findsOf = (found: UtxoFinds | UtxoFound | undefined, network: string): UtxoFinds | undefined =>
    found && Array.isArray((found as UtxoFound).kinds) ? {[network]: found as UtxoFound} : found as UtxoFinds | undefined;

/** How often an address is read again. */
export const CHAIN_READ_EVERY = 10 * 60_000;
/** How often what is due is looked for (one address at a time: the APIs answer a browser without a key slowly). */
const TICK_MS = 2_000;
/** TronGrid's keyless limit (credits a second) is soon reached, by an account's request as by a token's
 *  decimals (a contract call): each request is 1.5 s after the one before, the next address's account too; once
 *  it asks to wait, not before it says (5 s, and a little). */
export const TRONGRID_GAP_MS = 1_500;
const TRONGRID_PAUSE_MS = 6_000;
/** A token whose contract answered this many times that it has no decimals (see tronDecimals: not a request
 *  that failed) isn't waited for any more on this visit: it is left out, as it can't be told without them. (Only
 *  one never read can be: one read before has its decimals kept.) */
const GIVE_UP_AFTER = 3;
/** A request a server is given after the one before (blockstream answers many in a row; mempool.space soon
 *  asks to wait; litecoinspace, as little as it is asked, the better), and how long it is left once it asks. */
const ESPLORA_GAP_MS: { [host: string]: number } = {
    'https://blockstream.info/api': 250, 'https://mempool.space/api': 700, 'https://litecoinspace.org/api': 600,
};
const ESPLORA_PAUSE_MS = 10_000;
/** Jupiter's keyless limit is shared by every device of the network: five at once, then one in two seconds. Each
 *  request a little more than that after the one before; once it asks to wait, a minute without it (the node reads
 *  what it can meanwhile, see readSolana). The node: as often as it is needed, a moment apart. */
export const JUPITER_GAP_MS = 2_500;
const JUPITER_PAUSE_MS = 60_000;
const SOLANA_NODE_GAP_MS = 500;
const SOLANA_NODE_PAUSE_MS = 10_000;
/** A Solana address whose tokens Jupiter hasn't given for this long: it is said that new ones aren't looked for
 *  (those it gave are still read, by the node). */
export const UNLISTED_FOR_MS = 24 * 3_600_000;
/** How many times one request of a key's read is asked, as the server asks to wait, before the read fails. */
const ESPLORA_TRIES = 3;
/** One that didn't answer (in time, or with an error of its own: litecoinspace fails a third of its answers at
 *  times, its Cloudflare not reaching it) is asked again this many times, a moment after: a key's read is many
 *  requests, and one failed would fail it all. */
const ESPLORA_AGAIN = 6;
const ESPLORA_AGAIN_MS = 1_500;
const ESPLORA_ANSWER_MS = 6_000;
/** A key that may be either's (xpub, ypub, zpub) with no history on the other network than the one it is on the
 *  list as is read there too this often (and when asked, by hand); once it has one there, each time. */
export const OTHER_NETWORK_LOOK_EVERY = 60 * 60_000;
/** The servers each network is read from, as said when it fails (one the error doesn't name itself). */
const SERVICE: { readonly [network in ChainNetwork]: string } =
    {tron: 'TronGrid', ton: 'tonapi', bitcoin: 'blockstream.info', litecoin: 'litecoinspace.org', solana: 'Jupiter'};
/** A network with no tokens: what it holds is all told without the coin directory. */
const NO_TOKENS = new Map<string, string>();

const keyOf = (address: string) => address.toLowerCase();
/** A holding's id: "chain <SYMBOL> <network> <address>", as an EVM address's ("metamask USDT Base 0x…"). */
export const chainAssetId = (b: Pick<ChainBalance, 'symbol' | 'network' | 'address'>) =>
    `chain ${b.symbol} ${CHAIN_NAMES[b.network]} ${b.address}`;
/** The address a holding's id ends with. */
const addressOfId = (assetId: string) => assetId.slice(assetId.lastIndexOf(' ') + 1);

/** The balances read now, put in place of those kept: the network's own coin always; the tokens only when they
 *  could be told (the coin directory was here), else those kept stay, as do those of the tokens `missed`. Empty
 *  ones go. */
export function withRead(kept: ChainBalance[] | undefined, read: ChainRead, tokensTold: boolean): ChainBalance[] {
    const coin = read.balances.filter(b => !b.token);
    const keptTokens = (kept || []).filter(b => b.token);
    const tokens = tokensTold
        ? [...read.balances.filter(b => b.token), ...keptTokens.filter(b => read.missed.includes(b.token as string))]
        : keptTokens;
    return [...coin, ...tokens].filter(b => b.value !== '0');
}

export default function useChainAddressLoader(
    isDemoMode: boolean,
    loadingUserDataAllowed: boolean,
    binanceCurrencies: { [symbol: string]: BinanceCurrencyResponse } | null,
    coinGeckoCurrencies: { [symbol: string]: CoinGeckoCurrencyResponse } | null,
    storageFactory: StorageFactory,
    userData: UserData,
    tracker: RefreshTracker,
    /** a key's history was found on the other network alone, not the one it is on the list as (see readUtxo) */
    onNetwork: (address: string, network: TrackedAddress['network']) => void = () => undefined,
) {
    const [saved, setSaved] = storageFactory.createStorage<ChainData>("chainAddressData", () => ({}));
    const data: ChainData = useMemo(() => (saved && typeof saved === 'object' ? saved : {}), [saved]);
    const latest = useRef(data);
    latest.current = data;

    const addresses = useMemo(() =>
            trackedAddresses(userData.settings).filter((a): a is typeof a & { network: ChainNetwork } => a.network !== 'evm'),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [userData.settings?.addresses]);
    const reading = !isDemoMode && loadingUserDataAllowed && addresses.length > 0;

    const tokens = useMemo(() => ({tron: chainTokens(coinGeckoCurrencies, 'tron'), ton: chainTokens(coinGeckoCurrencies, 'ton'),
        bitcoin: NO_TOKENS, litecoin: NO_TOKENS, solana: chainTokens(coinGeckoCurrencies, 'solana')}), [coinGeckoCurrencies]);
    const tokensNow = useRef(tokens);
    tokensNow.current = tokens;

    // Every TronGrid request, one after another (see TRONGRID_GAP_MS): not before the gap after the last one, nor
    // while it asked to wait
    const lastAsked = useRef(0);
    const busyUntil = useRef(0);
    const paced = async <T, >(ask: () => Promise<T>): Promise<T> => {
        const wait = Math.max(lastAsked.current + TRONGRID_GAP_MS, busyUntil.current) - Date.now();
        if (wait > 0) await new Promise(r => setTimeout(r, wait));
        lastAsked.current = Date.now();
        try {
            return await ask();
        } catch (e) {
            if (e instanceof ChainReadError && e.busy) busyUntil.current = Date.now() + TRONGRID_PAUSE_MS;
            throw e;
        }
    };
    // Jupiter's requests and the Solana node's, each one after another (see JUPITER_GAP_MS); not Jupiter while it
    // asked to wait (the node is asked instead, at once)
    const jupiter = useRef({last: 0, busyUntil: 0});
    const node = useRef({last: 0, busyUntil: 0});
    const pacedBy = (at: typeof jupiter, gap: number, pause: number, failWhileBusy: boolean) => async <T, >(ask: () => Promise<T>): Promise<T> => {
        if (failWhileBusy && Date.now() < at.current.busyUntil) throw new ChainReadError(true, 'Jupiter asked to wait', false, 'Jupiter');
        const wait = Math.max(at.current.last + gap, at.current.busyUntil) - Date.now();
        if (wait > 0) await new Promise(r => setTimeout(r, wait));
        at.current.last = Date.now();
        try {
            return await ask();
        } catch (e) {
            if (e instanceof ChainReadError && e.busy) at.current.busyUntil = Date.now() + pause;
            throw e;
        }
    };
    const pacedJupiter = pacedBy(jupiter, JUPITER_GAP_MS, JUPITER_PAUSE_MS, true);
    const pacedNode = pacedBy(node, SOLANA_NODE_GAP_MS, SOLANA_NODE_PAUSE_MS, false);
    /** A Solana address: by Jupiter; where it doesn't answer, by the node, its SOL and the tokens Jupiter gave
     *  before (none ever given with the coin directory here, or not all of their accounts kept: what is read isn't
     *  all, and Jupiter is asked again with the retry). */
    const readSolana = async (address: string, told: Map<string, string> | null,
                              had: ChainData[string] | undefined): Promise<SolanaRead> => {
        try {
            return await readJupiter(address, told, pacedJupiter);
        } catch (e) {
            const byNode = await readNode(address, told, had?.accounts ?? {}, pacedNode).catch(() => { throw e; });
            return had?.listedAt && had.wholeList !== false ? byNode
                : {...byNode, failure: e instanceof ChainReadError ? e : failure(e, 'Jupiter')};
        }
    };

    // a TRC-20 token's decimals never change: asked once per visit, or taken from what was read before; not
    // while TronGrid asks to wait (the token is missed: asked with the retry, not waited for here, which would
    // hold every address's read behind it); one whose contract said GIVE_UP_AFTER times it has none, never
    // again on this visit (null)
    const decimals = useRef(new Map<string, number>());
    const misses = useRef(new Map<string, number>());
    const decimalsOf = async (contract: string, owner: string): Promise<number | null> => {
        const known = decimals.current.get(contract)
            ?? Object.values(latest.current).flatMap(e => e?.balances || []).find(b => b.token === contract)?.decimals;
        if (known !== undefined) return known;
        if ((misses.current.get(contract) ?? 0) >= GIVE_UP_AFTER) return null;
        if (Date.now() < busyUntil.current) throw new ChainReadError(true, 'TronGrid asked to wait');
        try {
            const asked = await paced(() => tronDecimals(contract, owner));
            decimals.current.set(contract, asked);
            return asked;
        } catch (e) {
            if (e instanceof ChainReadError && e.final) misses.current.set(contract, (misses.current.get(contract) ?? 0) + 1);
            throw e;
        }
    };

    // Every request of an esplora server (Bitcoin's, Litecoin's), one after another: not before its gap after the
    // last one, nor while it asked to wait; one it asked to wait for, or that didn't answer, asked again then (a key's
    // read is many) where it is the network's last server (`again`: else the next one is asked at once). Not asked
    // on once the read it is of stopped.
    const hosts = useRef(new Map<string, { tail: Promise<unknown>; last: number; busyUntil: number }>());
    // (the server of each network asked first: one asked instead of the first that didn't answer, for a while)
    const choice = useRef<ServerChoice>({});
    const esplora = (host: string, path: string, again: boolean, stopped: () => boolean): Promise<unknown> => {
        const h = hosts.current.get(host) ?? {tail: Promise.resolve(), last: 0, busyUntil: 0};
        hosts.current.set(host, h);
        const asked = h.tail.catch(() => undefined).then(async () => {
            for (let busy = 0, failed = 0; ;) {
                const wait = Math.max(h.last + (ESPLORA_GAP_MS[host] ?? 1_000), h.busyUntil) - Date.now();
                if (wait > 0) await new Promise(r => setTimeout(r, wait));
                if (stopped()) throw new ChainReadError(false, 'Not read');
                h.last = Date.now();
                try {
                    return (await axios.get(host + path, inTime(ESPLORA_ANSWER_MS))).data as unknown;
                } catch (e) {
                    const error = failure(e, new URL(host).hostname);
                    const status = (e as { response?: { status?: number } })?.response?.status;
                    if (error.busy) {
                        h.busyUntil = Date.now() + ESPLORA_PAUSE_MS;
                        if (!again || ++busy >= ESPLORA_TRIES) throw error;
                    } else if (!status || status >= 500) {
                        h.busyUntil = Math.max(h.busyUntil, Date.now() + ESPLORA_AGAIN_MS);
                        if (!again || ++failed >= ESPLORA_AGAIN) throw error;
                    } else {
                        throw error;
                    }
                }
            }
        });
        h.tail = asked;
        return asked;
    };

    // Addresses taken off the wallet, or of a wallet another one replaced: a read on its way doesn't land.
    const forgotten = useRef(new Map<string, number>());
    const forgottenSince = () => {
        const then = new Map(forgotten.current);
        return (address: string) => forgotten.current.get(keyOf(address)) !== then.get(keyOf(address));
    };

    // the demo's addresses hold a sample, made once for the session (an address of its own, put on its list, too)
    const demoBalances = useRef(new Map<string, ChainBalance[]>());
    const demoOf = (a: { network: ChainNetwork, address: string }) => {
        const made = demoBalances.current.get(keyOf(a.address)) || createDemoChainBalances(a.network, a.address);
        demoBalances.current.set(keyOf(a.address), made);
        return made;
    };

    // (each network's addresses one after another; the networks' side by side)
    const runners: { [network in ChainNetwork]: ReturnType<typeof useScopedRunner> } = {
        tron: useScopedRunner(tracker, true), ton: useScopedRunner(tracker, true),
        bitcoin: useScopedRunner(tracker, true), litecoin: useScopedRunner(tracker, true),
        solana: useScopedRunner(tracker, true),
    };
    const read = (list: string[], manual: boolean): Promise<void> => {
        const asked = addresses.filter(a => list.some(l => keyOf(l) === keyOf(a.address)));
        const networks = [...new Set(asked.map(a => a.network))];
        return Promise.all(networks.map(n => readOf(n, asked.filter(a => a.network === n), manual))).then(() => undefined);
    };
    const readOf = (network: ChainNetwork, asked: typeof addresses, manual: boolean): Promise<void> => {
        const runner = runners[network];
        if (asked.length && isDemoMode) {
            // no real address behind the demo's: only the refresh button turns for a moment
            return runner(asked.map(a => chainScope(a.address)), manual, async (keys, settle) => {
                await new Promise(r => setTimeout(r, DEMO_REFRESH_MS));
                keys.forEach(settle.ok);
            });
        }
        if (!asked.length || !reading) return Promise.resolve();
        const before = tracker.current();
        return runner(asked.map(a => chainScope(a.address)), manual, async (keys, settle) => {
            const again: string[] = [];
            for (const key of keys) {
                const a = trackedAddress(asked, assetIdOfAddressScope(key).slice('chain '.length)) as (typeof asked)[number] | undefined;
                if (!a) {
                    settle.skip(key);
                    continue;
                }
                const isForgotten = forgottenSince();
                const told = tokensNow.current[a.network];
                // quiet unless asked for, or failing again: a public API fails now and then
                const failed = (e: unknown) => {
                    const error = stateOf(before, key).error;
                    const loud = manual || (!!error && error.kind === 'retry' && !error.quiet);
                    const message = e instanceof ChainReadError && e.busy
                        ? `${e.source ?? SERVICE[a.network]} has too many requests from your network just now`
                        : e instanceof Error ? e.message : 'The network did not answer';
                    settle.fail(key, message, 'retry', !loud);
                };
                const had = latest.current[keyOf(a.address)];
                // (a key's read is long: one taken off meanwhile, or of a wallet that closed, isn't asked on)
                const stopped = () => !settle.live() || isForgotten(a.address);
                const get: Esplora = (host, path, again) =>
                    (stopped() ? Promise.reject(new ChainReadError(false, 'Not read')) : esplora(host, path, again, stopped));
                const lookOnOther = manual || !had?.otherCheckedAt || Date.now() - had.otherCheckedAt >= OTHER_NETWORK_LOOK_EVERY;
                let found: ChainRead & Partial<Pick<UtxoRead, 'found' | 'otherChecked' | 'network' | 'missedNetworks'>>
                    & Partial<Pick<SolanaRead, 'accounts' | 'listed' | 'whole'>>;
                try {
                    const network = a.network;
                    found = network === 'tron'
                        ? await readTron(a.address, told, contract => decimalsOf(contract, a.address), paced)
                        : network === 'ton' ? await readTon(a.address, told)
                            : network === 'solana' ? await readSolana(a.address, told, had)
                                : await readUtxo(a.address, network, get, findsOf(had?.found, network), lookOnOther,
                                    {choice: choice.current, allKinds: manual});
                } catch (e) {
                    if (stopped()) settle.skip(key);
                    else failed(e);
                    continue;
                }
                if (!settle.live() || isForgotten(a.address)) {
                    settle.skip(key);
                    continue;
                }
                const k = keyOf(a.address);
                setSaved(prev => {
                    const was = prev && typeof prev === 'object' ? prev : {};
                    // (a network of a key's whose server didn't answer keeps its balance as it was)
                    const keptOf = (was[k]?.balances || []).filter(b => !b.token && found.missedNetworks?.includes(b.network as UtxoNetwork));
                    // (a Solana address's tokens Jupiter never gave with the coin directory here aren't all known:
                    // which of them are counted wasn't told; nor where not all their accounts could be kept)
                    const listedNow = !!found.listed && !!told;
                    const listedAt = listedNow ? Date.now() : was[k]?.listedAt;
                    const wholeList = listedNow ? found.whole : was[k]?.wholeList !== false;
                    const unlisted = found.listed === false && (!listedAt || !wholeList);
                    // (its accounts as Jupiter gave them without the directory: only where none were kept, since then
                    // those of the tokens counted weren't put first, and may be left out of a long list)
                    const accounts = found.listed && !told ? was[k]?.accounts ?? found.accounts : found.accounts ?? was[k]?.accounts;
                    const next = {...was, [k]: {
                        readAt: Date.now(), balances: [...withRead(was[k]?.balances, found, !!told), ...keptOf],
                        tokensRead: !!told && !found.missed.length && !unlisted,
                        ...(found.found ? {found: found.found} : {}),
                        ...(found.otherChecked ? {otherCheckedAt: Date.now()} : was[k]?.otherCheckedAt ? {otherCheckedAt: was[k].otherCheckedAt} : {}),
                        ...(accounts ? {accounts} : {}), ...(listedAt ? {listedAt} : {}),
                        ...(listedAt && !wholeList ? {wholeList: false as const} : {}),
                    }};
                    latest.current = next;
                    return next;
                });
                // (a token missed: what was read is in, and the rest is asked again with the retry)
                if (found.failure) failed(found.failure);
                else settle.ok(key);
                // (a key's history found on the other network alone: it is that one's on the list from now on)
                if (found.network && found.network !== a.network) onNetwork(a.address, found.network);
                // (the coin directory came while it was read without it: read again now, its tokens with it)
                if (!told && tokensNow.current[a.network]) again.push(a.address);
            }
            if (again.length) void read(again, false);
        });
    };

    // what is due: read when the wallet opens, then every ten minutes; what failed is left to its retry
    useInterval(() => {
        const status = tracker.current();
        const now = Date.now();
        const due = addresses.filter(a => dueForPoll(stateOf(status, chainScope(a.address)), now, CHAIN_READ_EVERY));
        if (due.length) void read(due.map(a => a.address), false);
    }, reading ? TICK_MS : null);

    useRetry(tracker, '', keys => {
        const own = keys.filter(isChainScope).map(k => assetIdOfAddressScope(k).slice('chain '.length));
        if (own.length) void read(own, false);
    }, () => 0, reading);

    // the coin directory came after an address was read without it: its tokens are read now, not in ten minutes
    const tokensHere = `${!!tokens.tron} ${!!tokens.ton} ${!!tokens.solana}`;
    useEffect(() => {
        if (!reading) return;
        const status = tracker.current();
        const untold = addresses.filter(a => tokens[a.network] && latest.current[keyOf(a.address)]
            && !latest.current[keyOf(a.address)].tokensRead && stateOf(status, chainScope(a.address)).running === 0);
        if (untold.length) void read(untold.map(a => a.address), false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tokensHere, reading]);

    // addresses that went away take their refresh state with them
    const scopes = addresses.map(a => chainScope(a.address)).join('\n');
    useEffect(() => {
        const kept = new Set(scopes.split('\n'));
        tracker.forget(k => isChainScope(k) && !kept.has(k));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [scopes]);

    // A Bitcoin or Litecoin address of the list that is one of a key's on it too: counted in the key, not twice
    const keyOfAddress = useMemo(() => {
        const of = new Map<string, TrackedAddress>();
        addresses.forEach(k => Object.values(findsOf(data[keyOf(k.address)]?.found, k.network) || {})
            .forEach(f => f?.used.forEach(u => { if (!of.has(u)) of.set(u, k); })));
        return of;
    }, [addresses, data]);
    const inKey = (address: string) => keyOfAddress.get(address);

    const chainAssets = useMemo(() => addresses.filter(a => !inKey(a.address)).flatMap(a => ((isDemoMode ? demoOf(a) : data[keyOf(a.address)]?.balances) || []).map(b => {
        const id = chainAssetId({...b, address: a.address});
        const asset = new AssetDTO(id, b.symbol, b.formatted, id.replace(/^chain /, ''),
            binanceCurrencies?.[b.symbol]?.precision || 8, crypto);
        asset.address = a.address;
        asset.addressName = addressLabel(a.address, a.name);
        asset.chainId = CHAIN_IDS[b.network];
        return asset;
    })),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [isDemoMode, addresses, data, binanceCurrencies, keyOfAddress]);

    const readAt = (address: string) => (isDemoMode ? 1 : data[keyOf(address)]?.readAt || 0);
    const mine = (sourceKey: string) => addresses.find(a => addressSourceKey(a.address) === sourceKey);

    /** Each address as a source in the history: whether its balances are all there are. */
    const chainSources: AddressSource[] = addresses.map(a => {
        const read = readAt(a.address) > 0;
        const state: MetaMaskState = isDemoMode ? {ready: true, searched: true, tokens: []} : {
            // (its tokens can be told only with the coin directory: till they were, what it holds isn't all known)
            ready: !!tokens[a.network] && !!data[keyOf(a.address)]?.tokensRead, searched: read, tokens: [chainScope(a.address)], asRead: read,
        };
        return {key: addressSourceKey(a.address), state};
    });

    return {
        chainAssets,
        chainSources,
        /** the source is a Tron or TON address of the wallet's */
        isChainSource: (sourceKey: string) => !!mine(sourceKey),
        /** the address is a Tron or TON one of the wallet's */
        isChainAddress: (address: string) => !!trackedAddress(addresses, address),
        /** the parts of a source's refresh state */
        chainScopesOf: (sourceKey: string): string[] => (mine(sourceKey) ? [sourceKey] : []),
        /** an address never read yet: it is being read (a source that shows nothing yet), or why it couldn't be
         *  and when it is asked again */
        chainAwaitedOf: (sourceKey: string): MetaMaskScanProgress | null => {
            const a = mine(sourceKey);
            if (!a || !reading || readAt(a.address)) return null;
            const s = stateOf(tracker.current(), chainScope(a.address));
            const failed = s.running === 0 && s.error ? {failed: s.error.message, retryAt: retryAt(s)} : {};
            return {done: 0, total: 0, reading: {network: CHAIN_NAMES[a.network], ...failed}};
        },
        /** the address was read, its tokens too: one that shows nothing holds nothing (its coin alone read: its
         *  tokens aren't checked yet, the coin directory isn't here or a token's decimals didn't come) */
        chainAddressRead: (address: string) => {
            const a = trackedAddress(addresses, address) as (typeof addresses)[number] | undefined;
            return isDemoMode || (!!a && readAt(address) > 0 && !!tokens[a.network] && !!data[keyOf(address)]?.tokensRead);
        },
        /** a holding of a Tron or TON address */
        isChainHolding,
        /** what to say, quietly, of an address that is read but not as it should be: a Solana one whose tokens
         *  Jupiter hasn't given for a day (its new ones aren't looked for; those found before are read by the
         *  node); null: nothing */
        chainNoteOf: (address: string): string | null => {
            const a = trackedAddress(addresses, address);
            const had = data[keyOf(address)];
            if (isDemoMode || a?.network !== 'solana' || !had?.listedAt || had.readAt - had.listedAt < UNLISTED_FOR_MS) return null;
            return `New tokens aren’t looked for: Jupiter, which lists them, hasn’t answered since ${new Date(had.listedAt).toLocaleDateString()}. The tokens found before are still read.`;
        },
        /** the key of the wallet's a Bitcoin or Litecoin address of its list is one of (its balance is counted
         *  there); undefined: none */
        chainKeyOf: inKey,
        /** Read again, by hand: one source, or all of them. */
        refreshChains: (sourceKey?: string): Promise<void> => {
            const list = addresses.filter(a => !sourceKey || addressSourceKey(a.address) === sourceKey);
            const plan = planManual(tracker.current(), list.map(a => chainScope(a.address)), Date.now());
            tracker.pulse(plan.fresh);
            return read(plan.fetch.map(k => assetIdOfAddressScope(k).slice('chain '.length)), true);
        },
        /** Read one holding's address again, by hand. */
        refreshChainAsset: async (assetId: string): Promise<boolean> => {
            const address = addressOfId(assetId);
            const plan = planManual(tracker.current(), [chainScope(address)], Date.now());
            tracker.pulse(plan.fresh);
            await read(plan.fetch.length ? [address] : [], true);
            return true;
        },
        /** Forget what was read of an address (it was taken off the wallet). */
        forgetChainAddress: (address: string) => {
            forgotten.current.set(keyOf(address), (forgotten.current.get(keyOf(address)) ?? 0) + 1);
            setSaved(prev => {
                const next = {...(prev && typeof prev === 'object' ? prev : {})};
                delete next[keyOf(address)];
                return next;
            });
        },
        /** Forget all of it (a new wallet replaced the old one). */
        clearChainData: () => {
            Object.keys(latest.current).forEach(k => forgotten.current.set(k, (forgotten.current.get(k) ?? 0) + 1));
            addresses.forEach(a => forgotten.current.set(keyOf(a.address), (forgotten.current.get(keyOf(a.address)) ?? 0) + 1));
            setSaved({});
        },
    };
}
