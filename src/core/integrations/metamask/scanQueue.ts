// integrations/metamask/scanQueue.ts — which of the wallet's addresses has its tokens searched next.
// Each address has its own search, saved on this device: a new address doesn't send the others' back to
// the start, and the addresses are searched one at a time (the public nodes are asked less at once).
import {MetaMaskAccount} from "./MetaMaskWallet";

/** What is saved of the token search of one address. */
export interface AddressScan {
    /** where the search is in the address's list of tokens; 0 between searches */
    index: number;
    /** set only when a search reached the end of the list: the address rests from then */
    completedAt: number;
    /** the last batch: a half-done search older than the rest starts over (its start has aged out) */
    updatedAt: number;
    /** a whole search was done at some time (also while the next one goes) */
    searched?: boolean;
}

/** By address, in lower case. */
export type ScanStates = { [address: string]: AddressScan };

const key = (address: string) => address.toLowerCase();

/** The saved searches. Saved before each address had its own, they were one search over all the
 *  addresses (`sig`: the addresses, joined): each of them takes what it said. */
export function readScanStates(raw: unknown): ScanStates {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const old = raw as { sig?: unknown, index?: number, completedAt?: number, updatedAt?: number, searched?: boolean };
    if (typeof old.sig !== 'string') return raw as ScanStates;
    const addresses = old.sig.split(',').filter(Boolean);
    const states: ScanStates = {};
    addresses.forEach((address) => {
        states[key(address)] = {
            // a search over several addresses went through their tokens mixed: its place means nothing here
            index: addresses.length === 1 ? old.index || 0 : 0,
            completedAt: old.completedAt || 0,
            updatedAt: old.updatedAt || 0,
            searched: !!old.searched || !!old.completedAt,
        };
    });
    return states;
}

export const scanOf = (states: ScanStates, address: string): AddressScan | undefined => states[key(address)];

/** A whole search of the address was done at some time. */
export const wasSearched = (scan: AddressScan | undefined) => !!scan && (!!scan.searched || !!scan.completedAt);

/** The address searched next, and where in its list of `length` tokens, the first `popular` of them the
 *  ones a wallet most likely holds (see searchOrder):
 *  - one in its popular tokens (half done lately) goes on;
 *  - then one not started (new, or its rest is over): its popular tokens come before the others' rest;
 *  - then one half done lately goes on, so it finishes.
 *  Null when they all rest (a search ended less than `restMs` ago). Half done but not lately: its start
 *  has aged out, it starts over. */
export function nextScan(
    states: ScanStates, addresses: string[], length: number, now: number, restMs: number, popular = length,
): { address: string, index: number } | null {
    const resumable = (s?: AddressScan): s is AddressScan => !!s && !s.completedAt && s.index > 0 && s.index < length
        && now - s.updatedAt < restMs;
    const resting = (s?: AddressScan) => !!s && !!s.completedAt && now - s.completedAt < restMs;
    const goOn = (inPopular: boolean) => {
        const address = addresses.find((a) => {
            const s = scanOf(states, a);
            return resumable(s) && (s.index < popular) === inPopular;
        });
        return address ? {address, index: scanOf(states, address)?.index || 0} : null;
    };
    const fresh = addresses.find((a) => !resting(scanOf(states, a)) && !resumable(scanOf(states, a)));
    return goOn(true) || (fresh ? {address: fresh, index: 0} : null) || goOn(false);
}

/** How far the search of all the addresses is, while one goes (null when they all rest): an address
 *  resting counts as searched, one half done lately as far as it is. */
export function scanProgress(
    states: ScanStates, addresses: string[], length: number, now: number, restMs: number,
): { done: number, total: number } | null {
    if (!addresses.length || !length || !nextScan(states, addresses, length, now, restMs)) return null;
    const done = addresses.reduce((sum, a) => {
        const s = scanOf(states, a);
        if (s?.completedAt && now - s.completedAt < restMs) return sum + length;
        if (s && !s.completedAt && s.index > 0 && s.index < length && now - s.updatedAt < restMs) return sum + s.index;
        return sum;
    }, 0);
    return {done, total: addresses.length * length};
}

/** The searches after a batch of the address's: at `index` now, or at the end of its list. */
export function afterBatch(states: ScanStates, address: string, index: number, complete: boolean, now: number): ScanStates {
    return {
        ...states,
        [key(address)]: complete
            ? {index: 0, completedAt: now, updatedAt: now, searched: true}
            : {index, completedAt: 0, updatedAt: now, searched: wasSearched(scanOf(states, address))},
    };
}

/** The balances of one address. */
export function balancesOf(data: MetaMaskAccount, address: string): MetaMaskAccount {
    const own: MetaMaskAccount = {};
    Object.keys(data).forEach((k) => { if (key(k) === key(address)) own[k] = data[k]; });
    return own;
}

/** An Ethereum address (0x and 40 hex digits): what can be searched. A wallet's settings come from its
 *  backups too, and a backup may have been edited. */
export const isAddress = (address: unknown): address is string =>
    typeof address === 'string' && /^0x[0-9a-fA-F]{40}$/.test(address);

/** The same address: case doesn't matter. */
export const sameAddress = (a: string, b: string) => key(a) === key(b);

/** `data` without what is kept under `address` (in any case). */
export function withoutAddress<T>(data: { [k: string]: T }, address: string): { [k: string]: T } {
    const rest: { [k: string]: T } = {};
    Object.keys(data || {}).forEach((k) => { if (key(k) !== key(address)) rest[k] = data[k]; });
    return rest;
}

/** `addresses` that are addresses, without repeats (the same address in another case is the same
 *  address), in order. */
export function uniqueAddresses(addresses: string[]): string[] {
    const seen = new Set<string>();
    return addresses.filter((a) => {
        if (!isAddress(a) || seen.has(key(a))) return false;
        seen.add(key(a));
        return true;
    });
}
