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
 *  (see ChainAddressLoader). It throws a ChainReadError. */
export type Esplora = (host: string, path: string) => Promise<unknown>;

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

/** The servers of a network, the one that answers kept for the rest of a read. */
function servers(network: UtxoNetwork, get: Esplora) {
    let at = 0;
    return async (address: string) => {
        for (;;) {
            try {
                return statsOf(await get(ESPLORA[network][at], `/address/${address}`));
            } catch (e) {
                if (at + 1 >= ESPLORA[network].length) throw e;
                at++;
            }
        }
    };
}

/** What a key's addresses of `kinds` hold on `network`: those with a history, and their sum. */
async function scan(key: UtxoKey, network: UtxoNetwork, kinds: ScriptKind[], ask: (a: string) => Promise<{ sats: bigint; used: boolean }>) {
    const found: UtxoFound = {kinds: [], used: []};
    let sats = 0n;
    for (const kind of kinds) {
        let had = false;
        for (const line of [0, 1] as const) {
            if (line === 1 && !had) break;
            for (let i = 0, unused = 0; unused < GAP && i < MOST; i++) {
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
        }
        if (had) found.kinds.push(kind);
    }
    return {found, sats};
}

const NATIVE = {bitcoin: 'BTC', litecoin: 'LTC'} as const;
const balanceOf = (network: UtxoNetwork, address: string, sats: bigint): ChainBalance =>
    ({network, address, symbol: NATIVE[network], decimals: 8, value: sats.toString(), formatted: formatUnits(sats, 8)});

/**
 * What an address or key (`address`, as it is kept) holds. `network`: the one it is on the wallet's list as (a key
 * that may be either's is Bitcoin's there until its history is found on Litecoin alone). `known`: what was found
 * of the key before (its kinds with a history are asked, the others aren't). `lookOnOther`: a key that may be
 * either's is read on the other network too, though it has no history there yet.
 */
export async function readUtxo(address: string, network: UtxoNetwork, get: Esplora,
                               known?: UtxoFinds, lookOnOther = true): Promise<UtxoRead> {
    const parsed = parseUtxo(address);
    if (parsed && typeof parsed === 'object' && parsed.type === 'address') {
        const s = await servers(parsed.network, get)(parsed.address);
        return {network: parsed.network, balances: [balanceOf(parsed.network, address, s.sats)], missed: []};
    }
    const key = utxoKeyOf(address);
    if (!key) throw new ChainReadError(false, 'Not a Bitcoin or Litecoin address');
    const on = (n: UtxoNetwork) => key.kinds[n] ?? [];
    const first: UtxoNetwork = on(network).length ? network : network === 'bitcoin' ? 'litecoin' : 'bitcoin';
    const second: UtxoNetwork | null = first === 'bitcoin' ? (on('litecoin').length ? 'litecoin' : null) : (on('bitcoin').length ? 'bitcoin' : null);
    const readOn = (n: UtxoNetwork) => {
        const had = known?.[n]?.kinds.filter((k) => on(n).includes(k)) ?? [];
        return scan(key, n, had.length ? had : on(n), servers(n, get));
    };
    const hadThere = !!second && !!known?.[second]?.used.length;
    const readThere = !!second && (hadThere || lookOnOther);
    // (each network's server is its own: both are asked at once, neither waiting for the other)
    const there = readThere ? readOn(second as UtxoNetwork).then((r) => ({r}), (e: unknown) => ({e})) : null;
    const one = await readOn(first);
    const found: UtxoFinds = {[first]: one.found};
    const read: UtxoRead = {network: first, balances: [balanceOf(first, address, one.sats)], missed: [], found};
    if (!second || !there) {
        if (second && known?.[second]) found[second] = known[second];
        return read;
    }
    const got = await there;
    if (!('r' in got)) {
        // (its server doesn't answer: what the first said stands; the other's balance, if it had one, is kept
        // as it was, and asked again with the retry)
        if (hadThere) {
            found[second] = known?.[second];
            read.missedNetworks = [second];
            read.failure = got.e instanceof ChainReadError ? got.e : new ChainReadError(false, 'The network did not answer');
        }
        return read;
    }
    const other = got.r;
    found[second] = other.found;
    read.otherChecked = true;
    if (other.found.used.length) read.balances.push(balanceOf(second, address, other.sats));
    // (a history on the other network alone: it is that one's on the list from now on)
    if (!one.found.used.length && other.found.used.length) read.network = second;
    return read;
}
