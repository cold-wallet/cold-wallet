// integrations/chains/readUtxo.ts — what a Bitcoin or Litecoin address holds, or a key (see utxoKeys): the sum of
// its addresses'. Asked of an esplora server that answers a browser without a key, one address a request:
// Bitcoin's of blockstream.info (mempool.space while it doesn't answer), Litecoin's of litecoinspace.org.
//
// A key's addresses are asked in turn on each of its two lines, until GAP of them in a row were never used, as
// wallets do (BIP 44): its change line only where the other was used. A kind of address with no history isn't
// asked again once another one has one: an account is of one kind.
//
// A key that may be either's (an xpub, ypub, zpub) is read on both: the same key can hold coins on each (one
// seed opened in Electrum and in Electrum-LTC gives the same zpub, its paths having no coin in them). What is on
// either is its owner's: the addresses are its key's on both networks, spent with the same private keys. The
// network it is on the list as is read each time; the other, each time once it has a history there, else now
// and then (`lookOnOther`).
import {ChainBalance, ChainRead, ChainReadError} from "./readChains";
import {keyAddress, parseUtxo, ScriptKind, UtxoKey, UtxoNetwork, utxoKeyOf} from "./utxoKeys";
import {formatUnits} from "viem";

/** Each network's servers, in the order they are asked. */
export const ESPLORA: { readonly [network in UtxoNetwork]: readonly string[] } = {
    bitcoin: ['https://blockstream.info/api', 'https://mempool.space/api'],
    litecoin: ['https://litecoinspace.org/api'],
};
/** Addresses in a row never used, after which a line has no more (BIP 44's). */
export const GAP = 20;
/** No key's line is asked past this many. */
const MOST = 2_000;

/** A request of a server (`host` and its path): its answer, given in turn with the others to the same server
 *  (see useChainAddressLoader). It throws a ChainReadError. `again`: one that didn't answer is asked again a moment
 *  after (the last of the network's servers left to ask: there is no other to ask instead). */
export type Esplora = (host: string, path: string, again: boolean) => Promise<unknown>;

/** The server of each network asked first, while it is kept: one asked instead of the first that didn't answer
 *  (see servers). Kept by the caller from one read to the next. */
export type ServerChoice = { [network in UtxoNetwork]?: { at: number; until: number } };
/** How long a server asked instead of the first is kept asked first; the first is tried again after that. */
export const KEEP_SERVER_MS = 10 * 60_000;
/** A read's options: `choice`, kept from one read to the next; `allKinds`: each kind of address of a key is
 *  asked, though one of them has a history already (asked for by hand). */
export interface UtxoOptions {
    choice?: ServerChoice;
    allKinds?: boolean;
}

/** What was found of a key on one network: the kinds of address with a history there, and the addresses that
 *  have one (an address of the wallet's among them is counted in the key). */
export interface UtxoFound {
    kinds: ScriptKind[];
    used: string[];
}
/** What was found of a key on each network it was read on. */
export type UtxoFinds = { [network in UtxoNetwork]?: UtxoFound };

/** What a read of a Bitcoin or Litecoin address or key gave: its balances (the read's `balances`: one, or one on
 *  each network where a key has a history), the network it is of (a key's, as its history says: the one it is on
 *  the list as, unless only the other has one), and what was found of a key. `otherChecked`: the network it isn't
 *  on the list as was read too. `missedNetworks`: one whose server didn't answer, its balance not read this time
 *  (with why: the read's `failure`). */
export interface UtxoRead extends ChainRead {
    network: UtxoNetwork;
    found?: UtxoFinds;
    otherChecked?: boolean;
    missedNetworks?: UtxoNetwork[];
}

/** An address's balance, in satoshi (litoshi): what it was paid and didn't spend, those not in a block yet too;
 *  and whether it ever had a history. */
const statsOf = (data: unknown): { sats: bigint; used: boolean } => {
    const d = data as { chain_stats?: Record<string, unknown>; mempool_stats?: Record<string, unknown> } | null;
    const n = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? BigInt(v) : null);
    const parts = [d?.chain_stats, d?.mempool_stats].map((s) => [n(s?.funded_txo_sum), n(s?.spent_txo_sum), n(s?.tx_count)]);
    if (parts.some((p) => p.some((v) => v === null))) throw new ChainReadError(false, 'The server gave a broken answer');
    const [[fc, sc, tc], [fm, sm, tm]] = parts as bigint[][];
    return {sats: fc - sc + fm - sm, used: tc + tm > 0n};
};

/** The servers of a network: the next one asked at once where one doesn't answer (after the last, the first: one
 *  kept first may fail where the first answers again), and the one that answers kept for the rest of the read,
 *  and for KEEP_SERVER_MS in `choice`. The one asked last of them, none other left, is asked `again`. */
function servers(network: UtxoNetwork, get: Esplora, choice: ServerChoice = {}) {
    const list = ESPLORA[network];
    const kept = choice[network];
    let at = kept && kept.until > Date.now() && kept.at >= 0 && kept.at < list.length ? kept.at : 0;
    return async (address: string) => {
        for (let tried = 1; ; tried++) {
            try {
                const stats = statsOf(await get(list[at], `/address/${address}`, tried >= list.length));
                if (at === 0) delete choice[network];
                else if (choice[network]?.at !== at) choice[network] = {at, until: Date.now() + KEEP_SERVER_MS};
                return stats;
            } catch (e) {
                if (tried >= list.length) throw e;
                at = (at + 1) % list.length;
            }
        }
    };
}

/** What a key's addresses of `kinds` hold on `network`: those with a history, and their sum. `cut`: a line was
 *  asked no further than MOST, still in use there (what is past it isn't counted). */
async function scan(key: UtxoKey, network: UtxoNetwork, kinds: ScriptKind[], ask: (a: string) => Promise<{ sats: bigint; used: boolean }>) {
    const found: UtxoFound = {kinds: [], used: []};
    let sats = 0n;
    let cut = false;
    for (const kind of kinds) {
        let had = false;
        for (const line of [0, 1] as const) {
            if (line === 1 && !had) break;
            let i = 0, unused = 0;
            for (; unused < GAP && i < MOST; i++) {
                const address = keyAddress(key, network, kind, line, i);
                const s = await ask(address);
                if (!s.used) {
                    unused++;
                    continue;
                }
                unused = 0;
                had = true;
                found.used.push(address);
                sats += s.sats;
            }
            if (unused < GAP) cut = true;
        }
        if (had) found.kinds.push(kind);
    }
    return {found, sats, cut};
}

const NATIVE = {bitcoin: 'BTC', litecoin: 'LTC'} as const;
const balanceOf = (network: UtxoNetwork, address: string, sats: bigint): ChainBalance =>
    ({network, address, symbol: NATIVE[network], decimals: 8, value: sats.toString(), formatted: formatUnits(sats, 8)});

/** What a key's read is when a line of it was cut (see scan): its addresses past MOST aren't counted, and the
 *  read says so as one that isn't whole (as a token missed: see useChainAddressLoader), not as a failure asked again. */
export const CUT = `addresses past ${MOST}`;

type Settled<T> = { r: T } | { e: unknown };
const settled = <T, >(p: Promise<T>): Promise<Settled<T>> => p.then((r) => ({r}), (e: unknown) => ({e}));
const asError = (e: unknown) => (e instanceof ChainReadError ? e : new ChainReadError(false, 'The network did not answer'));

/**
 * What an address or key (`address`, as it is kept) holds. `network`: the one it is on the wallet's list as (a key
 * that may be either's is Bitcoin's there until its history is found on Litecoin alone). `known`: what was found
 * of the key before (its kinds with a history are asked, the others aren't, unless `options.allKinds`).
 * `lookOnOther`: a key that may be either's is read on the other network too, though it has no history there yet.
 *
 * Of a key read on both, one network whose server doesn't answer is `missedNetworks` (its balance isn't read this
 * time; why: the read's `failure`), the other's read stands. With neither read, or only one with no history,
 * the read fails.
 */
export async function readUtxo(address: string, network: UtxoNetwork, get: Esplora,
                               known?: UtxoFinds, lookOnOther = true, options: UtxoOptions = {}): Promise<UtxoRead> {
    const parsed = parseUtxo(address);
    if (parsed && typeof parsed === 'object' && parsed.type === 'address') {
        const s = await servers(parsed.network, get, options.choice)(parsed.address);
        return {network: parsed.network, balances: [balanceOf(parsed.network, address, s.sats)], missed: []};
    }
    const key = utxoKeyOf(address);
    if (!key) throw new ChainReadError(false, 'Not a Bitcoin or Litecoin address');
    const on = (n: UtxoNetwork) => key.kinds[n] ?? [];
    const first: UtxoNetwork = on(network).length ? network : network === 'bitcoin' ? 'litecoin' : 'bitcoin';
    const second: UtxoNetwork | null = first === 'bitcoin' ? (on('litecoin').length ? 'litecoin' : null) : (on('bitcoin').length ? 'bitcoin' : null);
    const readOn = (n: UtxoNetwork) => {
        const had = options.allKinds ? [] : known?.[n]?.kinds.filter((k) => on(n).includes(k)) ?? [];
        return scan(key, n, had.length ? had : on(n), servers(n, get, options.choice));
    };
    const hadThere = !!second && !!known?.[second]?.used.length;
    // (each network's server is its own: both are asked at once, neither waiting for the other)
    const there = second && (hadThere || lookOnOther) ? settled(readOn(second)) : null;
    const here = await settled(readOn(first));
    const got = there && await there;
    const found: UtxoFinds = {};
    const read: UtxoRead = {network: first, balances: [], missed: [], found};
    const missedNet = (n: UtxoNetwork, e: unknown) => {
        // (its balance, if it had one, is kept as it was, and asked again with the retry)
        if (known?.[n]) found[n] = known[n];
        read.missedNetworks = [...(read.missedNetworks ?? []), n];
        read.failure = asError(e);
    };
    if ('r' in here) {
        found[first] = here.r.found;
        read.balances.push(balanceOf(first, address, here.r.sats));
    }
    if (second && !got && known?.[second]) found[second] = known[second];
    if (second && got) {
        if ('r' in got) {
            found[second] = got.r.found;
            read.otherChecked = true;
            if (got.r.found.used.length) read.balances.push(balanceOf(second, address, got.r.sats));
        } else if (hadThere) {
            missedNet(second, got.e);
        } else if (known?.[second]) {
            // (not read there: what was found stays, and it is looked for again next time)
            found[second] = known[second];
        }
    }
    if (!('r' in here)) {
        // (the first network's server didn't answer: the read stands only on the other's history)
        if (!second || !got || !('r' in got) || !got.r.found.used.length) throw here.e;
        missedNet(first, here.e);
    } else if (second && got && 'r' in got && !here.r.found.used.length && got.r.found.used.length) {
        // (a history on the other network alone: it is that one's on the list from now on)
        read.network = second;
    }
    if (('r' in here && here.r.cut) || (got && 'r' in got && got.r.cut)) read.missed = [CUT];
    return read;
}
