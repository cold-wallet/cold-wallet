// integrations/metamask/walletAddresses.ts — the wallet's list of addresses (settings.addresses), and
// which of them MetaMask counts on this device. One list for all of them: MetaMask is a property of the
// device, not of the address. An address MetaMask gives here (with MetaMask on) is counted under MetaMask;
// every other one, the same address on a device without MetaMask too, is a source of its own.
import type {TrackedAddress, UserSettings} from "../../domain/UserData";
import {uniqueAddresses} from "./scanQueue";
import {addressSourceKey} from "../../refresh/scopeKeys";
import {shortAddress} from "../../ui/visual";

export {addressSourceKey};

/** The wallet's addresses: its list, then those an older wallet kept with MetaMask (`metaMask.accounts`)
 *  and that aren't on it. In lower case, without repeats or what isn't an address (an edited backup). */
export function trackedAddresses(settings: UserSettings | null | undefined): TrackedAddress[] {
    const list = settings?.addresses;
    const listed = Array.isArray(list) ? list : [];
    const byAddress = new Map<string, TrackedAddress>();
    listed.forEach((a) => {
        if (!a || typeof a.address !== 'string') return;
        const [address] = uniqueAddresses([a.address]);
        if (!address || byAddress.has(address.toLowerCase())) return;
        const kept: TrackedAddress = {network: 'evm', address: address.toLowerCase(), addedAt: +a.addedAt || 0};
        if (typeof a.name === 'string' && a.name.trim()) kept.name = a.name.trim();
        byAddress.set(kept.address, kept);
    });
    uniqueAddresses(Object.keys(settings?.metaMask?.accounts || {})).forEach((a) => {
        const address = a.toLowerCase();
        if (!byAddress.has(address)) byAddress.set(address, {network: 'evm', address, addedAt: 0});
    });
    return [...byAddress.values()];
}

/** The wallet's addresses, in lower case. */
export const walletAddresses = (settings: UserSettings | null | undefined): string[] =>
    trackedAddresses(settings).map((a) => a.address);

/** The settings with the list as given: the addresses an older wallet kept with MetaMask are on it now. */
function withList(settings: UserSettings, addresses: TrackedAddress[]): UserSettings {
    const metaMask = settings.metaMask && {...settings.metaMask, accounts: {}};
    return {...settings, addresses, ...(metaMask ? {metaMask} : {})} as UserSettings;
}

/** The settings with these addresses on the list too (those on it already stay as they are). */
export function withAddresses(settings: UserSettings, added: string[], now: number): UserSettings {
    const list = trackedAddresses(settings);
    const have = new Set(list.map((a) => a.address));
    const more = uniqueAddresses(added).map((a) => a.toLowerCase()).filter((a) => !have.has(a))
        .map((address): TrackedAddress => ({network: 'evm', address, addedAt: now}));
    return withList(settings, [...list, ...more]);
}

/** The settings without this address. */
export function withoutTrackedAddress(settings: UserSettings, address: string): UserSettings {
    const gone = address.toLowerCase();
    return withList(settings, trackedAddresses(settings).filter((a) => a.address !== gone));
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
