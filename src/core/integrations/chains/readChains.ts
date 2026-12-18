// integrations/chains/readChains.ts — what a Tron or TON address holds, from a public API that answers a browser
// without a key: TronGrid (Tron's) and tonapi (TON's). An address's every token comes in one answer, so there is
// no search here as for an EVM one (see MetaMaskLoader). Only the tokens CoinGecko names as a coin of its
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

/** A balance of a Tron or TON address. */
export interface ChainBalance {
    network: ChainNetwork;
    /** the address, as it is kept (see keptAddress) */
    address: string;
    symbol: string;
    /** the token's contract, as the network's API gives it (Tron's in base58, TON's "0:…"); none: the
     *  network's own coin */
    token?: string;
    decimals: number;
    /** in the token's smallest units */
    value: string;
    formatted: string;
}

/** The network's own coin, and how many decimals it has. */
export const NATIVE: { readonly [network in ChainNetwork]: { symbol: string; decimals: number; name: string } } = {
    tron: {symbol: 'TRX', decimals: 6, name: 'Tron'},
    ton: {symbol: 'TON', decimals: 9, name: 'TON'},
};

/** Why an answer didn't come: the API asked to wait (too many requests from this device's network), or
 *  something else (no answer, a broken one). */
export class ChainReadError extends Error {
    constructor(public readonly busy: boolean, message: string) {
        super(message);
    }
}

/** The tokens counted on a network: contract (as its API gives it) → the directory's symbol for its coin.
 *  Null: the directory isn't here (only the network's own coin can be told then). */
export function chainTokens(directory: { [symbol: string]: CoinGeckoCurrencyResponse } | null,
                            network: ChainNetwork): Map<string, string> | null {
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

const failure = (e: unknown, what: string): ChainReadError => {
    const status = (e as { response?: { status?: number } })?.response?.status;
    return new ChainReadError(status === 429, `${what} didn’t answer${status ? ` (${status})` : ''}`);
};

const big = (n: unknown): bigint => {
    try {
        return typeof n === 'number' || typeof n === 'string' ? BigInt(n) : 0n;
    } catch {
        return 0n;
    }
};

/** All the TRX an account has: free, staked (for energy or bandwidth, its own or lent to others), and on its
 *  way back from staking. In sun. */
export function tronTotal(account: Record<string, unknown> | undefined): bigint {
    if (!account) return 0n;
    let sum = big(account.balance);
    (Array.isArray(account.frozenV2) ? account.frozenV2 : []).forEach((f: { amount?: unknown }) => { sum += big(f?.amount); });
    (Array.isArray(account.unfrozenV2) ? account.unfrozenV2 : []).forEach((f: { unfreeze_amount?: unknown }) => { sum += big(f?.unfreeze_amount); });
    sum += big(account.delegated_frozenV2_balance_for_bandwidth);
    sum += big((account.account_resource as Record<string, unknown> | undefined)?.delegated_frozenV2_balance_for_energy);
    return sum;
}

/** A TRC-20 token's decimals, asked of the contract (they never change). */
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
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) throw new ChainReadError(false, 'TronGrid gave no decimals');
    return decimals;
}

/** What a Tron address holds: its TRX, and its tokens of `tokens` (null: the TRX alone). `decimalsOf`: a
 *  token's decimals, known before or asked (see tronDecimals). */
export async function readTron(address: string, tokens: Map<string, string> | null,
                               decimalsOf: (contract: string) => Promise<number>): Promise<ChainBalance[]> {
    let answer;
    try {
        answer = await axios.get(`${TRONGRID}/v1/accounts/${address}`, inTime());
    } catch (e) {
        throw failure(e, 'TronGrid');
    }
    const data = answer.data?.data;
    if (!answer.data?.success && !Array.isArray(data)) throw new ChainReadError(false, 'TronGrid gave a broken answer');
    // (an address nothing was ever sent to: none)
    const account = Array.isArray(data) ? data[0] as Record<string, unknown> | undefined : undefined;
    const found = [balance('tron', address, 'TRX', 6, tronTotal(account))];
    if (!tokens) return found;
    const held = (Array.isArray(account?.trc20) ? account.trc20 : []) as Record<string, string>[];
    for (const entry of held) {
        for (const [contract, raw] of Object.entries(entry || {})) {
            const symbol = tokens.get(contract);
            const value = big(raw);
            if (!symbol || value <= 0n) continue;
            found.push(balance('tron', address, symbol, await decimalsOf(contract), value, contract));
        }
    }
    return found;
}

/** What a TON address holds: its TON, and its jettons of `tokens` (null: the TON alone). */
export async function readTon(address: string, tokens: Map<string, string> | null): Promise<ChainBalance[]> {
    const raw = tonRawOf(address);
    if (!raw) throw new ChainReadError(false, 'Not a TON address');
    let account, jettons;
    try {
        account = await axios.get(`${TONAPI}/v2/accounts/${raw}`, inTime());
        jettons = tokens ? await axios.get(`${TONAPI}/v2/accounts/${raw}/jettons`, inTime()) : null;
    } catch (e) {
        // (one nothing was ever sent to: there is no such account yet)
        if ((e as { response?: { status?: number } })?.response?.status === 404) return [balance('ton', address, 'TON', 9, 0n)];
        throw failure(e, 'tonapi');
    }
    if (account.data?.balance === undefined) throw new ChainReadError(false, 'tonapi gave a broken answer');
    const found = [balance('ton', address, 'TON', 9, big(account.data.balance))];
    const listed = jettons?.data?.balances;
    const held = Array.isArray(listed) ? listed : [];
    held.forEach((j: { balance?: unknown; jetton?: { address?: string; decimals?: unknown } }) => {
        const master = typeof j?.jetton?.address === 'string' ? tonRawOf(j.jetton.address) : null;
        const symbol = master && tokens?.get(master);
        const decimals = Number(j?.jetton?.decimals);
        const value = big(j?.balance);
        if (!symbol || !Number.isInteger(decimals) || decimals < 0 || decimals > 36 || value <= 0n) return;
        found.push(balance('ton', address, symbol, decimals, value, master));
    });
    return found;
}
