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
import {answerOf} from "./ccxtErrors";
import type AssetDTO from "../../domain/AssetDTO";
import type {Ccxt, CcxtExchange} from "./ccxtTypes";

/** Each coin's amount: a number, as ccxt gives it, or the exchange's own exact one, where it is read as given. */
export type Balances = Record<string, number | string>;

export interface ExchangeAccount {
    /** as the exchange calls it: in a holding's name ("BTC Funding") and, in lower case, in its refresh scope */
    title: string;
    /** what ccxt's balance is asked with to be this account's, or a way of its own */
    ask: object | ((instance: CcxtExchange, ccxt: Ccxt) => Promise<Balances>);
    /** read at most this often (ms; earning changes slowly, and is many requests at some): its balances are kept
     *  meanwhile. A manual refresh reads it at once. */
    every?: number;
}

/** Each coin's total balance, as ccxt reads it: its types take the answer for one coin's balance, and a code for
 *  what may be none. */
export const totalBalance = (instance: CcxtExchange, params?: object): Promise<Balances> =>
    instance.fetchTotalBalance(params as Record<string, unknown> | undefined) as unknown as Promise<Balances>;
const totalsOf = (parsed: unknown): Record<string, number> => (parsed as { total: Record<string, number> }).total;
/** The code ccxt gives a coin by the exchange's id of it: the id itself where it has none other. */
const codeOf = (instance: CcxtExchange, id: string): string => instance.safeCurrencyCode(id) ?? id;

/** Exact sums of amounts given as text (ccxt types them as maybe none: only where one of them is none). */
const plus = (ccxt: Ccxt, a: string, b: string): string => ccxt.Precise.stringAdd(a, b) as string;
const minus = (ccxt: Ccxt, a: string, b: string): string => ccxt.Precise.stringSub(a, b) as string;

const FUNDING: ExchangeAccount = {title: 'Funding', ask: {type: 'funding'}};
/** (earning changes slowly) */
const EARN_EVERY = 5 * 60_000;
const WALLET: ExchangeAccount = {title: 'Wallet', ask: {type: 'wallet'}};

/** ccxt asks for Bitget's only in its unified mode. */
async function bitgetFunding(instance: CcxtExchange): Promise<Balances> {
    if (instance.options?.uta) return totalBalance(instance, {type: 'funding'});
    const answer = await instance.privateSpotGetV2AccountFundingAssets();
    return instance.parseUtaBalance(answer.data ?? [], answer).total;
}

/** CEX.IO's trading account, by name '', and those made in it. (Its own wallet, where coins arrive, is ccxt's balance.) */
async function cexTrading(instance: CcxtExchange): Promise<Balances> {
    const answer = await instance.privatePostGetMyAccountStatusV3({accountIds: []});
    const sum: Balances = {};
    Object.values<object>(answer.data?.balancesPerAccounts ?? {}).forEach((account) => {
        Object.entries(totalsOf(instance.parseBalance(account))).forEach(([code, total]) => {
            sum[code] = instance.sum(sum[code], total);
        });
    });
    return sum;
}

/** WhiteBIT's main account, asked once for both its parts: a coin kept in its Hold program (WBT-HOLD) is that coin. */
const whitebitMain = (instance: CcxtExchange): Promise<Balances> =>
    (instance.whitebitMain ??= totalBalance(instance, {account: 'main'}));
const HELD = /^(.+)-HOLD$/;

const whitebitPart = (held: boolean) => async (instance: CcxtExchange): Promise<Balances> =>
    Object.fromEntries(Object.entries(await whitebitMain(instance)).flatMap(([code, total]) => {
        const coin = HELD.exec(code)?.[1];
        return held === !!coin ? [[coin ?? code, total]] : [];
    }));

/** WhiteBIT's bonus for futures: it can't be withdrawn or moved, losses are taken from it first, and it expires. No one's
 *  money, though a coin of the same ticker (Ethena's USDtb) costs a dollar. */
const WHITEBIT_BONUS = 'USDTB';

/** WhiteBIT's collateral account, which futures and margin trade with: what is borrowed there is told apart from the
 *  balance (a balance goes below zero only by fees, funding or a loss), and is taken from it. Its bonus is left out. */
async function whitebitCollateral(instance: CcxtExchange, ccxt: Ccxt): Promise<Balances> {
    const rows: { asset: string, balance: string | number, borrow: string | number }[] = await instance.v4PrivatePostCollateralAccountBalanceSummary();
    return Object.fromEntries(rows.filter(({asset}) => asset !== WHITEBIT_BONUS).map(({asset, balance, borrow}) =>
        [codeOf(instance, asset), Number(minus(ccxt, String(balance ?? 0), String(borrow ?? 0)))]));
}

/** BloFin's unified account (an account level other than 0) is its futures one, the main: it has no spot or other
 *  futures accounts beside it. Where its level isn't told, it is taken as unified: a coin is better left out than
 *  counted twice. */
const blofinUnified = async (instance: CcxtExchange): Promise<boolean> =>
    String((await (instance.blofinConfig ??= instance.privateGetAccountConfig()))?.data?.accountLevel) !== '0';

/** A BloFin account that only one not unified has, asked as ccxt's balance is asked with `ask`. */
const blofinApart = (ask: object) => async (instance: CcxtExchange): Promise<Balances> =>
    ((await blofinUnified(instance)) ? {} : totalBalance(instance, ask));

/** A row of an exchange's answer, as it is read: field by field. */
type Row = Record<string, unknown>;

/** An amount as the exchange gave it, for exact sums: none, or not a number, is 0. */
const exact = (amount: unknown): string =>
    (amount === undefined || amount === null || amount === '' || !Number.isFinite(Number(amount)) ? '0' : String(amount).toLowerCase());

/** The rows of an exchange's answer summed by coin, exactly: each row's parts, with what is owed taken away (`owed`). */
function byCoin(instance: CcxtExchange, ccxt: Ccxt, rows: unknown, coin: (row: Row) => unknown, parts: (row: Row) => unknown[],
                owed: (row: Row) => unknown[] = () => []): Balances {
    const sum: Record<string, string> = {};
    (Array.isArray(rows) ? rows : []).forEach((row) => {
        const id = row && coin(row);
        if (id === undefined || id === null || id === '') return;
        const code = codeOf(instance, String(id));
        const held = parts(row).reduce<string>((s, part) => plus(ccxt, s, exact(part)), sum[code] ?? '0');
        sum[code] = owed(row).reduce<string>((s, debt) => minus(ccxt, s, exact(debt)), held);
    });
    return sum;
}

// Futures are read as what they are worth now: the balance with what open positions gain or lose (their equity), as the
// main account of an exchange that is a futures one is. Where the exchange gives only the balance, it is that. Margin is
// what its coins come to with what is borrowed, and its interest, taken away.

/** An account read apart only where the account isn't unified: a unified one holds it, and is read as the main one
 *  (ccxt reads it so once it finds that these keys' account is unified, which it asks before the main one is read). */
const apart = (read: (instance: CcxtExchange, ccxt: Ccxt) => Promise<Balances>, unified: (instance: CcxtExchange, ccxt: Ccxt) => boolean | Promise<boolean>) =>
    async (instance: CcxtExchange, ccxt: Ccxt): Promise<Balances> => ((await unified(instance, ccxt)) ? {} : read(instance, ccxt));

const bitgetUnified = (instance: CcxtExchange) => instance.options?.uta === true;
const kucoinUnified = (instance: CcxtExchange) => instance.options?.uta === true;
/** Gate's account mode, asked once for all of its accounts read apart. ccxt finds a unified account only of the older
 *  kind (by its keys' mode); the account's own mode says it of the ones of now too. Unified where either says so. Where these keys may not ask it,
 *  what ccxt found; one that didn't answer is no answer of the accounts (they are asked again). */
const gateModes = new WeakMap<object, Promise<boolean>>();
const gateUnified = (instance: CcxtExchange, ccxt: Ccxt): Promise<boolean> => {
    let unified = gateModes.get(instance);
    if (!unified) {
        const found = () => instance.options?.unifiedAccount === true;
        unified = Promise.resolve().then(() => instance.privateUnifiedGetUnifiedMode()).then(
            // (either says so: the account's mode may call one of the older kind classic, which ccxt reads as unified)
            (answer: Row | undefined) => (typeof answer?.mode === 'string' && answer.mode !== 'classic') || found(),
            (e: unknown) => {
                if (ccxt.NetworkError && e instanceof ccxt.NetworkError) throw e;
                return found();
            });
        gateModes.set(instance, unified);
    }
    return unified;
};

/** Bitget's margin: what each coin comes to with what is borrowed and its interest taken away. Isolated margin is one
 *  account per pair, whose coins are summed. */
const bitgetMargin = (isolated: boolean) => apart(async (instance, ccxt) => {
    const answer = await (isolated ? instance.privateMarginGetV2MarginIsolatedAccountAssets() : instance.privateMarginGetV2MarginCrossedAccountAssets());
    return byCoin(instance, ccxt, answer?.data, (r) => r.coin, (r) => [r.totalAmount], (r) => [r.borrow, r.interest]);
}, bitgetUnified);

/** KuCoin's futures, one account per coin they are margined in: USDT, USDC and bitcoin (XBT, which ccxt calls BTC), the ones it has. */
const KUCOIN_FUTURES = ['USDT', 'USDC', 'XBT'];
const kucoinFutures = apart(async (instance, ccxt) => {
    const answers = await Promise.all(KUCOIN_FUTURES.map((currency) => instance.futuresPrivateGetAccountOverview({currency})));
    return byCoin(instance, ccxt, answers.map((a) => a?.data), (r) => r.currency, (r) => [r.accountEquity]);
}, kucoinUnified);

/** An account the exchange says, by one of these codes, the user hasn't opened: none, where ccxt takes the code for
 *  something else (KuCoin's "you haven't yet enabled the margin trading" for keys that may not read it). */
const opened = (read: (instance: CcxtExchange, ccxt: Ccxt) => Promise<Balances>, notOpened: string[]) =>
    async (instance: CcxtExchange, ccxt: Ccxt): Promise<Balances> => {
        try {
            return await read(instance, ccxt);
        } catch (e) {
            // (its own answer: none where nothing was answered, as when the question got no answer)
            const answer = answerOf(e);
            let code: unknown;
            try {
                code = answer === undefined ? undefined : JSON.parse(answer)?.code;
            } catch {
                throw e;
            }
            if (code !== undefined && code !== null && notOpened.includes(String(code))) throw new ccxt.AccountNotEnabled(`${instance.id}: not opened (${code})`);
            throw e;
        }
    };

/** KuCoin's margin, what is borrowed taken away (its `liability` has the interest in it): cross margin is one account,
 *  isolated margin one per pair, whose coins are summed. Both kinds of each, as KuCoin's site shows them: its margin
 *  accounts of the faster kind aren't in the ones it gives unless asked for all. */
const KUCOIN_MARGIN_NOT_OPENED = ['101030'];
const kucoinCrossMargin = opened(apart(async (instance, ccxt) =>
    byCoin(instance, ccxt, (await instance.privateGetMarginAccounts({queryType: 'ALL'}))?.data?.accounts, (r) => r.currency, (r) => [r.total], (r) => [r.liability]),
kucoinUnified), KUCOIN_MARGIN_NOT_OPENED);
const kucoinIsolatedMargin = opened(apart(async (instance, ccxt) => {
    const pairs = (await instance.privateGetIsolatedAccounts({queryType: 'ALL'}))?.data?.assets;
    return byCoin(instance, ccxt, Array.isArray(pairs) ? pairs.flatMap((p) => [p?.baseAsset, p?.quoteAsset]) : pairs, (r) => r.currency, (r) => [r.total], (r) => [r.liability]);
}, kucoinUnified), KUCOIN_MARGIN_NOT_OPENED);

/** Gate's perpetual futures, settled in USDT or in bitcoin: the balance with what open positions gain or lose. */
const gateFutures = (settle: string) => apart(async (instance, ccxt) =>
    byCoin(instance, ccxt, [await instance.privateFuturesGetSettleAccounts({settle})], (r) => r.currency, (r) => [r.total, r.unrealised_pnl]),
gateUnified);

/** Gate's isolated margin, one account per pair: what is borrowed and its interest taken away. */
const gateMargin = apart(async (instance, ccxt) => {
    const pairs = await instance.privateMarginGetAccounts();
    return byCoin(instance, ccxt, (Array.isArray(pairs) ? pairs : []).flatMap((p) => [p?.base, p?.quote]), (r) => r.currency,
        (r) => [r.available, r.locked], (r) => [r.borrowed, r.interest]);
}, gateUnified);

// Earning is read where the exchange takes its coins from the balance for it; where they stay in the balance (Kraken's
// earn and staking, Bitvavo's Auto Earn, Bitfinex's lent funding) they are read there, and not again.

/** The rows of all of an answer's pages, at most `most` of them (a page told it is the last, or one not full, is). A
 *  page without rows (none is an empty list), or more pages than that, is an error: the account would be short of them. */
async function allPages(ccxt: Ccxt, ask: (page: number) => Promise<{ rows: unknown, last: boolean }>, most = 20): Promise<unknown[]> {
    const rows: unknown[] = [];
    for (let page = 1; page <= most; page++) {
        const answer = await ask(page);
        if (!Array.isArray(answer.rows)) throw new ccxt.ExchangeError(`page ${page} has no rows`);
        rows.push(...answer.rows);
        if (answer.last) return rows;
    }
    throw new ccxt.ExchangeError(`more than ${most} pages`);
}

/** KuCoin's earning (savings, staking, its promotions), with what is being redeemed: its ETH staking is left out, as
 *  the coin it gives for it (ksETH) is in the balance. */
const kucoinEarn = async (instance: CcxtExchange, ccxt: Ccxt): Promise<Balances> => byCoin(instance, ccxt,
    (await allPages(ccxt, async (currentPage) => {
        const data = (await instance.earnGetEarnHoldAssets({currentPage, pageSize: 500}))?.data;
        return {rows: data?.items, last: !(currentPage < Number(data?.totalPage))};
    })).filter((r) => (r as Row | null)?.productCategory !== 'ETH2'), (r) => r.currency, (r) => [r.holdAmount]);

/** Gate's Simple Earn (lending): what is lent and what waits to be. */
const GATE_PAGE = 100;
const gateEarn = async (instance: CcxtExchange, ccxt: Ccxt): Promise<Balances> => byCoin(instance, ccxt,
    await allPages(ccxt, async (page) => {
        const rows = await instance.privateEarnGetUniLends({page, limit: GATE_PAGE});
        return {rows, last: !Array.isArray(rows) || rows.length < GATE_PAGE};
    }), (r) => r.currency, (r) => [r.amount]);

/** Crypto.com's coins staked on chain, should its balance list them ("SOL.staked"): that coin. */
const STAKED = /^(.+)\.STAKED$/i;

/** Crypto.com's balance with its staked coins as those coins (see cryptocomStaking). */
export function cryptocomMain(instance: CcxtExchange, ccxt: Ccxt, balances: Balances): Balances {
    const sum: Record<string, string> = {};
    const staked = new Set<string>();
    Object.entries(balances).forEach(([code, total]) => {
        const coin = STAKED.exec(code)?.[1];
        const to = coin ? codeOf(instance, coin) : code;
        // (one listed with nothing is no sign of it)
        if (coin && Number(exact(total))) staked.add(to);
        sum[to] = plus(ccxt, sum[to] ?? '0', exact(total));
    });
    instance.stakedInBalance = staked;
    return sum;
}

/** Crypto.com's coins staked on chain, which it takes from the balance. A coin its balance lists as staked too is read
 *  there (cryptocomMain), and not again. Those waiting to be staked or unstaked are left out: whether they are in it
 *  isn't told. (A coin that earns as staked, TSTON.staked, is told in that coin.) */
async function cryptocomStaking(instance: CcxtExchange, ccxt: Ccxt): Promise<Balances> {
    const held = byCoin(instance, ccxt, (await instance.v1PrivatePostPrivateStakingGetStakingPosition({}))?.result?.data,
        (r) => String(r.instrument_name ?? '').replace(STAKED, '$1'), (r) => [r.staked_quantity]);
    const inBalance: Set<string> = instance.stakedInBalance ?? new Set();
    return Object.fromEntries(Object.entries(held).filter(([code]) => !inBalance.has(code)));
}

/** Bitfinex's margin wallet, its balance (what open positions gain or lose isn't told by coin). What derivatives are
 *  traded with is a coin of its own there (BTCF0): that coin. */
const DERIVATIVE = /^(.+)F0$/;
async function bitfinexMargin(instance: CcxtExchange, ccxt: Ccxt): Promise<Balances> {
    const sum: Record<string, string> = {};
    Object.entries<number | string>(await totalBalance(instance, {type: 'margin'})).forEach(([code, total]) => {
        const base = DERIVATIVE.exec(code)?.[1];
        const coin = base && codeOf(instance, base);
        const to = coin && instance.currencies?.[coin] ? coin : code;
        sum[to] = plus(ccxt, sum[to] ?? '0', exact(total));
    });
    return sum;
}

/** HTX's margin, by its rows: what can be traded, what is held for orders, and what is borrowed and its interest (rows
 *  below zero). Cross margin is one account, isolated margin one per pair, whose coins are summed. */
const HTX_HELD = ['trade', 'frozen', 'loan', 'interest'];
const htxMargin = (rows: unknown, instance: CcxtExchange, ccxt: Ccxt): Balances =>
    byCoin(instance, ccxt, (Array.isArray(rows) ? rows : []).filter((r) => HTX_HELD.includes(r?.type)), (r) => r.currency, (r) => [r.balance]);

/** Toobit's and HashKey's futures: the balance with what cross positions gain or lose. (Toobit's documentation names
 *  the coin `coin`, ccxt `asset`.) */
const crossFutures = async (instance: CcxtExchange, ccxt: Ccxt): Promise<Balances> =>
    byCoin(instance, ccxt, await instance.privateGetApiV1FuturesBalance(), (r) => r.asset ?? r.coin, (r) => [r.balance, r.crossUnRealizedPnl]);

const ACCOUNTS: Record<string, ExchangeAccount[]> = {
    bequant: [WALLET],
    bigone: [FUNDING],
    bingx: [FUNDING,
        {title: 'Futures', ask: async (i, c) => byCoin(i, c, (await i.swapV3PrivateGetUserBalance())?.data, (r) => r.asset, (r) => [r.equity])},
        {title: 'Coin Futures', ask: async (i, c) => byCoin(i, c, (await i.cswapV1PrivateGetUserBalance())?.data, (r) => r.asset, (r) => [r.equity])}],
    // (what it lends stays in its funding wallet's balance)
    bitfinex: [FUNDING, {title: 'Margin', ask: bitfinexMargin}],
    // (USDT, USDC and coin-margined futures are apart, each asked by its product type; cross and isolated margin too)
    bitget: [{title: 'Funding', ask: bitgetFunding},
        {title: 'Futures', ask: apart((i) => totalBalance(i, {type: 'swap', productType: 'USDT-FUTURES'}), bitgetUnified)},
        {title: 'USDC Futures', ask: apart((i) => totalBalance(i, {type: 'swap', productType: 'USDC-FUTURES'}), bitgetUnified)},
        {title: 'Coin Futures', ask: apart((i) => totalBalance(i, {type: 'swap', productType: 'COIN-FUTURES'}), bitgetUnified)},
        {title: 'Margin', ask: bitgetMargin(false)}, {title: 'Isolated Margin', ask: bitgetMargin(true)}],
    bitrue: [{title: 'Futures', ask: async (i, c) => byCoin(i, c, (await i.fapiV2PrivateGetAccount())?.data?.account, (r) => r.marginCoin, (r) => [r.totalEquity])}],
    // (its Auto Earn stays in the balance; staked for a term, coins are taken from it)
    bitvavo: [{title: 'Staking', ask: async (i, c) => byCoin(i, c, await i.privateGetStakingBalance(), (r) => r.symbol, (r) => [r.amount]), every: EARN_EVERY}],
    // (its main one is that of USDT futures; USDC and coin-margined ones are apart, each with what its open positions
    // gain or lose, as the main one: asked as it is)
    blofin: [{title: 'Funding', ask: {accountType: 'funding'}}, {title: 'Spot', ask: blofinApart({accountType: 'spot'})},
        {title: 'USDC Futures', ask: blofinApart({productType: 'USDC-FUTURES'})}, {title: 'Inverse Futures', ask: blofinApart({productType: 'COIN-FUTURES'})},
        {title: 'Copy Trading', ask: {accountType: 'copy_trading'}}, {title: 'Earn', ask: {accountType: 'earn'}, every: EARN_EVERY}],
    // (where its overview can't be read: see OVERVIEWS)
    // (its cross-margin futures wallet, as ccxt reads it: what each coin holds)
    btse: [{title: 'Futures', ask: {type: 'swap'}}],
    bybit: [FUNDING],
    bybiteu: [FUNDING],
    bybitid: [FUNDING],
    cex: [{title: 'Trading', ask: cexTrading}],
    cryptocom: [{title: 'Staking', ask: cryptocomStaking, every: EARN_EVERY}],
    // (as ccxt reads it: its answer has the balance alone)
    deepcoin: [{title: 'Futures', ask: {type: 'swap'}}],
    // (equity: ccxt reads it)
    digifinex: [{title: 'Futures', ask: {type: 'swap'}}],
    fmfwio: [WALLET],
    // (its staked coins are apart from its balance, in an account of their own; read as its API describes it)
    gemini: [{title: 'Staking', ask: async (i, c) => byCoin(i, c, await i.privatePostV1BalancesStaking(), (r) => r.currency, (r) => [r.balance]),
        every: EARN_EVERY}],
    gate: [{title: 'Futures', ask: gateFutures('usdt')}, {title: 'BTC Futures', ask: gateFutures('btc')}, {title: 'Isolated Margin', ask: gateMargin},
        {title: 'Earn', ask: gateEarn, every: EARN_EVERY}],
    hashkey: [{title: 'Futures', ask: crossFutures}],
    hitbtc: [WALLET],
    // (USDT-margined futures, in several coins at once; coin-margined ones, each its own; cross and isolated margin)
    htx: [{title: 'Futures', ask: async (i, c) => byCoin(i, c, (await i.contractPrivateGetV5AccountBalance())?.data?.details, (r) => r.currency, (r) => [r.equity])},
        {title: 'Coin Futures', ask: async (i, c) => byCoin(i, c, (await i.contractPrivatePostSwapApiV1SwapAccountInfo())?.data, (r) => r.symbol, (r) => [r.margin_balance])},
        {title: 'Coin Delivery', ask: async (i, c) => byCoin(i, c, (await i.contractPrivatePostApiV1ContractAccountInfo())?.data, (r) => r.symbol, (r) => [r.margin_balance])},
        {title: 'Margin', ask: async (i, c) => htxMargin((await i.spotPrivateGetV1CrossMarginAccountsBalance())?.data?.list, i, c)},
        {title: 'Isolated Margin', ask: async (i, c) => {
            const pairs = (await i.spotPrivateGetV1MarginAccountsBalance())?.data;
            return htxMargin((Array.isArray(pairs) ? pairs : []).flatMap((p) => p?.list ?? []), i, c);
        }}],
    kucoin: [{title: 'Funding', ask: {type: 'main'}}, {title: 'Futures', ask: kucoinFutures}, {title: 'Margin', ask: kucoinCrossMargin},
        {title: 'Isolated Margin', ask: kucoinIsolatedMargin}, {title: 'Earn', ask: kucoinEarn, every: EARN_EVERY}],
    mexc: [{title: 'Futures', ask: async (i, c) => byCoin(i, c, (await i.contractPrivateGetAccountAssets())?.data, (r) => r.currency, (r) => [r.equity])}],
    myokx: [FUNDING],
    okxus: [FUNDING],
    // (the balance only: what open positions gain or lose isn't in its answer)
    phemex: [{title: 'Futures', ask: {type: 'swap'}}],
    poloniex: [{title: 'Futures', ask: async (i, c) => byCoin(i, c, (await i.swapPrivateGetV3AccountBalance())?.data?.details, (r) => r.ccy, (r) => [r.eq])}],
    toobit: [{title: 'Futures', ask: crossFutures}],
    // (with what open positions gain or lose, which its answer has beside the balance)
    weex: [{title: 'Futures', ask: async (i, c) => byCoin(i, c, await i.contractPrivateGetCapiV3AccountBalance(), (r) => r.asset, (r) => [r.balance, r.unrealizePnl])}],
    // (the profit of open futures positions is not read: WhiteBIT's own sum of it may hold margin ones, whose coins are here)
    whitebit: [{title: 'Main', ask: whitebitPart(false)}, {title: 'Hold', ask: whitebitPart(true)}, {title: 'Collateral', ask: whitebitCollateral}],
    // (the balance only, as for Phemex)
    xt: [{title: 'Futures', ask: {type: 'swap', subType: 'linear'}}, {title: 'Coin Futures', ask: {type: 'swap', subType: 'inverse'}}],
};

/** What the main account is called where it isn't the spot one: BloFin's balance is of its futures account. */
const MAIN_TITLES: Record<string, string> = {blofin: 'Futures'};

/** The main account's title: in its holdings' names ("BTC SPOT"). */
export function mainTitle(exchange: string): string {
    const name = ccxtName(exchange);
    return Object.prototype.hasOwnProperty.call(MAIN_TITLES, name) ? MAIN_TITLES[name] : 'SPOT';
}

/** Each account's balances, by its title. */
export type Overview = (instance: CcxtExchange, ccxt: Ccxt) => Promise<[title: string, held: Balances][]>;

/** Bybit's name of an account in its overview, as it is in a holding's: "CopyTrading" is "Copy Trading",
 *  "FundingAccount" is "Funding" (the account beside the main one, where the overview can't be read). */
export const bybitTitle = (type: string): string => (type === 'TradFi' ? type
    : type.replace(/_legacy$/, '').replace(/Account$/, '').replace(/([a-z])([A-Z])/g, '$1 $2'));

interface BybitHolding { coin?: string, equity?: string, extMap?: { equityUnit?: string } }
interface BybitAccount { accountType: string, coinDetail?: BybitHolding[], categories?: { coinDetail?: BybitHolding[] }[] }

/** Bybit's overview of all the accounts of these keys: unified trading, funding, earn, bots, copy trading, loans (what
 *  is owed, below zero)… An account's parts (its earn products, its kinds of bots) are summed, exactly. A pool's share
 *  is told in what it is worth (USD), not in its coins. */
async function bybitOverview(instance: CcxtExchange, ccxt: Ccxt): Promise<[string, Balances][]> {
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
            const code = codeOf(instance, id);
            held[code] = plus(ccxt, held[code] ?? '0', equity && Number.isFinite(Number(equity)) ? String(equity) : '0');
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

export async function accountBalance(account: ExchangeAccount, instance: CcxtExchange, ccxt: Ccxt): Promise<Balances> {
    return typeof account.ask === 'function' ? account.ask(instance, ccxt) : totalBalance(instance, account.ask);
}

/** The title of the account a refresh scope is of, as the exchange calls it ("ccxt:gate/earn": "Earn"); where it is no
 *  such account, what the scope says of it (none: ''). */
export function accountTitleOf(key: string): string {
    const [source, account = ''] = key.split('/');
    const exchange = source.replace(/^ccxt:/, '');
    return exchangeAccounts(exchange).find((a) => a.title.toLowerCase() === account)?.title ?? account;
}

/** What an exchange has that isn't read here yet, and why, where there is more to it: said in its form, so that a sum
 *  on the exchange bigger than here is no surprise, and it is seen that it may be read some day. */
const NOT_READ: Record<string, string> = {
    backpack: 'Futures.',
    bigone: 'Futures.',
    binanceus: 'Staking.',
    bitstamp: 'Earn. Bitstamp doesn’t tell whether the coins in it stay in the balance, so they could count twice.',
    btse: 'Isolated futures wallets and Earn.',
    gate: 'Fixed-term lending, Dual Investment, on-chain staking and structured products. Gate doesn’t tell clearly what they hold.',
    gateeu: 'Earn and staking.',
    kucoin: 'Dual Investment.',
    lbank: 'Futures.',
    mexc: 'Isolated Margin. MEXC gives it one pair at a time.',
    whitebit: 'Earn. WhiteBIT opens it to API keys only on request to its support.',
};

/** What of the exchange isn't read here yet, and why (see NOT_READ). */
export function notReadHere(exchange: string): string | undefined {
    const name = ccxtName(exchange);
    return Object.prototype.hasOwnProperty.call(NOT_READ, name) ? NOT_READ[name] : undefined;
}

/** The refresh scope of an account, under the exchange's own. */
export const accountScope = (exchange: string, title: string): string => `${ccxtScope(exchange)}/${title.toLowerCase()}`;

/** The refresh scopes of the exchange's accounts beside the main one. */
export const accountScopes = (exchange: string): string[] => exchangeAccounts(exchange).map((a) => accountScope(exchange, a.title));

/** The account beside the main one a holding is in; null: the main one. */
export function holdingAccount(exchange: string, asset: AssetDTO): string | null {
    return exchangeAccounts(exchange).find((a) => asset.name === `${asset.currency} ${a.title}`)?.title ?? null;
}
