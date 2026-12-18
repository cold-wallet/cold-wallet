// integrations/chains/ChainAddressLoader.ts — the balances of the wallet's Tron and TON addresses: read once it opens,
// every ten minutes after that, and when asked (a click on refresh). Each address is a source of its own, as an EVM
// address is (see MetaMaskLoader): its group on the dashboard, its line in the history. Its holdings are all read
// in one answer, so one refresh scope covers them (see chainScope). What was read is kept on this device, not in the
// wallet's backups: it is read again on another.
import {useEffect, useMemo, useRef} from "react";
import UserData from "../../domain/UserData";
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
import type {AddressSource, MetaMaskScanProgress} from "../metamask/MetaMaskLoader";
import {addressLabel, trackedAddress, trackedAddresses} from "../metamask/walletAddresses";
import {CHAIN_IDS, CHAIN_NAMES, ChainNetwork} from "./chainAddresses";
import {ChainBalance, ChainRead, ChainReadError, chainTokens, readTon, readTron, tronDecimals} from "./readChains";

/** What was read of each address (by its key, see keyOf): when, its balances, whether its tokens were all
 *  told then (none are without the coin directory; a TRC-20 token whose decimals didn't come isn't), and the
 *  tokens given up on this visit (`unchecked`: their contracts; their decimals never came, see GIVE_UP_AFTER). */
export type ChainData = { [key: string]: { readAt: number; balances: ChainBalance[]; tokensRead?: boolean; unchecked?: string[] } };

/** How often an address is read again. */
export const CHAIN_READ_EVERY = 10 * 60_000;
/** How often what is due is looked for (one address at a time: the APIs answer a browser without a key slowly). */
const TICK_MS = 2_000;
/** TronGrid's keyless limit (credits a second) is soon reached, by an account's request as by a token's
 *  decimals (a contract call): each request is 1.5 s after the one before, the next address's account too; once
 *  it asks to wait, not before it says (5 s, and a little). */
export const TRONGRID_GAP_MS = 1_500;
const TRONGRID_PAUSE_MS = 6_000;
/** A token whose decimals didn't come this many times (not for TronGrid asking to wait) isn't waited for any
 *  more on this visit: its balance stays as it was read before. */
const GIVE_UP_AFTER = 3;

const keyOf = (address: string) => address.toLowerCase();
/** A holding's id: "chain <SYMBOL> <network> <address>", as an EVM address's ("metamask USDT Base 0x…"). */
export const chainAssetId = (b: Pick<ChainBalance, 'symbol' | 'network' | 'address'>) =>
    `chain ${b.symbol} ${CHAIN_NAMES[b.network]} ${b.address}`;
/** The address a holding's id ends with. */
const addressOfId = (assetId: string) => assetId.slice(assetId.lastIndexOf(' ') + 1);

/** The balances read now, put in place of those kept: the network's own coin always; the tokens only when they
 *  could be told (the coin directory was here), else those kept stay, as do those of the tokens `missed` or
 *  `unchecked`. Empty ones go. */
export function withRead(kept: ChainBalance[] | undefined, read: ChainRead, tokensTold: boolean): ChainBalance[] {
    const coin = read.balances.filter(b => !b.token);
    const keptTokens = (kept || []).filter(b => b.token);
    const notRead = new Set([...read.missed, ...(read.unchecked || [])]);
    const tokens = tokensTold
        ? [...read.balances.filter(b => b.token), ...keptTokens.filter(b => notRead.has(b.token as string))]
        : keptTokens;
    return [...coin, ...tokens].filter(b => b.value !== '0');
}

export default function ChainAddressLoader(
    isDemoMode: boolean,
    loadingUserDataAllowed: boolean,
    binanceCurrencies: { [symbol: string]: BinanceCurrencyResponse } | null,
    coinGeckoCurrencies: { [symbol: string]: CoinGeckoCurrencyResponse } | null,
    storageFactory: StorageFactory,
    userData: UserData,
    tracker: RefreshTracker,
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

    const tokens = useMemo(() => ({tron: chainTokens(coinGeckoCurrencies, 'tron'), ton: chainTokens(coinGeckoCurrencies, 'ton')}),
        [coinGeckoCurrencies]);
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
    // a TRC-20 token's decimals never change: asked once per visit, or taken from what was read before; one
    // that doesn't come GIVE_UP_AFTER times isn't asked again on this visit (null)
    const decimals = useRef(new Map<string, number>());
    const misses = useRef(new Map<string, number>());
    const decimalsOf = async (contract: string, owner: string): Promise<number | null> => {
        const known = decimals.current.get(contract)
            ?? Object.values(latest.current).flatMap(e => e?.balances || []).find(b => b.token === contract)?.decimals;
        if (known !== undefined) return known;
        if ((misses.current.get(contract) ?? 0) >= GIVE_UP_AFTER) return null;
        try {
            const asked = await paced(() => tronDecimals(contract, owner));
            decimals.current.set(contract, asked);
            return asked;
        } catch (e) {
            if (!(e instanceof ChainReadError && e.busy)) misses.current.set(contract, (misses.current.get(contract) ?? 0) + 1);
            throw e;
        }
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

    const runner = useScopedRunner(tracker, true);
    const read = (list: string[], manual: boolean): Promise<void> => {
        const asked = addresses.filter(a => list.some(l => keyOf(l) === keyOf(a.address)));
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
                        ? `${a.network === 'tron' ? 'TronGrid' : 'tonapi'} has too many requests from your network just now`
                        : e instanceof Error ? e.message : 'The network did not answer';
                    settle.fail(key, message, 'retry', !loud);
                };
                let found: ChainRead;
                try {
                    found = a.network === 'tron'
                        ? await readTron(a.address, told, contract => decimalsOf(contract, a.address), paced)
                        : await readTon(a.address, told);
                } catch (e) {
                    failed(e);
                    continue;
                }
                if (!settle.live() || isForgotten(a.address)) {
                    settle.skip(key);
                    continue;
                }
                const k = keyOf(a.address);
                setSaved(prev => {
                    const was = prev && typeof prev === 'object' ? prev : {};
                    const next = {...was, [k]: {
                        readAt: Date.now(), balances: withRead(was[k]?.balances, found, !!told), tokensRead: !!told && !found.missed.length,
                        ...(found.unchecked?.length ? {unchecked: found.unchecked} : {}),
                    }};
                    latest.current = next;
                    return next;
                });
                // (a token missed: what was read is in, and the rest is asked again with the retry)
                if (found.failure) failed(found.failure);
                else settle.ok(key);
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
    const tokensHere = `${!!tokens.tron} ${!!tokens.ton}`;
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

    const chainAssets = useMemo(() => addresses.flatMap(a => ((isDemoMode ? demoOf(a) : data[keyOf(a.address)]?.balances) || []).map(b => {
        const id = chainAssetId({...b, address: a.address});
        const asset = new AssetDTO(id, b.symbol, b.formatted, id.replace(/^chain /, ''),
            binanceCurrencies?.[b.symbol]?.precision || 8, crypto);
        asset.address = a.address;
        asset.addressName = addressLabel(a.address, a.name);
        asset.chainId = CHAIN_IDS[a.network];
        return asset;
    })),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [isDemoMode, addresses, data, binanceCurrencies]);

    const readAt = (address: string) => (isDemoMode ? 1 : data[keyOf(address)]?.readAt || 0);
    const mine = (sourceKey: string) => addresses.find(a => addressSourceKey(a.address) === sourceKey);

    /** Each address as a source in the history: whether its balances are all there are. */
    const chainSources: AddressSource[] = addresses.map(a => {
        const read = readAt(a.address) > 0;
        const entry = data[keyOf(a.address)];
        // (a token given up on: its balance as it was read before, see GIVE_UP_AFTER)
        const unchecked = (entry?.balances || []).filter(b => b.token && entry?.unchecked?.includes(b.token))
            .map(b => chainAssetId({...b, address: a.address}));
        const state: MetaMaskState = isDemoMode ? {ready: true, searched: true, tokens: []} : {
            // (its tokens can be told only with the coin directory: till they were, what it holds isn't all known)
            ready: !!tokens[a.network] && !!entry?.tokensRead, searched: read, tokens: [chainScope(a.address)], asRead: read,
            ...(unchecked.length ? {unchecked} : {}),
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
