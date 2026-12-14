// integrations/ccxt/exchangeAccounts.ts — an exchange's accounts beside the one ccxt's balance is of: where coins
// arrive, and wait until they are moved to trade. (Those of futures, margin and earning aren't read yet.)
import {ccxtScope} from "../../refresh/scopeKeys";
import {ccxtName} from "./ccxtNames";
import type AssetDTO from "../../domain/AssetDTO";

type Balances = Record<string, number>;

interface OtherAccount {
    /** as the exchange calls it: in a holding's name ("BTC Funding") and, in lower case, in its refresh scope */
    title: string;
    /** what ccxt's balance is asked with to be this account's, or a way of its own */
    ask: object | ((instance: any) => Promise<Balances>);
}

const FUNDING: OtherAccount = {title: 'Funding', ask: {type: 'funding'}};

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

const OTHER_ACCOUNTS: Record<string, OtherAccount> = {
    bequant: {title: 'Wallet', ask: {type: 'wallet'}},
    bigone: FUNDING,
    bingx: FUNDING,
    bitfinex: FUNDING,
    bitget: {title: 'Funding', ask: bitgetFunding},
    blofin: {title: 'Funding', ask: {accountType: 'funding'}},
    bybit: FUNDING,
    bybiteu: FUNDING,
    bybitid: FUNDING,
    cex: {title: 'Trading', ask: cexTrading},
    fmfwio: {title: 'Wallet', ask: {type: 'wallet'}},
    hitbtc: {title: 'Wallet', ask: {type: 'wallet'}},
    kucoin: {title: 'Funding', ask: {type: 'main'}},
    myokx: FUNDING,
    okxus: FUNDING,
    whitebit: {title: 'Main', ask: {account: 'main'}},
};

const otherAccount = (exchange: string): OtherAccount | null => {
    const name = ccxtName(exchange);
    return Object.prototype.hasOwnProperty.call(OTHER_ACCOUNTS, name) ? OTHER_ACCOUNTS[name] : null;
};

/** The other account's title; null: the exchange has none we know of. */
export const otherAccountTitle = (exchange: string): string | null => otherAccount(exchange)?.title ?? null;

export async function otherAccountBalance(exchange: string, instance: any): Promise<Balances> {
    const ask = otherAccount(exchange)?.ask;
    return typeof ask === 'function' ? ask(instance) : instance.fetchTotalBalance(ask);
}

/** The refresh scope of the other account, under the exchange's own; null: it has none. */
export function otherAccountScope(exchange: string): string | null {
    const title = otherAccountTitle(exchange);
    return title && `${ccxtScope(exchange)}/${title.toLowerCase()}`;
}

/** Whether a holding is in the exchange's other account. */
export function inOtherAccount(exchange: string, asset: AssetDTO): boolean {
    const title = otherAccountTitle(exchange);
    return !!title && asset.name === `${asset.currency} ${title}`;
}
