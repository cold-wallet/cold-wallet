// integrations/chains/readUtxo.ts — what a Bitcoin or Litecoin address holds, or a key (see utxoKeys): the sum of
// its addresses'. Asked of an esplora server that answers a browser without a key, one address a request:
// Bitcoin's of blockstream.info (mempool.space while it doesn't answer), Litecoin's of litecoinspace.org.
//
// A key's addresses are asked in turn on each of its two lines, until GAP of them in a row were never used, as
// wallets do (BIP 44): its change line only where the other was used. A kind of address with no history isn't
// asked again once another one has one: an account is of one kind.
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

/** What was found of a key: the kinds of address with a history on its network, and the addresses that have one
 *  (an address of the wallet's among them is counted in the key). */
export interface UtxoFound {
    kinds: ScriptKind[];
    used: string[];
}

/** What a read of a Bitcoin or Litecoin address or key gave: its balance (the read's `balances`), the network
 *  it is of (a key's, as its history says), and what was found of a key. `otherChecked`: a key with no history
 *  was looked for on Litecoin too. */
export interface UtxoRead extends ChainRead {
    network: UtxoNetwork;
    found?: UtxoFound;
    otherChecked?: boolean;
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
 * What an address or key (`address`, as it is kept) holds. `network`: the one it is on the wallet's list as; a key
 * that may be either Bitcoin's or Litecoin's is Bitcoin's there until its history is found on Litecoin.
 * `known`: what was found of the key before (its kinds with a history are asked, the others aren't).
 * `lookOnLitecoin`: a key with no history on Bitcoin is looked for on Litecoin too (where that server doesn't
 * answer, the key is read as Bitcoin's all the same, and not `otherChecked`).
 */
export async function readUtxo(address: string, network: UtxoNetwork, get: Esplora,
                               known?: UtxoFound, lookOnLitecoin = true): Promise<UtxoRead> {
    const parsed = parseUtxo(address);
    if (parsed && typeof parsed === 'object' && parsed.type === 'address') {
        const s = await servers(parsed.network, get)(parsed.address);
        return {network: parsed.network, balances: [balanceOf(parsed.network, address, s.sats)], missed: []};
    }
    const key = utxoKeyOf(address);
    if (!key) throw new ChainReadError(false, 'Not a Bitcoin or Litecoin address');
    const on = (n: UtxoNetwork) => key.kinds[n] ?? [];
    // (a key of Litecoin's alone, or found to be: its own; otherwise Bitcoin first)
    const first: UtxoNetwork = network === 'litecoin' || !on('bitcoin').length ? 'litecoin' : 'bitcoin';
    const kinds = known?.kinds.length ? known.kinds.filter((k) => on(first).includes(k)) : on(first);
    const read = await scan(key, first, kinds.length ? kinds : on(first), servers(first, get));
    if (read.found.used.length || first === 'litecoin' || !on('litecoin').length || !lookOnLitecoin) {
        return {network: first, balances: [balanceOf(first, address, read.sats)], missed: [], found: read.found};
    }
    let other;
    try {
        other = await scan(key, 'litecoin', on('litecoin'), servers('litecoin', get));
    } catch {
        // (Litecoin's server doesn't answer: what Bitcoin's said stands, and it is looked for there next time)
        return {network: 'bitcoin', balances: [balanceOf('bitcoin', address, read.sats)], missed: [], found: read.found};
    }
    const there = other.found.used.length > 0;
    return {network: there ? 'litecoin' : 'bitcoin', balances: [balanceOf(there ? 'litecoin' : 'bitcoin', address, there ? other.sats : 0n)],
        missed: [], found: there ? other.found : read.found, otherChecked: true};
}
