// integrations/chains/readChains.ts — what a Tron or TON address holds, from a public API that answers a browser
// without a key: TronGrid (Tron's) and tonapi (TON's). An address's every token comes in one answer, so there is
// no search here as for an EVM one (see useMetaMaskLoader). Only the tokens CoinGecko names as a coin of its
// directory are counted: the rest is mostly tokens sent to everyone unasked, worth nothing, and a token the
// directory doesn't name couldn't be priced by its symbol anyway.
import axios from "axios";
import {formatUnits} from "viem";
import CoinGeckoCurrencyResponse from "../coingecko/CoinGeckoCurrencyResponse";
import {CHAIN_PLATFORMS} from "../coingecko/platforms";
import {inTime} from "../answerTime";
import {ChainNetwork, tonRawOf} from "./chainAddresses";

export const TRONGRID = 'https://api.trongrid.io';
export const TONAPI = 'https://tonapi.io';

/** A balance of a Tron, TON, Bitcoin, Litecoin or Solana address. */
export interface ChainBalance {
    network: ChainNetwork;
    /** the address, as it is kept (see keptAddress) */
    address: string;
    symbol: string;
    /** the token's contract, as the network's API gives it (Tron's in base58, TON's "0:…", Solana's mint); none:
     *  the network's own coin */
    token?: string;
    decimals: number;
    /** in the token's smallest units */
    value: string;
    formatted: string;
}

/** What a read of an address gave: its balances, and the tokens it holds that couldn't be told this time
 *  (`missed`: their contracts; a TRC-20 token's decimals weren't given), with why (`failure`). */
export interface ChainRead {
    balances: ChainBalance[];
    missed: string[];
    failure?: ChainReadError;
}

/** The network's own coin, and how many decimals it has. */
export const NATIVE: { readonly [network in ChainNetwork]: { symbol: string; decimals: number; name: string } } = {
    tron: {symbol: 'TRX', decimals: 6, name: 'Tron'},
    ton: {symbol: 'TON', decimals: 9, name: 'TON'},
    bitcoin: {symbol: 'BTC', decimals: 8, name: 'Bitcoin'},
    litecoin: {symbol: 'LTC', decimals: 8, name: 'Litecoin'},
    solana: {symbol: 'SOL', decimals: 9, name: 'Solana'},
};

/** Why an answer didn't come: the API asked to wait (too many requests from this device's network), or
 *  something else (no answer, a broken one). `final`: it answered, and won't answer otherwise (a contract
 *  without decimals). */
export class ChainReadError extends Error {
    /** `source`: the server that said it, where it was one of several (see failure) */
    constructor(public readonly busy: boolean, message: string, public readonly final = false, public readonly source?: string) {
        super(message);
    }
}

/** The tokens counted on a network: contract (as its API gives it) → the directory's symbol for its coin.
 *  Null: the directory isn't here (only the network's own coin can be told then). */
export function chainTokens(directory: { [symbol: string]: CoinGeckoCurrencyResponse } | null,
                            network: 'tron' | 'ton' | 'solana'): Map<string, string> | null {
    if (!directory) return null;
    const platform = CHAIN_PLATFORMS[network];
    const tokens = new Map<string, string>();
    Object.entries(directory).forEach(([symbol, coin]) => {
        const contract = coin.platforms?.[platform]?.trim();
        if (!contract || symbol === NATIVE[network].symbol) return;
        const key = network === 'ton' ? tonRawOf(contract) : contract;
        if (key && !tokens.has(key)) tokens.set(key, symbol);
    });
    return tokens;
}

const balance = (network: ChainNetwork, address: string, symbol: string, decimals: number, value: bigint,
                 token?: string): ChainBalance => ({
    network, address, symbol, decimals, value: value.toString(), formatted: formatUnits(value, decimals),
    ...(token ? {token} : {}),
});

export const failure = (e: unknown, what: string): ChainReadError => {
    const status = (e as { response?: { status?: number } })?.response?.status;
    return new ChainReadError(status === 429, `${what} didn’t answer${status ? ` (${status})` : ''}`, false, what);
};

const big = (n: unknown): bigint => {
    try {
        return typeof n === 'number' || typeof n === 'string' ? BigInt(n) : 0n;
    } catch {
        return 0n;
    }
};

/** All the TRX an account has: free, staked (for energy or bandwidth, its own or lent to others), and on its
 *  way back from staking; staked the way before Stake 2.0 too (Stake 1.0: it stays so until it is unstaked).
 *  In sun. */
export function tronTotal(account: Record<string, unknown> | undefined): bigint {
    if (!account) return 0n;
    const resource = (account.account_resource || {}) as Record<string, unknown>;
    const list = (v: unknown) => (Array.isArray(v) ? v : []) as Record<string, unknown>[];
    let sum = big(account.balance);
    // Stake 2.0
    list(account.frozenV2).forEach((f) => { sum += big(f?.amount); });
    list(account.unfrozenV2).forEach((f) => { sum += big(f?.unfreeze_amount); });
    sum += big(account.delegated_frozenV2_balance_for_bandwidth);
    sum += big(resource.delegated_frozenV2_balance_for_energy);
    // Stake 1.0
    list(account.frozen).forEach((f) => { sum += big(f?.frozen_balance); });
    sum += big((resource.frozen_balance_for_energy as Record<string, unknown> | undefined)?.frozen_balance);
    sum += big(account.delegated_frozen_balance_for_bandwidth);
    sum += big(resource.delegated_frozen_balance_for_energy);
    return sum;
}

/** A TRC-20 token's decimals, asked of the contract (they never change). A contract that ran and gave none
 *  (it reverted: no decimals() of its own), or that isn't one, won't ever: `final`. */
export async function tronDecimals(contract: string, owner: string): Promise<number> {
    let answer;
    try {
        answer = await axios.post(`${TRONGRID}/wallet/triggerconstantcontract`,
            {owner_address: owner, contract_address: contract, function_selector: 'decimals()', visible: true}, inTime());
    } catch (e) {
        throw failure(e, 'TronGrid');
    }
    const hex = answer.data?.constant_result?.[0];
    const decimals = typeof hex === 'string' && /^[0-9a-f]{1,64}$/i.test(hex) ? parseInt(hex, 16) : NaN;
    if (Number.isInteger(decimals) && decimals >= 0 && decimals <= 36) return decimals;
    // (anything else, a node's error of the moment among them: asked again)
    const result = answer.data?.result;
    const final = result?.result === true || result?.code === 'CONTRACT_VALIDATE_ERROR';
    throw new ChainReadError(false, 'TronGrid gave no decimals', final);
}

/** What a Tron address holds: its TRX, and its tokens of `tokens` (null: the TRX alone). `decimalsOf`: a
 *  token's decimals, known before or asked (see tronDecimals); a token whose decimals don't come is `missed`,
 *  one given up on (null) is left out (it can't be told without them), the others are read all the same. `paced`: how the account is asked (in
 *  turn with TronGrid's other requests). */
export async function readTron(address: string, tokens: Map<string, string> | null,
                               decimalsOf: (contract: string) => Promise<number | null>,
                               paced: <T>(ask: () => Promise<T>) => Promise<T> = (ask) => ask()): Promise<ChainRead> {
    const answer = await paced(async () => {
        try {
            return await axios.get(`${TRONGRID}/v1/accounts/${address}`, inTime());
        } catch (e) {
            throw failure(e, 'TronGrid');
        }
    });
    const data = answer.data?.data;
    if (!answer.data?.success && !Array.isArray(data)) throw new ChainReadError(false, 'TronGrid gave a broken answer');
    // (an address nothing was ever sent to: none)
    const account = Array.isArray(data) ? data[0] as Record<string, unknown> | undefined : undefined;
    const read: ChainRead = {balances: [balance('tron', address, 'TRX', 6, tronTotal(account))], missed: []};
    if (!tokens) return read;
    const held = (Array.isArray(account?.trc20) ? account.trc20 : []) as Record<string, string>[];
    for (const entry of held) {
        for (const [contract, raw] of Object.entries(entry || {})) {
            const symbol = tokens.get(contract);
            const value = big(raw);
            if (!symbol || value <= 0n) continue;
            let decimals: number | null;
            try {
                decimals = await decimalsOf(contract);
            } catch (e) {
                read.missed.push(contract);
                read.failure ??= e instanceof ChainReadError ? e : new ChainReadError(false, 'TronGrid gave no decimals');
                continue;
            }
            if (decimals === null) continue;
            read.balances.push(balance('tron', address, symbol, decimals, value, contract));
        }
    }
    return read;
}

/** What a TON address holds: its TON, and its jettons of `tokens` (null: the TON alone). */
export async function readTon(address: string, tokens: Map<string, string> | null): Promise<ChainRead> {
    const raw = tonRawOf(address);
    if (!raw) throw new ChainReadError(false, 'Not a TON address');
    // (one nothing was ever sent to is "nonexist", with a balance of 0)
    let account, jettons;
    try {
        account = await axios.get(`${TONAPI}/v2/accounts/${raw}`, inTime());
        jettons = tokens ? await axios.get(`${TONAPI}/v2/accounts/${raw}/jettons`, inTime()) : null;
    } catch (e) {
        throw failure(e, 'tonapi');
    }
    if (account.data?.balance === undefined) throw new ChainReadError(false, 'tonapi gave a broken answer');
    const found = [balance('ton', address, 'TON', 9, big(account.data.balance))];
    const listed = jettons?.data?.balances;
    // (asked, and no list: the jettons kept stay, rather than all of them going)
    if (jettons && !Array.isArray(listed)) throw new ChainReadError(false, 'tonapi gave a broken answer');
    const held = Array.isArray(listed) ? listed : [];
    held.forEach((j: { balance?: unknown; jetton?: { address?: string; decimals?: unknown } }) => {
        const master = typeof j?.jetton?.address === 'string' ? tonRawOf(j.jetton.address) : null;
        const symbol = master && tokens?.get(master);
        const decimals = Number(j?.jetton?.decimals);
        const value = big(j?.balance);
        if (!symbol || !Number.isInteger(decimals) || decimals < 0 || decimals > 36 || value <= 0n) return;
        found.push(balance('ton', address, symbol, decimals, value, master));
    });
    return {balances: found, missed: []};
}
