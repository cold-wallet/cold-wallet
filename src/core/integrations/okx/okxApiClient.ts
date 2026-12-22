import ApiResponse from "../../domain/ApiResponse";
import {AccountBalance, Instrument, RestClient, SubAccountBalances, Ticker} from 'okx-api';
import axios from 'axios';
import {inTime, LIST_MS} from "../answerTime";
import AssetDTO from "../../domain/AssetDTO";
import {exchangeAssetType, isFiatCode} from "../../domain/currencyKind";
import {amountScale} from "../../utils/amount";
import OkxCurrencyResponse from "./OkxCurrencyResponse";
import {failedRequest, statusOf} from "../../utils/errorKind";

const okxApiClient = {
    fetchPrices: async (): Promise<ApiResponse<{ [p: string]: string }>> => {
        try {
            const response = await axios.get('https://www.okx.com/api/v5/market/tickers', {
                ...inTime(), params: { instType: 'SPOT' }
            });
            const tickers: Ticker[] = response.data.data;
            const prices = tickers.reduce((merged: { [p: string]: string }, ticker) => {
                merged[ticker.instId/*.replace("-", "_")*/] = ticker.last;
                return merged;
            }, {});
            return ApiResponse.success(200, prices,)
        } catch (caught) {
            const error = failedRequest(caught);
            console.warn('Error fetching prices from OKX:', error.message || caught);
            return ApiResponse.fail(
                statusOf(error),
                error.message || error.response?.data?.errorDescription || '',
            )
        }
    },
    fetchCurrencies: async (): Promise<ApiResponse<{ [index: string]: OkxCurrencyResponse }>> => {
        try {
            const extractPrecision = (instrument: Instrument) => {
                try {
                    if (+instrument.lotSz >= 1) {
                        return 1
                    } else {
                        return instrument.lotSz.split(".")[1].length;
                    }
                } catch (e) {
                    console.error("error on " + instrument, e)
                    return 0
                }
            }
            const response = await axios.get('https://www.okx.com/api/v5/public/instruments', {
                ...inTime(LIST_MS), params: { instType: 'SPOT' }
            });
            const instruments: Instrument[] = response.data.data;
            const traded = instruments.filter(instrument => instrument.state !== "preopen");
            const currencies = traded
                .reduce((merged: { [p: string]: OkxCurrencyResponse }, instrument) => {
                    merged[instrument.baseCcy] = {
                        symbol: instrument.baseCcy,
                        precision: extractPrecision(instrument)
                    };
                    return merged;
                }, {});
            // money isn't sold there: it is what others are bought for
            traded.filter(({quoteCcy}) => isFiatCode(quoteCcy)).forEach(({quoteCcy}) => {
                currencies[quoteCcy] = {
                    symbol: quoteCcy,
                    precision: currencies[quoteCcy]?.precision ?? amountScale(quoteCcy, 'fiat'),
                    pays: true,
                };
            });
            return ApiResponse.success(200, currencies,)
        } catch (caught) {
            const error = failedRequest(caught);
            console.warn('Error fetching currencies from OKX:', error.message || caught);
            return ApiResponse.fail(
                statusOf(error),
                error.message || error.response?.data?.errorDescription || '',
            )
        }
    },
    /** The trading account's non-zero balances; only `ccy`'s when given (an empty list: none left).
     *  Throws when OKX answers without the account itself (see accountDetails). */
    async fetchSpotBalances(
        credentials: OkxCredentials,
        okxCurrencies: { [index: string]: OkxCurrencyResponse } | null,
        ccy?: string,
    ): Promise<AssetDTO[]> {
        const client = new RestClient(credentials, undefined, {}, inTime());
        const balances: AccountBalance[] = await client.getBalance(ccy ? {ccy} : undefined);
        return accountDetails(balances, 'trading account')
            .filter(balance => Number(balance.eq))
            .filter(balance => !ccy || balance.ccy === ccy)
            .map(asset => extractOkxAsset("spot", asset, okxCurrencies))
    },
    /** The funding account's balances (OKX gives only those above zero). */
    async fetchFundingBalances(
        credentials: OkxCredentials,
        okxCurrencies: { [index: string]: OkxCurrencyResponse } | null,
    ): Promise<AssetDTO[]> {
        const client = new RestClient(credentials, undefined, {}, inTime());
        const balances = listed(await client.getBalances(), 'funding account');
        return balances.filter(b => Number(b.bal))
            .map(b => extractOkxAsset('funding', {ccy: b.ccy, eq: b.bal}, okxCurrencies));
    },
    /** Simple Earn flexible: what is lent out, its earnings in it.
     *  (Not ETH or SOL staking, nor Stable Rewards: their coins, BETH, OKSOL, USDG…, are in the trading and funding
     *  accounts, so they are counted there.) */
    async fetchEarnBalances(
        credentials: OkxCredentials,
        okxCurrencies: { [index: string]: OkxCurrencyResponse } | null,
    ): Promise<AssetDTO[]> {
        const client = new RestClient(credentials, undefined, {}, inTime());
        const savings = listed(await client.getSavingBalance(), 'Simple Earn');
        return summed('earn', savings, okxCurrencies);
    },
    /** On-chain earn: what each order put in. A flexible one pays its earnings to the funding account day by day,
     *  a fixed-term one at its end, so what that has earned so far isn't counted. */
    async fetchOnchainBalances(
        credentials: OkxCredentials,
        okxCurrencies: { [index: string]: OkxCurrencyResponse } | null,
    ): Promise<AssetDTO[]> {
        const client = new RestClient(credentials, undefined, {}, inTime());
        const orders = listed(await client.getActiveStakingOrders(), 'on-chain earn');
        return summed('onchain', orders.flatMap(o => o.investData ?? []), okxCurrencies);
    },
    async fetchSubAccountBalances(
        credentials: OkxCredentials,
        subAccountName: string,
        okxCurrencies: { [index: string]: OkxCurrencyResponse } | null,
    ): Promise<AssetDTO[]> {
        const client = new RestClient(credentials, undefined, {}, inTime());
        const subAccountBalances: SubAccountBalances[] = await client.getSubAccountBalances({
            subAcct: subAccountName
        });
        return accountDetails(subAccountBalances, 'sub-account')
            .filter(balance => Number(balance.eq))
            .map(asset => extractOkxAsset("sub", asset, okxCurrencies))
    },
}

// OKX error codes worth retrying: rate limit, system busy, service unavailable, timeouts.
// The time here is too far from OKX's own: it passes once the clock is right.
export const CLOCK_OKX_CODES = ['50102', '50112'];
// (as OKX's error list has them: busy, too frequent, timed out, "temporarily unavailable", the assets interface down)
const RETRYABLE_OKX_CODES = new Set(['50001', '50004', '50011', '50013', '50026', '50040', '50046', '50061', '51054',
    '58007', ...CLOCK_OKX_CODES]);

/** OKX said no, and asking again won't change it (not the network, throttling or the clock). */
export function okxRefused(e: unknown): boolean {
    const code = e && typeof e === 'object' && 'code' in e ? String((e as { code?: unknown }).code) : '';
    return typeof e === 'string' || (/^\d+$/.test(code) && !RETRYABLE_OKX_CODES.has(code));
}

/** An answer that is a list (be it empty: nothing there). Anything else isn't one OKX gives (see accountDetails). */
function listed<T>(answer: T[] | undefined, what: string): T[] {
    if (!Array.isArray(answer)) throw new Error(`OKX answered without the ${what} balances`);
    return answer;
}

/** Holdings of amounts by coin, a coin's amounts added up (none left at zero). One amount is kept as OKX gives it. */
export function summed(type: OkxPart, amounts: { ccy: string, amt: string }[],
                       okxCurrencies: { [index: string]: OkxCurrencyResponse } | null): AssetDTO[] {
    const byCoin = new Map<string, string[]>();
    amounts.filter(({ccy, amt}) => ccy && isFinite(Number(amt)) && Number(amt))
        .forEach(({ccy, amt}) => byCoin.set(ccy, [...byCoin.get(ccy) ?? [], amt]));
    // (a sum written out in full: a speck isn't "1e-7")
    const plain = (n: number) => n.toLocaleString('en-US', {useGrouping: false, maximumFractionDigits: 20});
    return [...byCoin].map(([ccy, amts]) => extractOkxAsset(type,
        {ccy, eq: amts.length === 1 ? amts[0] : plain(amts.reduce((s, a) => s + Number(a), 0))}, okxCurrencies));
}

/** The coin balances of an OKX balance answer. OKX always answers with the account (`data: [{…,
 *  details}]`): `details: []` means it holds nothing, so those balances really are gone. An answer
 *  without the account (`data: []`) is not one OKX gives for a working account — maintenance, a
 *  faulty proxy — so it is an error: the balances shown stay, and the request is tried again. */
export function accountDetails<T>(answer: { details?: T[] }[] | undefined, what: string): T[] {
    const details = answer?.[0]?.details;
    if (!Array.isArray(details)) throw new Error(`OKX answered without the ${what} balances`);
    return details;
}

export interface OkxCredentials {
    apiKey: string,
    apiSecret: string,
    apiPass: string,
}

/** how a holding's account reads in its name, where its id's word isn't one ("DOT on-chain earn OKX") */
const NAMED: Record<string, string> = {onchain: 'on-chain earn'};

function extractOkxAsset(type: string, balance: { ccy: string, eq: string },
                         okxCurrencies: { [index: string]: OkxCurrencyResponse } | null) {
    let decimalScale = (okxCurrencies && okxCurrencies[balance.ccy]?.precision) || ((() => {
        console.warn("not found precision for " + balance.ccy)
        return 8
    })());
    if (!+(+balance.eq).toFixed(decimalScale)) {
        decimalScale = balance.eq.split(".")[1]?.length ?? decimalScale
    }
    return new AssetDTO(
        `okx_${type}_${balance.ccy}`,
        balance.ccy,
        String(balance.eq),
        `${balance.ccy} ${NAMED[type] ?? type} OKX`,
        decimalScale,
        // (OKX says no more of a currency to a page in a browser)
        exchangeAssetType(balance.ccy, {pays: okxCurrencies?.[balance.ccy]?.pays}),
        false,
        false,
        true,
    )
}

export type OkxPart = 'spot' | 'sub' | 'funding' | 'earn' | 'onchain';

/** The coin an OKX holding is for, and the account it sits in: trading, sub-account, funding, Simple Earn or
 *  on-chain earn. */
export function okxAssetPart(assetId: string): { part: OkxPart, ccy: string } | null {
    const m = /^okx_(spot|sub|funding|earn|onchain)_(.+)$/.exec(assetId);
    return m ? {part: m[1] as OkxPart, ccy: m[2]} : null;
}

/** The trading account with `ccy`'s balance replaced by `fresh` (none: that coin is gone). */
export function withOkxSpotCurrency(account: OkxAccount | null, ccy: string, fresh: AssetDTO[]): OkxAccount {
    const next = account ? {...account} : new OkxAccount();
    const others = (next.spotAccountBalances || []).filter(a => a.currency !== ccy);
    next.spotAccountBalances = [...others, ...fresh];
    return next;
}

export class OkxAccount {
    constructor(
        public spotAccountBalances?: AssetDTO[],
        public subAccountBalances?: AssetDTO[],
        public fundingBalances?: AssetDTO[],
        public earnBalances?: AssetDTO[],
        public onchainBalances?: AssetDTO[],
    ) {
    }

    static assetsExist = (accountInfo: OkxAccount | null): boolean => OkxAccount.getAllAssets(accountInfo).length > 0

    static getAllAssets = (accountInfo: OkxAccount | null): AssetDTO[] => {
        return accountInfo ? [...accountInfo.spotAccountBalances || [], ...accountInfo.subAccountBalances || [],
                ...accountInfo.fundingBalances || [], ...accountInfo.earnBalances || [], ...accountInfo.onchainBalances || []]
            : []
    }
}

export default okxApiClient;
