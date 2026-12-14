import BinanceApi from './binance-api-node/dist'
import {
    Account,
    Binance,
    FundingWallet,
    HttpMethod,
    IsolatedAsset,
    IsolatedAssetSingle,
    IsolatedCrossAccount,
    SimpleEarnFlexibleProductPosition,
    SimpleEarnLockedProductPosition,
} from "binance-api-node";
import AssetDTO, {AssetType} from "../../domain/AssetDTO";
import {exchangeAssetType} from "../../domain/currencyKind";
import BinanceCurrencyResponse from "./BinanceCurrencyResponse";
import {BINANCE_HOSTS} from "../../../../proxy/exchanges";
import {fetchThroughProxy} from "../ccxt/exchangeProxy";

/** How long an answer is waited for (as ccxt waits; our proxy waits less for Binance). The sections are asked one after
 *  another, so one that never answered would hold back the rest, and every later refresh. */
export const ANSWER_TIMEOUT_MS = 10_000;

const throughProxy = (): typeof fetch => {
    const ask = fetchThroughProxy('binance');
    return async (url, init) => {
        const signal = AbortSignal.timeout(ANSWER_TIMEOUT_MS);
        const timed = {...init, signal};
        try {
            // the futures are at addresses that let a page read their answers: the key needn't pass through our server
            const response = BINANCE_HOSTS.includes(new URL(String(url)).hostname) ? await ask(String(url), timed) : await fetch(url, timed);
            // (read here, so that an answer that stops halfway is given up too)
            const body = await response.text();
            return new Response([204, 205, 304].includes(response.status) ? null : body, {status: response.status, headers: response.headers});
        } catch (e) {
            // (in words of our own: each browser has others for it, and they are shown)
            throw signal.aborted ? new Error('no answer in time') : e;
        }
    };
};

// APY/APR rates come back as long floats (e.g. 0.013662290000000001). When we bake them into
// a human-readable product name, round the percentage to 3 decimals and drop trailing zeros.
function ratePercent(rate: number | string): string {
    return String(Number((+rate * 100).toFixed(3)));
}

/** Simple Earn answers a page of positions at a time (10 unless asked for more) */
const EARN_PAGE_SIZE = 100;
/** a bound on the pages followed, should an answer's total never be reached */
const EARN_MAX_PAGES = 20;

/** Every position, page after page, until the answer's total has come. */
export async function allEarnPositions<T>(
    load: (page: { current: number; size: number }) => Promise<{ rows?: T[]; total?: number | string }>,
): Promise<T[]> {
    const rows: T[] = [];
    for (let current = 1; current <= EARN_MAX_PAGES; current++) {
        const page = await load({current, size: EARN_PAGE_SIZE});
        // (what isn't a list of positions mustn't read as having none)
        if (!page.rows && page.total === undefined) throw new Error('Binance answered something else than positions');
        const got = page.rows || [];
        rows.push(...got);
        if (got.length < EARN_PAGE_SIZE || rows.length >= +(page.total ?? 0)) break;
    }
    return rows;
}

class BinanceApiService {

    client: Binance
    binanceCurrencies: { [p: string]: BinanceCurrencyResponse } | null;
    /** the type of a balance in a coin: what Binance says it is (see binanceApiClient), else by its code */
    typeOf: (code: string) => AssetType = exchangeAssetType;

    constructor(
        apiKey: string,
        apiSecret: string,
        binanceCurrencies: { [index: string]: BinanceCurrencyResponse } | null
    ) {
        this.client = BinanceApi({apiKey, apiSecret, fetch: throughProxy()})
        this.binanceCurrencies = binanceCurrencies;
    }

    accountInfo(): Promise<Account> {
        return this.client.accountInfo()
    }

    /** Which of Binance's coins are money (EUR, TRY) and which are coins, by coin. */
    async legalMoney(): Promise<{ [coin: string]: boolean }> {
        const coins = await this.client.capitalConfigs();
        return Object.fromEntries(coins.map((c) => [c.coin, !!c.isLegalMoney]));
    }

    async isolatedMarginAssets(): Promise<AssetDTO[]> {
        //this.newClient.marginIsolated
        let account = await this.client.marginIsolatedAccount()//
        return account.assets
            .reduce((arr: IsolatedAssetSingle[], account: IsolatedAsset) => {
                arr.push(account.baseAsset)
                arr.push(account.quoteAsset)
                return arr;
            }, [])
            .filter((p) => +p.netAsset)
            .map((balance) => {
                let name = `${balance.asset} Margin Isolated`
                const id = `binance ${name}`;
                return new AssetDTO(
                    id,
                    balance.asset,
                    balance.netAsset,
                    name,
                    (this.binanceCurrencies?.[balance.asset]?.precision) || 8,
                    this.typeOf(balance.asset),
                    true,
                )
            })
    }

    async crossMarginAssets(): Promise<AssetDTO[]> {
        let marginAccount: IsolatedCrossAccount = await this.client.marginAccountInfo();//
        return marginAccount.userAssets
            .filter((p) => +p.netAsset)
            .map((balance) => {
                const name = `${balance.asset} Margin Cross`
                const id = `binance ${name}`;
                return new AssetDTO(
                    id,
                    balance.asset,
                    balance.netAsset,
                    name,
                    (this.binanceCurrencies?.[balance.asset]?.precision) || 8,
                    this.typeOf(balance.asset),
                    true,
                )
            })
    }

    async futuresBalancesUsdM(): Promise<AssetDTO[]> {
        let balances = await this.client.futuresAccountBalance();
        return balances.filter(f => +f.balance)
            .map((balance) => {
                const name = `${balance.asset} Futures USD-M`
                const id = `binance ${name}`;
                return new AssetDTO(
                    id,
                    balance.asset,
                    balance.balance,
                    name,
                    (this.binanceCurrencies?.[balance.asset]?.precision) || 8,
                    this.typeOf(balance.asset),
                    true,
                )
            })
    }

    async futuresBalancesCoinM(): Promise<AssetDTO[]> {
        let response: FuturesAssetCoinM[] = await this.client.deliveryAccountBalance();
        return response.filter((f: FuturesAssetCoinM) => +f.balance)
            .map((balance) => {
                const name = `${balance.asset} Futures COIN-M`
                const id = `binance ${name}`;
                return new AssetDTO(
                    id,
                    balance.asset,
                    balance.balance,
                    name,
                    (this.binanceCurrencies?.[balance.asset]?.precision) || 8,
                    this.typeOf(balance.asset),
                    true,
                )
            })
    }

    async fundingAssets(): Promise<AssetDTO[]> {
        let response: FundingWallet[] = await this.client.fundingWallet();//
        return response.filter((asset) => +asset.free)
            .map((balance) => {
                const name = `${balance.asset} Funding`
                const id = `binance ${name}`;
                return new AssetDTO(
                    id,
                    balance.asset,
                    balance.free,
                    name,
                    (this.binanceCurrencies?.[balance.asset]?.precision) || 8,
                    this.typeOf(balance.asset),
                    true,
                )
            })
    }

    // replaced by earning fixed
    // async lockedStaking(): Promise<AssetDTO[]> {
    //`STAKING` - for Locked Staking
    // return response.data.map((balance) => {
    //     const name = `${balance.asset} Staking Locked`
    //     const id = `binance ${name}`;
    //     return new AssetDTO(
    //         id,
    //         balance.asset,
    //         balance.amount,
    //         name,
    //         (this.binanceCurrencies?.[balance.asset]?.precision) || 8,
    //         this.typeOf(balance.asset),
    //         true,
    //     )
    // })
    // }

    /** (the library has no call of its own for it) */
    private stakingPositions(product: string): Promise<StakingPosition[]> {
        return this.client.privateRequest('GET' as HttpMethod, '/sapi/v1/staking/position', {product}) as Promise<StakingPosition[]>;
    }

    async lockedDeFiStaking(): Promise<AssetDTO[]> {
        //`L_DEFI` - for locked DeFi Staking
        const positions = await this.stakingPositions('L_DEFI');
        return positions.map((balance) => {
            const name = `${balance.asset} Staking Locked DeFi`
            const id = `binance ${name}`;
            return new AssetDTO(
                id,
                balance.asset,
                balance.amount,
                name,
                (this.binanceCurrencies?.[balance.asset]?.precision) || 8,
                this.typeOf(balance.asset),
                true,
            )
        })
    }

    async flexibleDefiStaking(): Promise<AssetDTO[]> {
        //`F_DEFI` - for flexible DeFi Staking
        const positions = await this.stakingPositions('F_DEFI');
        return positions.map((balance) => {
            const name = `${balance.asset} Staking Flexible DeFi`
            const id = `binance ${name}`;
            return new AssetDTO(
                id,
                balance.asset,
                balance.amount,
                name,
                (this.binanceCurrencies?.[balance.asset]?.precision) || 8,
                this.typeOf(balance.asset),
                true,
            )
        })
    }

    // DEPRECATED: Binance discontinued bswap/liquid swap endpoints in January 2024
    // 
    // ❌ FUNCTIONALITY GAP: Simple Earn does NOT fully replace Liquid Swap
    // 
    // Liquid Swap provided:
    // - Dual-asset liquidity provision (BNB/USDT, BTC/ETH pairs)
    // - Trading fee rewards from market making
    // - Impermanent loss exposure with higher potential yields
    //
    // Simple Earn provides:
    // - Single-asset lending/staking only
    // - Fixed/flexible interest rates
    // - No dual-asset exposure
    //
    // MISSING ALTERNATIVES that could partially replace this functionality:
    // - BNB Vault (combines multiple BNB earning strategies)
    // - Auto-Invest (DCA with automatic reinvestment)
    // - Dual Investment (structured products with dual-asset exposure)
    // - Launchpool (stake to earn new token rewards)
    //
    // TODO: Consider implementing these alternative endpoints:
    // - /sapi/v1/bnb-vault/* (BNB Vault)  
    // - /sapi/v1/lending/auto-invest/* (Auto-Invest)
    // - /sapi/v1/dual-investment/* (Dual Investment)
    // - /sapi/v1/mining/* (Launchpool)
    //
    // async liquidityFarming(): Promise<AssetDTO[]> {
    //     return []; // Deprecated - no direct replacement
    // }

    async savingsFixed(): Promise<AssetDTO[]> {
        const rows = await allEarnPositions<SimpleEarnLockedProductPosition>(
            (page) => this.client.getSimpleEarnLockedProductPosition(page));

        return rows
            .map((balance: SimpleEarnLockedProductPosition) => {
                let name = `${balance.asset} Earning Fixed ${ratePercent(balance.apy)}%`;
                // two positions of one coin can have the same rate (subscribed twice): the position tells them apart
                const id = balance.positionId != null ? `binance ${balance.asset} Earning Fixed #${balance.positionId}` : `binance ${name}`;
                return new AssetDTO(
                    id,
                    balance.asset,
                    balance.amount,
                    name,
                    (this.binanceCurrencies?.[balance.asset]?.precision) || 8,
                    this.typeOf(balance.asset),
                    true,
                )
            })
    }

    async savingsFlexible(): Promise<AssetDTO[]> {
        const rows = await allEarnPositions<SimpleEarnFlexibleProductPosition>(
            (page) => this.client.getSimpleEarnFlexibleProductPosition(page));
        return rows
            .map((position: SimpleEarnFlexibleProductPosition) => {
                const name = `${position.asset} Earning Flexible ${ratePercent(position.latestAnnualPercentageRate)}%`;
                // by the product, not the rate: the rate changes from day to day, the holding is the same
                const id = position.productId ? `binance ${position.asset} Earning Flexible ${position.productId}` : `binance ${name}`;
                return new AssetDTO(
                    id,
                    position.asset,
                    position.totalAmount,
                    name,
                    (this.binanceCurrencies?.[position.asset]?.precision) || 8,
                    this.typeOf(position.asset),
                    true,
                )
            })
    }
}

interface StakingPosition {
    amount: string // "0.0001"
    apy: string // "0.0279"
    asset: string // "USDC"
    canRedeemEarly: boolean // true
    deliverDate: number // 1655200800000
    nextInterestPay: string // "0"
    nextInterestPayDate: number // 1655078400000
    payInterestPeriod: number // 1
    productId: string // "USDC*defi"
    redeemingAmt: string // "0"
    renewable: boolean // false
    rewardAmt: string // "0"
    rewardAsset: string // "USDC"
}

// DEPRECATED: Removed LiquidityFarmingPool and LiquidityFarmingPosition interfaces
// These were used for bswap endpoints that Binance discontinued in January 2024

interface FuturesAssetCoinM {
    accountAlias: string // "XqAuFzAuAuXq"
    asset: string // "BNB"
    availableBalance: string // "0.00000001"
    balance: string // "0.00000001"
    crossUnPnl: string // "0.00000000"
    crossWalletBalance: string // "0.00000001"
    updateTime: number // 1654974424727
    withdrawAvailable: string // "0.00000001"
}

export default BinanceApiService
