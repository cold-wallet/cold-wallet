// integrations/ccxt/exchangeAccounts.ts — an exchange's accounts beside the one ccxt's balance is of (the main one,
// "SPOT" unless the exchange's is another: see mainTitle): where coins arrive and wait until they are moved to trade, and
// those of margin, futures and earning, where they are read.
//
// Each is read after the main one, on its own: one that can't be read (these keys may not, it failed, no answer) keeps
// its last balances and takes nothing from the rest. An account that holds another one's coins (a unified one, an
// overview of all: see exchangeOverview) is read instead of it, never beside it: a coin would count twice. A debt is a
// balance below zero.
import {ccxtScope} from "../../refresh/scopeKeys";
import {ccxtName} from "./ccxtNames";
import type AssetDTO from "../../domain/AssetDTO";

/** Each coin's amount: a number, as ccxt gives it, or the exchange's own exact one, where it is read as given. */
export type Balances = Record<string, number | string>;

export interface ExchangeAccount {
    /** as the exchange calls it: in a holding's name ("BTC Funding") and, in lower case, in its refresh scope */
    title: string;
    /** what ccxt's balance is asked with to be this account's, or a way of its own */
    ask: object | ((instance: any, ccxt: any) => Promise<Balances>);
    /** read at most this often (ms; earning changes slowly, and is many requests at some): its balances are kept
     *  meanwhile. A manual refresh reads it at once. */
    every?: number;
}

const FUNDING: ExchangeAccount = {title: 'Funding', ask: {type: 'funding'}};
/** (earning changes slowly) */
const EARN_EVERY = 5 * 60_000;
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

/** WhiteBIT's main account, asked once for both its parts: a coin kept in its Hold program (WBT-HOLD) is that coin. */
const whitebitMain = (instance: any): Promise<Balances> =>
    (instance.whitebitMain ??= instance.fetchTotalBalance({account: 'main'}));
const HELD = /^(.+)-HOLD$/;

const whitebitPart = (held: boolean) => async (instance: any): Promise<Balances> =>
    Object.fromEntries(Object.entries(await whitebitMain(instance)).flatMap(([code, total]) => {
        const coin = HELD.exec(code)?.[1];
        return held === !!coin ? [[coin ?? code, total]] : [];
    }));

/** WhiteBIT's bonus for futures: it can't be withdrawn or moved, losses are taken from it first, and it expires. No one's
 *  money, though a coin of the same ticker (Ethena's USDtb) costs a dollar. */
const WHITEBIT_BONUS = 'USDTB';

/** WhiteBIT's collateral account, which futures and margin trade with: what is borrowed there is told apart from the
 *  balance (a balance goes below zero only by fees, funding or a loss), and is taken from it. Its bonus is left out. */
async function whitebitCollateral(instance: any, ccxt: any): Promise<Balances> {
    const rows: { asset: string, balance: string | number, borrow: string | number }[] = await instance.v4PrivatePostCollateralAccountBalanceSummary();
    return Object.fromEntries(rows.filter(({asset}) => asset !== WHITEBIT_BONUS).map(({asset, balance, borrow}) =>
        [instance.safeCurrencyCode(asset), Number(ccxt.Precise.stringSub(String(balance ?? 0), String(borrow ?? 0)))]));
}

/** BloFin's unified account (an account level other than 0) is its futures one, the main: it has no spot or other
 *  futures accounts beside it. Where its level isn't told, it is taken as unified: a coin is better left out than
 *  counted twice. */
const blofinUnified = async (instance: any): Promise<boolean> =>
    String((await (instance.blofinConfig ??= instance.privateGetAccountConfig()))?.data?.accountLevel) !== '0';

/** A BloFin account that only one not unified has, asked as ccxt's balance is asked with `ask`. */
const blofinApart = (ask: object) => async (instance: any): Promise<Balances> =>
    ((await blofinUnified(instance)) ? {} : instance.fetchTotalBalance(ask));

const ACCOUNTS: Record<string, ExchangeAccount[]> = {
    bequant: [WALLET],
    bigone: [FUNDING],
    bingx: [FUNDING],
    bitfinex: [FUNDING],
    bitget: [{title: 'Funding', ask: bitgetFunding}],
    // (its main one is that of USDT futures; USDC and coin-margined ones are apart, each with what its open positions
    // gain or lose, as the main one: asked as it is)
    blofin: [{title: 'Funding', ask: {accountType: 'funding'}}, {title: 'Spot', ask: blofinApart({accountType: 'spot'})},
        {title: 'USDC Futures', ask: blofinApart({productType: 'USDC-FUTURES'})}, {title: 'Inverse Futures', ask: blofinApart({productType: 'COIN-FUTURES'})},
        {title: 'Copy Trading', ask: {accountType: 'copy_trading'}}, {title: 'Earn', ask: {accountType: 'earn'}, every: EARN_EVERY}],
    // (where its overview can't be read: see OVERVIEWS)
    bybit: [FUNDING],
    bybiteu: [FUNDING],
    bybitid: [FUNDING],
    cex: [{title: 'Trading', ask: cexTrading}],
    fmfwio: [WALLET],
    hitbtc: [WALLET],
    kucoin: [{title: 'Funding', ask: {type: 'main'}}],
    myokx: [FUNDING],
    okxus: [FUNDING],
    // (the profit of open futures positions is not read: WhiteBIT's own sum of it may hold margin ones, whose coins are here)
    whitebit: [{title: 'Main', ask: whitebitPart(false)}, {title: 'Hold', ask: whitebitPart(true)}, {title: 'Collateral', ask: whitebitCollateral}],
};

/** What the main account is called where it isn't the spot one: BloFin's balance is of its futures account. */
const MAIN_TITLES: Record<string, string> = {blofin: 'Futures'};

/** The main account's title: in its holdings' names ("BTC SPOT"). */
export function mainTitle(exchange: string): string {
    const name = ccxtName(exchange);
    return Object.prototype.hasOwnProperty.call(MAIN_TITLES, name) ? MAIN_TITLES[name] : 'SPOT';
}

/** Each account's balances, by its title. */
export type Overview = (instance: any, ccxt: any) => Promise<[title: string, held: Balances][]>;

/** Bybit's name of an account in its overview, as it is in a holding's: "CopyTrading" is "Copy Trading",
 *  "FundingAccount" is "Funding" (the account beside the main one, where the overview can't be read). */
export const bybitTitle = (type: string): string => (type === 'TradFi' ? type
    : type.replace(/_legacy$/, '').replace(/Account$/, '').replace(/([a-z])([A-Z])/g, '$1 $2'));

interface BybitHolding { coin?: string, equity?: string, extMap?: { equityUnit?: string } }
interface BybitAccount { accountType: string, coinDetail?: BybitHolding[], categories?: { coinDetail?: BybitHolding[] }[] }

/** Bybit's overview of all the accounts of these keys: unified trading, funding, earn, bots, copy trading, loans (what
 *  is owed, below zero)… An account's parts (its earn products, its kinds of bots) are summed, exactly. A pool's share
 *  is told in what it is worth (USD), not in its coins. */
async function bybitOverview(instance: any, ccxt: any): Promise<[string, Balances][]> {
    await instance.loadMarkets();
    const accounts: BybitAccount[] | undefined = (await instance.privateGetV5AssetAssetOverview())?.result?.list;
    // (not there in a form read here: the accounts are read one by one instead, see OVERVIEWS)
    if (!Array.isArray(accounts)) throw new ccxt.NotSupported('bybit gave no list of accounts');
    const read = new Map<string, Record<string, string>>();
    accounts.forEach(({accountType, coinDetail, categories}) => {
        const title = bybitTitle(String(accountType));
        const held = read.get(title) ?? {};
        [...coinDetail ?? [], ...(categories ?? []).flatMap((c) => c.coinDetail ?? [])].forEach(({coin, equity, extMap}) => {
            const id = extMap?.equityUnit ?? coin;
            if (!id) return;
            const code = instance.safeCurrencyCode(id);
            held[code] = ccxt.Precise.stringAdd(held[code] ?? '0', equity && Number.isFinite(Number(equity)) ? String(equity) : '0');
        });
        read.set(title, held);
    });
    return [...read];
}

/** An overview of all of an exchange's accounts, read instead of the main one and those beside it (which are then
 *  not read: their balances are in it). Where it can't be read (these keys may not, it isn't there), they are read one by one. Bybit's regional
 *  sites (bybiteu, bybitid…) have none. */
const OVERVIEWS: Record<string, Overview> = {bybit: bybitOverview};

export function exchangeOverview(exchange: string): Overview | undefined {
    const name = ccxtName(exchange);
    return Object.prototype.hasOwnProperty.call(OVERVIEWS, name) ? OVERVIEWS[name] : undefined;
}

/** The exchange's accounts beside the main one, in the order they are read. */
export function exchangeAccounts(exchange: string): ExchangeAccount[] {
    const name = ccxtName(exchange);
    return Object.prototype.hasOwnProperty.call(ACCOUNTS, name) ? ACCOUNTS[name] : [];
}

export async function accountBalance(account: ExchangeAccount, instance: any, ccxt: any): Promise<Balances> {
    return typeof account.ask === 'function' ? account.ask(instance, ccxt) : instance.fetchTotalBalance(account.ask);
}

/** The refresh scope of an account, under the exchange's own. */
export const accountScope = (exchange: string, title: string): string => `${ccxtScope(exchange)}/${title.toLowerCase()}`;

/** The refresh scopes of the exchange's accounts beside the main one. */
export const accountScopes = (exchange: string): string[] => exchangeAccounts(exchange).map((a) => accountScope(exchange, a.title));

/** The account beside the main one a holding is in; null: the main one. */
export function holdingAccount(exchange: string, asset: AssetDTO): string | null {
    return exchangeAccounts(exchange).find((a) => asset.name === `${asset.currency} ${a.title}`)?.title ?? null;
}
