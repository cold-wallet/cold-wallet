// integrations/metamask/scanQueue.ts — which of the wallet's addresses has its tokens searched next.
// Each address has its own search, saved on this device: a new address doesn't send the others' back to
// the start, and the addresses are searched one at a time (the public nodes are asked less at once).
// The popular tokens (the head of the list, see searchOrder) are searched often; all of them, the long
// tail too, seldom (or when asked).
// A network whose nodes refuse doesn't hold the others up, nor are its tokens taken for read: the search goes
// on without it, and it is caught up on by itself from where it stopped (see Behind).
import {MetaMaskAccount} from "./MetaMaskWallet";

/** A network the search went on without: its tokens from this place of the list on aren't read yet. */
export interface Behind {
    index: number;
    /** the token at that place, as in tailToken */
    token?: string;
    /** a search of all the tokens ended without them: they are missing to the end of the list, not only among
     *  the popular ones */
    whole?: boolean;
}

/** What is saved of the token search of one address. */
export interface AddressScan {
    /** where the search is in the address's list of tokens; 0 between searches */
    index: number;
    /** when a search last reached the end of the list (0: never, or a whole one was asked for) */
    completedAt: number;
    /** how old what is known of the popular tokens is: when the last search of them that ended began */
    popularAt?: number;
    /** when the search of them going on began (none past them) */
    popularFrom?: number;
    /** how far a search of all the tokens has got, kept between visits: its long tail goes on from there
     *  after the popular tokens are searched again (none once it reached the end) */
    tailIndex?: number;
    /** the token at that place (see tokenId): the list changes (the coin directory, Binance's coins), and
     *  the place is found again by it */
    tailToken?: string;
    /** the last batch: a half-done search older than the rest starts over (its start has aged out) */
    updatedAt: number;
    /** a whole search was done at some time (also while the next one goes) */
    searched?: boolean;
    /** the networks still to be caught up on, by chain id (none: left out) */
    behind?: { [chainId: string]: Behind };
    /** a search of the popular tokens was asked for (see askPopular) and hasn't ended yet */
    asked?: boolean;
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

/** A search of the address got to the end of the list at some time, maybe without some network. */
export const wentThrough = (scan: AddressScan | undefined) => !!scan && (!!scan.searched || !!scan.completedAt);
/** A whole search of the address was done at some time, on every network. (Not said in a search saved long ago:
 *  then one that ended was.) */
export const wasSearched = (scan: AddressScan | undefined) => !!scan && (scan.searched ?? !!scan.completedAt);

/** The rests between searches: of the popular tokens (`restMs`; also how long a half-done search waits to
 *  go on — older, its start has aged out and it starts over), and of all of them (`fullRestMs`). */
interface Rests { now: number, restMs: number, fullRestMs: number }

const running = (s: AddressScan | undefined, length: number, {now, restMs}: Rests): s is AddressScan =>
    !!s && s.index > 0 && s.index < length && now - s.updatedAt < restMs;
/** A search of all the tokens is due: never done, or done longer than the long rest ago. */
const allDue = (s: AddressScan | undefined, {now, fullRestMs}: Rests) => !s?.completedAt || now - s.completedAt >= fullRestMs;
/** When the popular tokens were last searched (states saved before that was kept: with all of them). */
const popularSearched = (s: AddressScan) => s.popularAt || s.completedAt || 0;
const popularDue = (s: AddressScan | undefined, {now, restMs}: Rests) => !s || now - popularSearched(s) >= restMs;
/** Within `ms` before now (a time ahead of the clock, set back since, isn't). */
const within = (at: number | undefined, now: number, ms: number) => !!at && now >= at && now - at < ms;

/** A token of the search, the same in any list: its chain and contract (the coin's own: its symbol). */
export const tokenId = ({chainId, token, symbol, coinId}: { chainId: number, token?: string, symbol: string, coinId?: string }) =>
    `${chainId}:${(token || symbol).toLowerCase()}:${coinId || ''}`;

/** The token at each place of a list, and the place of each token (see tokenPlaces). */
export interface TokenPlaces {
    at: (index: number) => string | undefined;
    find: (id: string) => number;
}

/** The places of the tokens of `list`. */
export function tokenPlaces(list: { chainId: number, token?: string, symbol: string, coinId?: string }[]): TokenPlaces {
    const index = new Map<string, number>();
    list.forEach((r, i) => { const id = tokenId(r); if (!index.has(id)) index.set(id, i); });
    return {at: (i) => (list[i] ? tokenId(list[i]) : undefined), find: (id) => index.get(id) ?? -1};
}

/** Where a search of all the tokens left the long tail, in the list as it is now: the place of the token
 *  it was at, when the list changed since (gone from it, or now one of the popular ones: the place as it
 *  was, near enough). */
const tailPlace = (s: AddressScan | undefined, popular: number, places?: TokenPlaces) => {
    const t = s?.tailIndex || 0;
    if (!t || !places || !s?.tailToken || places.at(t) === s.tailToken) return t;
    const found = places.find(s.tailToken);
    return found >= popular ? found : t;
};
/** That place, kept between visits, when it is in the long tail (a search of the popular tokens alone
 *  leaves none); 0 if none. */
const keptTail = (s: AddressScan | undefined, length: number, popular: number, places?: TokenPlaces) => {
    const t = tailPlace(s, popular, places);
    return t >= popular && t < length ? t : 0;
};

/** A network to catch up on: its tokens of the list from `at` up to `end` aren't read. */
export interface BehindPart { chainId: number, at: number, end: number, whole: boolean }

/** The networks an address's search is behind on, as the list is now. While the search goes on, up to where it
 *  has got (from there on it asks that network itself again); once it ended, up to where it ended. */
export function behindOf(
    s: AddressScan | undefined, length: number, now: number, restMs: number,
    popular = length, fullRestMs = restMs, places?: TokenPlaces,
): BehindPart[] {
    if (!s?.behind) return [];
    const all = allDue(s, {now, restMs, fullRestMs});
    const reached = Math.max(s.index, keptTail(s, length, popular, places));
    return Object.entries(s.behind).flatMap(([chainId, b]) => {
        const found = b.token && places && places.at(b.index) !== b.token ? places.find(b.token) : -1;
        const at = found >= 0 ? found : b.index;
        const end = all ? reached : b.whole ? length : s.index > 0 ? Math.min(s.index, popular) : Math.min(popular, length);
        return at < end ? [{chainId: Number(chainId), at, end, whole: !!b.whole}] : [];
    });
}

/** What the search is behind on after a batch: what it was, and the networks that `refused` in it, each from the
 *  first place not read. */
export function behindAfter(parts: BehindPart[], refused: Map<number, number>, places?: TokenPlaces): { [chainId: string]: Behind } {
    const behind: { [chainId: string]: Behind } = {};
    const put = (chainId: number, index: number, whole: boolean) => {
        behind[chainId] = {index, token: places?.at(index), ...(whole ? {whole} : {})};
    };
    parts.forEach((p) => put(p.chainId, p.at, p.whole));
    refused.forEach((at, chainId) => {
        const was = behind[chainId];
        if (!was || at < was.index) put(chainId, at, !!was?.whole);
    });
    return behind;
}

/** The searches after a network was caught up on to `index` (null: to the end of what was missing). */
export function afterCatchUp(states: ScanStates, address: string, chainId: number, index: number | null, places?: TokenPlaces): ScanStates {
    const s = scanOf(states, address);
    // (the search was started over meanwhile, or the address taken off the list)
    if (!s?.behind?.[chainId]) return states;
    const {[chainId]: was, ...others} = s.behind;
    const behind = index === null ? others : {...others, [chainId]: {...was, index, token: places?.at(index)}};
    const rest = {...s};
    delete rest.behind;
    // (the last of those the whole search ended without: it is whole now)
    const whole = index === null && !!was.whole && !Object.values(others).some((b) => b.whole);
    return {...states, [key(address)]: {...rest, ...(Object.keys(behind).length ? {behind} : {}), ...(whole ? {searched: true} : {})}};
}

/** The address searched next, where in its list of `length` tokens, and up to where (the end of the
 *  list, or of the first `popular` of it: the ones a wallet most likely holds, see searchOrder):
 *  - one in its popular tokens (half done lately) goes on;
 *  - then one whose popular tokens were asked for (see askPopular), though it rests or is half done past
 *    them: its long tail goes on later from where it is;
 *  - then one whose search is due (new, or a rest is over): its popular tokens come before the others'
 *    rest; to the end of the list when a search of all of them is due, else only them;
 *  - then one half done lately goes on, so it finishes.
 *  Null when they all rest. */
export function nextScan(
    states: ScanStates, addresses: string[], length: number, now: number, restMs: number,
    popular = length, fullRestMs = restMs, places?: TokenPlaces,
): { address: string, index: number, until: number } | null {
    const rests = {now, restMs, fullRestMs};
    const until = (s?: AddressScan) => (allDue(s, rests) ? length : Math.min(popular, length));
    // a search of all the tokens past its popular ones goes on where its long tail was left, a visit
    // before too (a short visit after another still gets to the end of it)
    const tail = (s?: AddressScan) => (allDue(s, rests) ? keptTail(s, length, popular, places) : 0);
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
    const asked = popular > 0 ? addresses.find((a) => scanOf(states, a)?.asked) : undefined;
    return goOn(true)
        || (asked ? {address: asked, index: 0, until: until(scanOf(states, asked))} : null)
        || (fresh ? {address: fresh, index: start(scanOf(states, fresh)), until: until(scanOf(states, fresh))} : null)
        || goOn(false);
}

/** How far a search of all the tokens is, over all the addresses (an address that isn't due one
 *  counts as searched, one half done as far as it is). Null while none is due: a search of the popular
 *  tokens alone takes seconds, and goes unshown unless it was asked for (see askedProgress). */
export function scanProgress(
    states: ScanStates, addresses: string[], length: number, now: number, restMs: number, fullRestMs = restMs,
    popular = 0, places?: TokenPlaces,
): { done: number, total: number } | null {
    const rests = {now, restMs, fullRestMs};
    if (!addresses.length || !length || !addresses.some((a) => allDue(scanOf(states, a), rests))) return null;
    const done = addresses.reduce((sum, a) => {
        const s = scanOf(states, a);
        if (!allDue(s, rests)) return sum + length;
        return sum + Math.max(running(s, length, rests) ? s.index : 0, keptTail(s, length, popular, places));
    }, 0);
    return {done, total: addresses.length * length};
}

/** How far the searches of the popular tokens asked for are (see askPopular), over the addresses they were
 *  asked for; null when none was. */
export function askedProgress(
    states: ScanStates, addresses: string[], length: number, now: number, restMs: number, popular: number,
): { done: number, total: number } | null {
    const asked = addresses.map((a) => scanOf(states, a)).filter((s) => s?.asked);
    if (!asked.length || !length || !popular) return null;
    const rests = {now, restMs, fullRestMs: restMs};
    // (one past them, in its long tail, hasn't begun them yet)
    const done = asked.reduce((sum, s) => sum + (running(s, length, rests) && s.index < popular ? s.index : 0), 0);
    return {done, total: asked.length * popular};
}

/** The searches after a batch of the address's, `from` a place of its list of tokens to `index` (`places`: of
 *  which the popular ones are the first `popular`): at the end of it (`complete`), or where this search ends
 *  (`ended`: its popular tokens), or going on. `behind`: the networks it goes on, or ends, without. */
export function afterBatch(
    states: ScanStates, address: string, index: number, complete: boolean, now: number, ended = complete,
    places?: TokenPlaces, popular = 0, from = index, behind: { [chainId: string]: Behind } = {},
): ScanStates {
    const before = scanOf(states, address);
    // of a search of the popular tokens called off meanwhile (they were asked for again, see askPopular)
    if (from > 0 && from < popular && from !== (before?.index || 0)) return states;
    const searched = wasSearched(before);
    const tail = Math.max(tailPlace(before, popular, places), index);
    // the popular tokens ended with this batch (also on the way to the rest): they are no longer asked for.
    // (Told by this, not by when they were asked for: the device's clock may be set back meanwhile)
    const popularEnded = from < popular && index >= popular;
    const asked = before?.asked && !popularEnded ? {asked: true} : {};
    const began = Math.min(now, (from > 0 && before?.popularFrom) || now);
    const popularAt = popularEnded ? began : before?.popularAt;
    const popularFrom = index < popular ? {popularFrom: began} : {};
    const without = Object.entries(behind);
    const left = !without.length ? {}
        : {behind: complete ? Object.fromEntries(without.map(([chainId, b]) => [chainId, {...b, whole: true}])) : behind};
    return {
        ...states,
        [key(address)]: {...asked, ...left, ...(complete
            ? {index: 0, completedAt: now, popularAt: popularAt || now, updatedAt: now, searched: searched || !without.length}
            : ended
                ? {index: 0, completedAt: before?.completedAt || 0, popularAt: popularAt || now, updatedAt: now, searched,
                    tailIndex: before?.tailIndex, tailToken: before?.tailToken}
                : {...popularFrom, index, completedAt: before?.completedAt || 0, popularAt,
                    updatedAt: now, searched, tailIndex: tail, tailToken: places?.at(tail)})},
    };
}

/** The searches with one of the popular tokens of these addresses asked for (a click on refresh), not waiting
 *  for their rest to end: each at most once per `gapMs`. One never begun is left as it is: it starts with
 *  them anyway. The same object when there is nothing to ask for. */
export function askPopular(states: ScanStates, addresses: string[], now: number, gapMs: number): ScanStates {
    const next = {...states};
    let any = false;
    addresses.forEach((a) => {
        const s = scanOf(states, a);
        if (!s || (!s.asked && within(popularSearched(s), now, gapMs))) return;
        // one going on answers it when it began lately; an older one (left half done on an earlier visit)
        // starts over: what it read first is old. (The long tail's place is kept apart, see tailIndex)
        const index = within(s.popularFrom, now, gapMs) ? s.index : 0;
        if (s.asked && s.index === index) return;
        next[key(a)] = {...s, index, asked: true};
        any = true;
    });
    return any ? next : states;
}

/** The searches after the popular part of the list grew past its first `before` tokens (Binance's coins
 *  came after the list was made: they move up from the long tail). One already past those first ones goes
 *  back to where the new ones begin, else it would pass them by until its popular tokens are searched
 *  again; its long tail goes on from where it was (see tailToken). The same object when none is past them. */
export function popularGrew(states: ScanStates, addresses: string[], before: number): ScanStates {
    const next = {...states};
    let any = false;
    addresses.forEach((a) => {
        const s = scanOf(states, a);
        if (!s || s.index <= before) return;
        next[key(a)] = {...s, index: before};
        any = true;
    });
    return any ? next : states;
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
