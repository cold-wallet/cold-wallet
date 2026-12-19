// integrations/chains/readSolana.ts — what a Solana address holds. No Solana node lists an address's tokens to a
// browser without a key (Solana's own refuses a browser; the free ones refuse the request that lists them), so
// they come from Jupiter: its SOL and every token account in one answer. Where Jupiter doesn't answer, the node of
// publicnode reads its SOL and the token accounts Jupiter gave before, a few at a time; a token it never gave waits
// for it. Only the tokens CoinGecko names as a coin of its directory are counted (see readChains).
//
// A token's sum is its "UI amount", not its smallest units over its decimals: a Token-2022 token may scale it
// (tokenised shares, whose UI amount grows with their dividends).
import axios from "axios";
import {formatUnits} from "viem";
import {inTime} from "../answerTime";
import {ChainBalance, ChainRead, ChainReadError, failure} from "./readChains";

export const JUPITER = 'https://api.jup.ag';
export const SOLANA_RPC = 'https://solana-rpc.publicnode.com';
/** Jupiter's answer for a wallet with thousands of token accounts is a megabyte or more, given in seconds. */
export const JUPITER_ANSWER_MS = 15_000;
/** How many accounts the node reads in one request (publicnode's limit without a key). */
export const ACCOUNTS_PER_REQUEST = 10;

// (Wrapped SOL is a token like any other, WSOL, as wallets show it: not added to the SOL it can be made back into)
const SOL_DECIMALS = 9;

/** How many token accounts of an address are kept for the node (see SolanaRead.accounts): those of the tokens
 *  counted first, then the others that hold something. */
export const KEPT_ACCOUNTS = 200;

/** What a read of an address gave, and its token accounts (account → mint), to be read by the node when Jupiter
 *  doesn't answer: of every token Jupiter gave, not only of those counted now (a token the directory names later,
 *  its coin told by market caps, is read by the node too). `listed`: Jupiter gave them (all its tokens are
 *  known); else the node read those given before. `whole`: all of them are kept (a wallet with more than
 *  KEPT_ACCOUNTS: not, and what the node reads of it isn't all of it). */
export interface SolanaRead extends ChainRead {
    accounts: { [account: string]: string };
    listed: boolean;
    whole: boolean;
}

/** A decimal number as digits ("0.000000001"), however it is written ("1e-9"); null: none. */
export function plainDecimal(text: unknown): string | null {
    if (typeof text !== 'string' && typeof text !== 'number') return null;
    const m = /^(\d+)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(String(text).trim());
    if (!m) return null;
    const exp = Number(m[3] ?? 0);
    let digits = m[1] + (m[2] ?? '');
    let point = m[1].length + exp;
    if (point < 0) {
        digits = '0'.repeat(-point) + digits;
        point = 0;
    }
    if (point > digits.length) digits += '0'.repeat(point - digits.length);
    const whole = digits.slice(0, point).replace(/^0+(?=\d)/, '') || '0';
    const fraction = digits.slice(point).replace(/0+$/, '');
    return fraction ? `${whole}.${fraction}` : whole;
}

/** The sum of decimal numbers given as digits (see plainDecimal). */
export function addDecimals(numbers: string[]): string {
    const scale = Math.max(0, ...numbers.map(n => (n.split('.')[1] ?? '').length));
    const units = numbers.reduce((sum, n) => {
        const [whole, fraction = ''] = n.split('.');
        return sum + BigInt(whole + fraction.padEnd(scale, '0'));
    }, 0n);
    return plainDecimal(scale ? formatUnits(units, scale) : units.toString()) ?? '0';
}

const big = (n: unknown): bigint => {
    try {
        return typeof n === 'string' || (typeof n === 'number' && Number.isInteger(n)) ? BigInt(n) : 0n;
    } catch {
        return 0n;
    }
};

/** A token account's sum: in its smallest units, its decimals, and as it is shown. Null: it isn't one. */
function amountOf(entry: { amount?: unknown; decimals?: unknown; uiAmountString?: unknown } | undefined) {
    const decimals = Number(entry?.decimals);
    if (!entry || !Number.isInteger(decimals) || decimals < 0 || decimals > 36) return null;
    const value = big(entry.amount);
    const shown = plainDecimal(entry.uiAmountString) ?? plainDecimal(formatUnits(value, decimals)) as string;
    return {value, decimals, shown};
}

/** The tokens of an address, from their accounts: one balance per mint counted (`tokens`: mint → the directory's
 *  symbol for its coin), its accounts added up; empty ones left out. */
function tokenBalances(address: string, held: { mint: string; amount: ReturnType<typeof amountOf> }[],
                       tokens: Map<string, string>): ChainBalance[] {
    const byMint = new Map<string, { value: bigint; decimals: number; shown: string[] }>();
    held.forEach(({mint, amount}) => {
        if (!amount || !tokens.has(mint) || amount.value <= 0n) return;
        const was = byMint.get(mint) ?? {value: 0n, decimals: amount.decimals, shown: []};
        was.value += amount.value;
        was.shown.push(amount.shown);
        byMint.set(mint, was);
    });
    return [...byMint].map(([mint, t]) => ({
        network: 'solana', address, symbol: tokens.get(mint) as string, token: mint, decimals: t.decimals,
        value: t.value.toString(), formatted: addDecimals(t.shown),
    }));
}

const sol = (address: string, lamports: bigint): ChainBalance => ({
    network: 'solana', address, symbol: 'SOL', decimals: SOL_DECIMALS, value: lamports.toString(),
    formatted: formatUnits(lamports, SOL_DECIMALS),
});

/** Jupiter's answer: the address's SOL, and its token accounts by mint. `paced`: in turn with its other requests. */
export async function readJupiter(address: string, tokens: Map<string, string> | null,
                                  paced: <T>(ask: () => Promise<T>) => Promise<T> = (ask) => ask()): Promise<SolanaRead> {
    const answer = await paced(async () => {
        try {
            return await axios.get(`${JUPITER}/ultra/v1/holdings/${address}`, inTime(JUPITER_ANSWER_MS));
        } catch (e) {
            throw failure(e, 'Jupiter');
        }
    });
    const data = answer.data as { amount?: unknown; tokens?: unknown } | undefined;
    if (!data || typeof data.amount !== 'string' || (data.tokens !== undefined && (typeof data.tokens !== 'object' || data.tokens === null))) {
        throw new ChainReadError(false, 'Jupiter gave a broken answer', false, 'Jupiter');
    }
    const held: { mint: string; account?: string; amount: ReturnType<typeof amountOf> }[] = [];
    Object.entries((data.tokens ?? {}) as Record<string, unknown>).forEach(([mint, list]) => {
        (Array.isArray(list) ? list : []).forEach((entry: { account?: unknown }) => {
            const account = typeof entry?.account === 'string' ? entry.account : undefined;
            held.push({mint, account, amount: amountOf(entry as Parameters<typeof amountOf>[0])});
        });
    });
    // (the accounts kept: of the tokens counted, even empty; of the others, those that hold something)
    const counted = (h: (typeof held)[number]) => !!tokens?.has(h.mint);
    const keep = held.filter(h => h.account && (counted(h) || (h.amount?.value ?? 0n) > 0n))
        .sort((a, b) => Number(counted(b)) - Number(counted(a)));
    const accounts = Object.fromEntries(keep.slice(0, KEPT_ACCOUNTS).map(h => [h.account as string, h.mint]));
    const balances = [sol(address, big(data.amount)), ...(tokens ? tokenBalances(address, held, tokens) : [])];
    return {balances, missed: [], accounts, listed: true, whole: keep.length <= KEPT_ACCOUNTS};
}

/** A request of the node's (JSON-RPC). */
async function rpc(method: string, params: unknown[], paced: <T>(ask: () => Promise<T>) => Promise<T>): Promise<unknown> {
    const answer = await paced(async () => {
        try {
            return await axios.post(SOLANA_RPC, {jsonrpc: '2.0', id: 1, method, params}, inTime());
        } catch (e) {
            throw failure(e, 'publicnode');
        }
    });
    const error = answer.data?.error;
    if (error || answer.data?.result === undefined) {
        throw new ChainReadError(false, `publicnode ${error?.message ? `said: ${error.message}` : 'gave a broken answer'}`, false, 'publicnode');
    }
    return answer.data.result;
}

/** The node's read, for when Jupiter doesn't answer: the address's SOL, and the token accounts given before
 *  (`accounts`: account → mint) of the tokens counted, a few at a time; one closed, or that isn't the address's any
 *  more, holds none of it now (and isn't kept). Those of the other tokens aren't read, and are kept. */
export async function readNode(address: string, tokens: Map<string, string> | null, accounts: { [account: string]: string },
                               paced: <T>(ask: () => Promise<T>) => Promise<T> = (ask) => ask()): Promise<SolanaRead> {
    const balance = await rpc('getBalance', [address], paced) as { value?: unknown };
    if (typeof balance?.value !== 'number' && typeof balance?.value !== 'string') {
        throw new ChainReadError(false, 'publicnode gave a broken answer', false, 'publicnode');
    }
    const lamports = big(typeof balance.value === 'number' ? Math.trunc(balance.value) : balance.value);
    const known = Object.entries(accounts).filter(([, mint]) => tokens?.has(mint));
    const held: { mint: string; amount: ReturnType<typeof amountOf> }[] = [];
    const still: { [account: string]: string } = Object.fromEntries(Object.entries(accounts).filter(([, mint]) => !tokens?.has(mint)));
    for (let i = 0; tokens && i < known.length; i += ACCOUNTS_PER_REQUEST) {
        const part = known.slice(i, i + ACCOUNTS_PER_REQUEST);
        const read = await rpc('getMultipleAccounts', [part.map(([a]) => a), {encoding: 'jsonParsed'}], paced) as { value?: unknown };
        if (!Array.isArray(read?.value) || read.value.length !== part.length) {
            throw new ChainReadError(false, 'publicnode gave a broken answer', false, 'publicnode');
        }
        read.value.forEach((account: { data?: { parsed?: { info?: Record<string, unknown> } } } | null, j: number) => {
            const info = account?.data?.parsed?.info;
            const [at, mint] = part[j];
            if (!info || info.owner !== address || info.mint !== mint) return;
            still[at] = mint;
            held.push({mint, amount: amountOf(info.tokenAmount as Parameters<typeof amountOf>[0])});
        });
    }
    const balances = [sol(address, lamports), ...(tokens ? tokenBalances(address, held, tokens) : [])];
    return {balances, missed: [], accounts: still, listed: false, whole: true};
}
