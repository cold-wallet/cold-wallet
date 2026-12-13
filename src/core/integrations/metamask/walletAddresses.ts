// integrations/metamask/walletAddresses.ts — the wallet's list of addresses (settings.addresses), and
// which of them MetaMask counts on this device. One list for all of them: MetaMask is a property of the
// device, not of the address. An address MetaMask gives here (with MetaMask on) is counted under MetaMask;
// every other one, the same address on a device without MetaMask too, is a source of its own.
import type {TrackedAddress, UserSettings} from "../../domain/UserData";
import {isAddress, uniqueAddresses} from "./scanQueue";
import {addressSourceKey} from "../../refresh/scopeKeys";
import {shortAddress} from "../../ui/visual";

export {addressSourceKey};

/** An entry of a network this version doesn't read (a newer one added it): kept as it is, so that it isn't
 *  lost from the wallet and its backups when the list changes here. */
const isOther = (a: { network?: unknown }) => typeof a.network === 'string' && !!a.network && a.network !== 'evm';

/** The list as it is saved: its entries, then the addresses an older wallet kept with MetaMask
 *  (`metaMask.accounts`) and that aren't on it. In lower case, without repeats or what isn't an address (an
 *  edited backup); those of other networks untouched. */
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
        const address = uniqueAddresses([a.address])[0]?.toLowerCase();
        if (!address || have.has(address)) return;
        // (what else a newer version keeps with it stays too)
        const {name, ...rest} = a;
        const kept: TrackedAddress = {...rest, network: 'evm', address, addedAt: +a.addedAt || 0};
        if (typeof name === 'string' && name.trim()) kept.name = name.trim();
        have.add(address);
        saved.push(kept);
    });
    uniqueAddresses(Object.keys(settings?.metaMask?.accounts || {})).map((a) => a.toLowerCase())
        .filter((address) => !have.has(address))
        .forEach((address) => saved.push({network: 'evm', address, addedAt: 0}));
    return saved;
}

/** The wallet's addresses that are read here (see savedList). */
export const trackedAddresses = (settings: UserSettings | null | undefined): TrackedAddress[] =>
    savedList(settings).filter((a) => !isOther(a));

/** The wallet's addresses, in lower case. */
export const walletAddresses = (settings: UserSettings | null | undefined): string[] =>
    trackedAddresses(settings).map((a) => a.address);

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

/** The settings with this address on the list, called `name` (none: by itself). One on it already, only renamed. */
export function withNamedAddress(settings: UserSettings, address: string, name: string | null, now: number): UserSettings {
    const list = savedList(withAddresses(settings, [address], now));
    const one = address.toLowerCase();
    return withList(settings, list.map((a) => {
        if (isOther(a) || a.address !== one) return a;
        const {name: _was, ...rest} = a;
        void _was;
        return name ? {...rest, name} : rest;
    }));
}

/** The settings without this address. */
export function withoutTrackedAddress(settings: UserSettings, address: string): UserSettings {
    const gone = address.toLowerCase();
    return withList(settings, savedList(settings).filter((a) => isOther(a) || a.address !== gone));
}

/** The addresses counted under MetaMask on this device: those MetaMask gives here, while it is on in the
 *  wallet. In lower case. */
export function metaMaskAddresses(enabled: boolean, given: string[] | null | undefined): Set<string> {
    return new Set(enabled ? uniqueAddresses(given || []).map((a) => a.toLowerCase()) : []);
}

/** What an address is called on the dashboard: its name, or the address shortened. */
export function addressLabel(address: string, name?: string): string {
    return name || shortAddress(address);
}
