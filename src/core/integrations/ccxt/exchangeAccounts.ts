// integrations/ccxt/exchangeAccounts.ts — an exchange's accounts beside the one ccxt's balance is of ("SPOT"): where coins
// arrive and wait until they are moved to trade, and those of margin, futures and earning, where they are read.
//
// Each is read after the main one, on its own: one that can't be read (these keys may not, it failed, no answer) keeps
// its last balances and takes nothing from the rest. An account that holds another one's coins (a unified one, an
// overview of all) is read instead of it, never beside it: a coin would count twice. A debt is a balance below zero.
import {ccxtScope} from "../../refresh/scopeKeys";
import {ccxtName} from "./ccxtNames";
import type AssetDTO from "../../domain/AssetDTO";

export type Balances = Record<string, number>;

export interface ExchangeAccount {
    /** as the exchange calls it: in a holding's name ("BTC Funding") and, in lower case, in its refresh scope */
    title: string;
    /** what ccxt's balance is asked with to be this account's, or a way of its own */
    ask: object | ((instance: any) => Promise<Balances>);
    /** read at most this often (ms; earning changes slowly, and is many requests at some): its balances are kept
     *  meanwhile. A manual refresh reads it at once. */
    every?: number;
}

const FUNDING: ExchangeAccount = {title: 'Funding', ask: {type: 'funding'}};
const WALLET: ExchangeAccount = {title: 'Wallet', ask: {type: 'wallet'}};

/** ccxt asks for Bitget's only in its unified mode. */
async function bitgetFunding(instance: any): Promise<Balances> {
    if (instance.options?.uta) return instance.fetchTotalBalance({type: 'funding'});
    const answer = await instance.privateSpotGetV2AccountFundingAssets();
    return instance.parseUtaBalance(answer.data ?? [], answer).total;
}

/** CEX.IO's trading account, by name '', and those made in it. (Its own wallet, where coins arrive, is ccxt's balance.) */
async function cexTrading(instance: any): Promise<Balances> {
    const answer = await instance.privatePostGetMyAccountStatusV3({accountIds: []});
    const sum: Balances = {};
    Object.values<object>(answer.data?.balancesPerAccounts ?? {}).forEach((account) => {
        Object.entries<number>(instance.parseBalance(account).total).forEach(([code, total]) => {
            sum[code] = instance.sum(sum[code], total);
        });
    });
    return sum;
}

const ACCOUNTS: Record<string, ExchangeAccount[]> = {
    bequant: [WALLET],
    bigone: [FUNDING],
    bingx: [FUNDING],
    bitfinex: [FUNDING],
    bitget: [{title: 'Funding', ask: bitgetFunding}],
    blofin: [{title: 'Funding', ask: {accountType: 'funding'}}],
    bybit: [FUNDING],
    bybiteu: [FUNDING],
    bybitid: [FUNDING],
    cex: [{title: 'Trading', ask: cexTrading}],
    fmfwio: [WALLET],
    hitbtc: [WALLET],
    kucoin: [{title: 'Funding', ask: {type: 'main'}}],
    myokx: [FUNDING],
    okxus: [FUNDING],
    // (the collateral one holds what futures and margin trade with. What is borrowed there and the profit of open
    // positions are told apart from it, and are not in it yet)
    whitebit: [{title: 'Main', ask: {account: 'main'}}, {title: 'Collateral', ask: {type: 'swap'}}],
};

/** The exchange's accounts beside the main one, in the order they are read. */
export function exchangeAccounts(exchange: string): ExchangeAccount[] {
    const name = ccxtName(exchange);
    return Object.prototype.hasOwnProperty.call(ACCOUNTS, name) ? ACCOUNTS[name] : [];
}

export async function accountBalance(account: ExchangeAccount, instance: any): Promise<Balances> {
    return typeof account.ask === 'function' ? account.ask(instance) : instance.fetchTotalBalance(account.ask);
}

/** The refresh scope of an account, under the exchange's own. */
export const accountScope = (exchange: string, title: string): string => `${ccxtScope(exchange)}/${title.toLowerCase()}`;

/** The refresh scopes of the exchange's accounts beside the main one. */
export const accountScopes = (exchange: string): string[] => exchangeAccounts(exchange).map((a) => accountScope(exchange, a.title));

/** The account beside the main one a holding is in; null: the main one. */
export function holdingAccount(exchange: string, asset: AssetDTO): string | null {
    return exchangeAccounts(exchange).find((a) => asset.name === `${asset.currency} ${a.title}`)?.title ?? null;
}
