// integrations/metamask/walletAddresses.ts — the wallet's list of addresses (settings.addresses), and
// which of them a wallet in the browser (MetaMask) counts on this device. One list for all of them: such a wallet is
// a property of the device, not of the address. An address MetaMask gives here (with MetaMask on) is counted under
// MetaMask; every other one, the same address on a device without MetaMask too, is a source of its own.
import type {BrowserWallet} from "../../domain/AssetDTO";
import type {TrackedAddress, UserSettings} from "../../domain/UserData";
import {isAddress, uniqueAddresses} from "./scanQueue";
import {addressSourceKey} from "../../refresh/scopeKeys";
import {shortAddress} from "../../ui/visual";
import {isOfNetwork, keptAddress, networkOfAddress, sameAddressKey, widerKey} from "../chains/chainAddresses";

export {addressSourceKey};

const READ = new Set(['evm', 'tron', 'ton', 'bitcoin', 'litecoin', 'solana']);
/** An entry of a network this version doesn't read (a newer one added it): kept as it is, so that it isn't
 *  lost from the wallet and its backups when the list changes here. */
const isOther = (a: { network?: unknown }) => typeof a.network === 'string' && !!a.network && !READ.has(a.network);
/** The same address: an EVM one in any case; a Tron or Solana one, whose case is part of it, too (two that differ
 *  in case alone aren't both real ones); a TON one however it is written (see keptAddress); a key of a Bitcoin or
 *  Litecoin wallet by what is under it (see sameAddressKey). */
const keyOf = sameAddressKey;

/** The list as it is saved: its entries, then the addresses an older wallet kept with MetaMask
 *  (`metaMask.accounts`) and that aren't on it. As they are kept (see keptAddress), without repeats or what isn't
 *  an address of its network (an edited backup); those of networks not read here untouched. */
function savedList(settings: UserSettings | null | undefined): TrackedAddress[] {
    const list = settings?.addresses;
    const saved: TrackedAddress[] = [];
    const have = new Set<string>();
    (Array.isArray(list) ? list : []).forEach((a) => {
        if (!a || typeof a !== 'object') return;
        if (isOther(a)) {
            saved.push(a);
            return;
        }
        if (typeof a.address !== 'string') return;
        // (one without a network was saved before there were others: an EVM one)
        const network = a.network || 'evm';
        const address = isOfNetwork(a.address, network) ? keptAddress(a.address) : null;
        if (!address || have.has(keyOf(address))) return;
        // (what else a newer version keeps with it stays too)
        const {name, ...rest} = a;
        const kept: TrackedAddress = {...rest, network, address, addedAt: +a.addedAt || 0};
        if (typeof name === 'string' && name.trim()) kept.name = name.trim();
        have.add(keyOf(address));
        saved.push(kept);
    });
    uniqueAddresses(Object.keys(settings?.metaMask?.accounts || {})).map((a) => a.toLowerCase())
        .filter((address) => !have.has(keyOf(address)))
        .forEach((address) => saved.push({network: 'evm', address, addedAt: 0}));
    return saved;
}

/** The wallet's addresses that are read here (see savedList): EVM, Tron, TON, Bitcoin, Litecoin, Solana. */
export const trackedAddresses = (settings: UserSettings | null | undefined): TrackedAddress[] =>
    savedList(settings).filter((a) => !isOther(a));

/** The wallet's addresses, as they are kept (EVM in lower case). */
export const walletAddresses = (settings: UserSettings | null | undefined): string[] =>
    trackedAddresses(settings).map((a) => a.address);

/** The wallet's address `address` is, written in any way (see keyOf); undefined: none of them. */
export const trackedAddress = (list: TrackedAddress[], address: string): TrackedAddress | undefined =>
    list.find((a) => keyOf(a.address) === keyOf(address));

/** The settings with the list as given: the addresses an older wallet kept with MetaMask are on it now (what
 *  it kept that is no address, the demo's sample, stays). */
function withList(settings: UserSettings, addresses: TrackedAddress[]): UserSettings {
    const metaMask = settings.metaMask && {...settings.metaMask,
        accounts: Object.fromEntries(Object.entries(settings.metaMask.accounts || {}).filter(([a]) => !isAddress(a)))};
    return {...settings, addresses, ...(metaMask ? {metaMask} : {})} as UserSettings;
}

/** The settings with these addresses on the list too (those on it already stay as they are). */
export function withAddresses(settings: UserSettings, added: string[], now: number): UserSettings {
    const list = savedList(settings);
    const have = new Set(walletAddresses(settings));
    const more = uniqueAddresses(added).map((a) => a.toLowerCase()).filter((a) => !have.has(a))
        .map((address): TrackedAddress => ({network: 'evm', address, addedAt: now}));
    return withList(settings, [...list, ...more]);
}

/** The settings with this address on the list, called `name` (none: by itself). One on it already, only renamed;
 *  a wallet's key on it written more narrowly (see widerKey) is written as this one now. */
export function withNamedAddress(settings: UserSettings, address: string, name: string | null, now: number): UserSettings {
    const network = networkOfAddress(address);
    const kept = keptAddress(address);
    if (!network || !kept) return settings;
    const before = savedList(settings);
    const list = network === 'evm' ? savedList(withAddresses(settings, [address], now))
        : before.some((a) => !isOther(a) && keyOf(a.address) === keyOf(kept)) ? before
            : [...before, {network, address: kept, addedAt: now}];
    return withList(settings, list.map((a) => {
        if (isOther(a) || keyOf(a.address) !== keyOf(kept)) return a;
        const {name: _was, ...was} = a;
        void _was;
        const rest = widerKey(kept, a.address)
            ? {...was, address: kept, ...(isOfNetwork(kept, a.network) ? {} : {network})} : was;
        return name ? {...rest, name} : rest;
    }));
}

/** The settings with a key of the list on `network` now (its history was found there: see readUtxo). */
export function withAddressNetwork(settings: UserSettings, address: string, network: TrackedAddress['network']): UserSettings {
    const list = savedList(settings);
    const at = list.find((a) => !isOther(a) && keyOf(a.address) === keyOf(address));
    if (!at || at.network === network || !isOfNetwork(at.address, network)) return settings;
    return withList(settings, list.map((a) => (a === at ? {...a, network} : a)));
}

/** The settings without this address. */
export function withoutTrackedAddress(settings: UserSettings, address: string): UserSettings {
    const gone = keyOf(address);
    return withList(settings, savedList(settings).filter((a) => isOther(a) || keyOf(a.address) !== gone));
}

/** The addresses counted under a wallet in the browser on this device, in lower case, each with that wallet: those
 *  it gives here, while it is on. One that several give is counted once, under the first of them. */
export function addressesByWallet(wallets: { wallet: BrowserWallet, enabled: boolean, given: string[] | null | undefined }[]): Map<string, BrowserWallet> {
    const counted = new Map<string, BrowserWallet>();
    wallets.filter((w) => w.enabled).forEach(({wallet, given}) =>
        uniqueAddresses(given || []).map((a) => a.toLowerCase()).filter((a) => !counted.has(a))
            .forEach((a) => counted.set(a, wallet)));
    return counted;
}

/** What an address is called on the dashboard: its name, or the address shortened. */
export function addressLabel(address: string, name?: string): string {
    return name || shortAddress(address);
}
