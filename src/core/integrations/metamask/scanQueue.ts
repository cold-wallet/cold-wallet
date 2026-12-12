// integrations/metamask/scanQueue.ts — which of the wallet's addresses has its tokens searched next.
// Each address has its own search, saved on this device: a new address doesn't send the others' back to
// the start, and the addresses are searched one at a time (the public nodes are asked less at once).
// The popular tokens (the head of the list, see searchOrder) are searched often; all of them, the long
// tail too, seldom (or when asked).
import {MetaMaskAccount} from "./MetaMaskWallet";

/** What is saved of the token search of one address. */
export interface AddressScan {
    /** where the search is in the address's list of tokens; 0 between searches */
    index: number;
    /** when a search last reached the end of the list (0: never, or a whole one was asked for) */
    completedAt: number;
    /** when a search of the popular tokens last ended (one of all of them ends there too) */
    popularAt?: number;
    /** how far a search of all the tokens has got, kept between visits: its long tail goes on from there
     *  after the popular tokens are searched again (none once it reached the end) */
    tailIndex?: number;
    /** the token list that place is in (see listKey): in another one (the coin directory or Binance's
     *  coins changed since) the place means other tokens, and the tail is searched from its start */
    tailList?: string;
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

/** The rests between searches: of the popular tokens (`restMs`; also how long a half-done search waits to
 *  go on — older, its start has aged out and it starts over), and of all of them (`fullRestMs`). */
interface Rests { now: number, restMs: number, fullRestMs: number }

const running = (s: AddressScan | undefined, length: number, {now, restMs}: Rests): s is AddressScan =>
    !!s && s.index > 0 && s.index < length && now - s.updatedAt < restMs;
/** A search of all the tokens is due: never done, or done longer than the long rest ago. */
const allDue = (s: AddressScan | undefined, {now, fullRestMs}: Rests) => !s?.completedAt || now - s.completedAt >= fullRestMs;
const popularDue = (s: AddressScan | undefined, {now, restMs}: Rests) =>
    !s || now - Math.max(s.popularAt || 0, s.completedAt || 0) >= restMs;
/** Where a search of all the tokens left the long tail, kept between visits: in this list and past its
 *  popular tokens (a search of the popular ones alone leaves no place); 0 if none. */
const keptTail = (s: AddressScan | undefined, length: number, popular: number, list?: string) => {
    const t = s?.tailIndex || 0;
    return t >= popular && t < length && s?.tailList === list ? t : 0;
};

/** What tells one token list from another: a place kept in one means nothing in another. */
export function listKey(tokens: { chainId: number, token?: string, symbol: string }[], popular: number): string {
    let hash = 0x811c9dc5; // FNV-1a over the tokens in their order
    tokens.forEach(({chainId, token, symbol}) => {
        const id = `${chainId}:${token || symbol};`;
        for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 0x01000193) >>> 0;
    });
    return `${tokens.length}/${popular}/${hash.toString(36)}`;
}

/** The address searched next, where in its list of `length` tokens, and up to where (the end of the
 *  list, or of the first `popular` of it: the ones a wallet most likely holds, see searchOrder):
 *  - one in its popular tokens (half done lately) goes on;
 *  - then one whose search is due (new, or a rest is over): its popular tokens come before the others'
 *    rest; to the end of the list when a search of all of them is due, else only them;
 *  - then one half done lately goes on, so it finishes.
 *  Null when they all rest. */
export function nextScan(
    states: ScanStates, addresses: string[], length: number, now: number, restMs: number,
    popular = length, fullRestMs = restMs, list?: string,
): { address: string, index: number, until: number } | null {
    const rests = {now, restMs, fullRestMs};
    const until = (s?: AddressScan) => (allDue(s, rests) ? length : Math.min(popular, length));
    // a search of all the tokens past its popular ones goes on where its long tail was left, a visit
    // before too (a short visit after another still gets to the end of it)
    const tail = (s?: AddressScan) => (allDue(s, rests) ? keptTail(s, length, popular, list) : 0);
    const at = (s: AddressScan) => (s.index >= popular && tail(s) > s.index ? tail(s) : s.index);
    const goOn = (inPopular: boolean) => {
        const address = addresses.find((a) => {
            const s = scanOf(states, a);
            return running(s, length, rests) && (s.index < popular) === inPopular;
        });
        const s = address ? scanOf(states, address) : undefined;
        return address && s ? {address, index: at(s), until: until(s)} : null;
    };
    const fresh = addresses.find((a) => {
        const s = scanOf(states, a);
        return !running(s, length, rests) && (allDue(s, rests) || popularDue(s, rests));
    });
    const start = (s?: AddressScan) => (popularDue(s, rests) ? 0 : tail(s)); // the popular ones first, when due
    return goOn(true)
        || (fresh ? {address: fresh, index: start(scanOf(states, fresh)), until: until(scanOf(states, fresh))} : null)
        || goOn(false);
}

/** How far a search of all the tokens is, over all the addresses (an address that isn't due one
 *  counts as searched, one half done as far as it is). Null while none is due: a search of the popular
 *  tokens alone takes seconds, and goes unshown. */
export function scanProgress(
    states: ScanStates, addresses: string[], length: number, now: number, restMs: number, fullRestMs = restMs,
    popular = 0, list?: string,
): { done: number, total: number } | null {
    const rests = {now, restMs, fullRestMs};
    if (!addresses.length || !length || !addresses.some((a) => allDue(scanOf(states, a), rests))) return null;
    const done = addresses.reduce((sum, a) => {
        const s = scanOf(states, a);
        if (!allDue(s, rests)) return sum + length;
        return sum + Math.max(running(s, length, rests) ? s.index : 0, keptTail(s, length, popular, list));
    }, 0);
    return {done, total: addresses.length * length};
}

/** The searches after a batch of the address's, now at `index` of the token list `list` (see listKey): at
 *  the end of it (`complete`), or where this search ends (`ended`: its popular tokens), or going on. */
export function afterBatch(
    states: ScanStates, address: string, index: number, complete: boolean, now: number, ended = complete,
    list?: string,
): ScanStates {
    const before = scanOf(states, address);
    const searched = wasSearched(before);
    const sameList = before?.tailList === list;
    return {
        ...states,
        [key(address)]: complete
            ? {index: 0, completedAt: now, popularAt: now, updatedAt: now, searched: true}
            : ended
                ? {index: 0, completedAt: before?.completedAt || 0, popularAt: now, updatedAt: now, searched,
                    tailIndex: before?.tailIndex, tailList: before?.tailList}
                : {index, completedAt: before?.completedAt || 0, popularAt: before?.popularAt, updatedAt: now, searched,
                    tailIndex: Math.max(sameList ? before?.tailIndex || 0 : 0, index), tailList: list},
    };
}

/** The searches with one of all the tokens of every address asked for (from their start). */
export function searchAllAgain(states: ScanStates, addresses: string[]): ScanStates {
    const next = {...states};
    addresses.forEach((a) => {
        const s = scanOf(states, a);
        next[key(a)] = {index: 0, completedAt: 0, popularAt: 0, updatedAt: 0, searched: wasSearched(s)};
    });
    return next;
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
