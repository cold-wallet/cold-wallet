import ApiResponse from "../../domain/ApiResponse";
import {Account, Symbol as BinanceSymbol, TradingType, TradingType_LT} from 'binance-api-node'
import Binance from './binance-api-node/dist'
import {fetchInTime, LIST_MS} from "../answerTime";
import BinanceApiService from "./BinanceApiService";
import reduceToObject from "../../utils/reduceToObject";
import BinanceCurrencyResponse from "./BinanceCurrencyResponse";
import AssetDTO, {AssetType} from "../../domain/AssetDTO";
import {kindByCode, typeOf} from "../../domain/currencyKind";
import {errorKind} from "../../utils/errorKind";
import {failedRequest, statusOf} from "../../utils/errorKind";

// A user-data refresh is split into sections so the slow-changing, heavier ones can be
// refreshed less often (see useBinanceLoader). Each maps to one signed request / AccountInfo field.
export type BinanceSection =
    'spot' | 'marginIsolated' | 'marginCross' | 'futuresUsdM' | 'futuresCoinM' | 'funding'
    | 'lockedDeFiStaking' | 'flexibleDefiStaking' | 'savingsFixed' | 'savingsFlexible';

// Core balances move with trades → refresh every cycle. Staking / simple-earn change slowly and
// count the most against Binance's limits → refresh on a longer cadence.
export const CORE_SECTIONS: BinanceSection[] = ['spot', 'marginIsolated', 'marginCross', 'futuresUsdM', 'futuresCoinM', 'funding'];
export const HEAVY_SECTIONS: BinanceSection[] = ['lockedDeFiStaking', 'flexibleDefiStaking', 'savingsFixed', 'savingsFlexible'];
/** Asked from the page itself: their addresses let it read the answers. The rest goes through our proxy. */
export const DIRECT_SECTIONS: BinanceSection[] = ['futuresUsdM', 'futuresCoinM'];
const ALL_SECTIONS = new Set<BinanceSection>([...CORE_SECTIONS, ...HEAVY_SECTIONS]);

/** What each section is called in the UI. */
export const BINANCE_SECTION_LABELS: Record<BinanceSection, string> = {
    spot: 'Spot',
    marginIsolated: 'Isolated margin',
    marginCross: 'Cross margin',
    futuresUsdM: 'USDⓈ-M futures',
    futuresCoinM: 'COIN-M futures',
    funding: 'Funding',
    lockedDeFiStaking: 'Locked staking',
    flexibleDefiStaking: 'Flexible staking',
    savingsFixed: 'Locked Simple Earn',
    savingsFlexible: 'Flexible Simple Earn',
};

/** The balances one section loads. */
export function binanceSectionAssets(info: AccountInfo, section: BinanceSection): AssetDTO[] {
    return (section === 'spot' ? info.account?.balances : info[section]) || [];
}

/** The section a Binance holding was loaded by (null: none of the current ones). */
export function binanceSectionOf(info: AccountInfo | null, assetId: string): BinanceSection | null {
    if (!info) return null;
    return [...CORE_SECTIONS, ...HEAVY_SECTIONS]
        .find(section => binanceSectionAssets(info, section).some(a => a.id === assetId)) || null;
}

/** Binance's host of market data only: the same pairs and prices as api.binance.com (compared 17.12.2026), and it
 *  answers where api.binance.com turns the device's address away (the US); slower though (from Europe 2–3 s for
 *  the prices or the compressed pair list, not 0.4 s), so it is the spare one. */
export const MARKET_DATA_BASE = 'https://data-api.binance.vision';

const MAIN_HOST = 'api.binance.com';
const SPARE_HOST = new URL(MARKET_DATA_BASE).host;
/** How long the market-data host is asked first once it answered for api.binance.com: where that one turns the
 *  device away (the US), or doesn't answer, each poll would otherwise ask it in vain first (and wait for it). */
export const SPARE_FIRST_MS = 60 * 60_000;
/** Until when the market-data host is asked first, on this visit. */
let spareFirstUntil = 0;

const reason = (e: unknown) => e instanceof Error ? e.message : String(e);

/** Binance's public market data: asked of api.binance.com, and of its market-data host as soon as that doesn't
 *  answer (whatever the failure: an address turned away is only a failed request to a page). Once the market-data
 *  host answered for it, that one is asked first for SPARE_FIRST_MS, then api.binance.com first again; and
 *  api.binance.com answering for it ends that at once. Both failed: both hosts' reasons, the first one asked first.
 *  `ms`: how long each one's answer is waited for. */
async function fromMarkets<T>(ask: (client: ReturnType<typeof Binance>) => Promise<T>, ms?: number): Promise<T> {
    const inTime = fetchInTime(fetch, ms);
    const main = {host: MAIN_HOST, ask: () => ask(Binance({fetch: inTime}))};
    const spare = {host: SPARE_HOST, ask: () => ask(Binance({fetch: inTime, httpBase: MARKET_DATA_BASE}))};
    const spareFirst = Date.now() < spareFirstUntil;
    const [first, second] = spareFirst ? [spare, main] : [main, spare];
    try {
        return await first.ask();
    } catch (firstFailure) {
        try {
            const answer = await second.ask();
            spareFirstUntil = spareFirst ? 0 : Date.now() + SPARE_FIRST_MS;
            return answer;
        } catch (secondFailure) {
            throw new Error(`${first.host}: ${reason(firstFailure)}; ${second.host}: ${reason(secondFailure)}`);
        }
    }
}

/** Fewer pairs than this is a broken answer, or trading stopped everywhere for a while (about 1,400 are traded). */
export const PRICES_MIN_PAIRS = 100;

const binanceApiClient = {
    /** The prices of the pairs traded now. Binance gives the last price of the others too, most of them stopped years
     *  ago: XMR's was a third of what it is worth. */
    fetchBinancePrices: async (): Promise<ApiResponse<{ [p: string]: string }>> => {
        try {
            // (the library passes any query on; its typings only know `symbol`)
            type Prices = (q: { symbolStatus: 'TRADING' }) => Promise<{ [p: string]: string }>;
            const prices = await fromMarkets((binance) => (binance.prices as unknown as Prices)({symbolStatus: 'TRADING'}));
            // (the prices known so far stay)
            if (Object.keys(prices).length < PRICES_MIN_PAIRS) return ApiResponse.fail(0, 'The prices came back nearly empty');
            return ApiResponse.success(200, prices,)
        } catch (caught) {
            const error = failedRequest(caught);
            console.warn('Error fetching prices from binance:', error.message || caught);
            return ApiResponse.fail(
                statusOf(error),
                error.message || error.response?.data?.errorDescription || '',
            )
        }
    },
    fetchBinanceCurrencies: async (): Promise<ApiResponse<{ [index: string]: BinanceCurrencyResponse }>> => {
        try {
            // without the permission sets of every pair: they are most of the reply (17 MB → 7 MB)
            // and nothing here reads them
            // (the library passes any query on; its typings only know `symbol`)
            type ExchangeInfo = (q: { showPermissionSets: boolean }) => ReturnType<ReturnType<typeof Binance>['exchangeInfo']>;
            const response = await fromMarkets<Awaited<ReturnType<ExchangeInfo>>>(
                (binance) => (binance.exchangeInfo as unknown as ExchangeInfo)({showPermissionSets: false}), LIST_MS);
            const binanceCurrenciesLoaded: {
                [index: string]: BinanceCurrencyResponse
            } = reduceToObject(response.symbols, (symbol: BinanceSymbol) => {
                return [
                    symbol.baseAsset, new BinanceCurrencyResponse(symbol.baseAsset, symbol.baseAssetPrecision,),
                    symbol.quoteAsset, new BinanceCurrencyResponse(symbol.quoteAsset, symbol.quoteAssetPrecision,)
                ]
            })
            return ApiResponse.success(200, binanceCurrenciesLoaded,)
        } catch (caught) {
            const error = failedRequest(caught);
            console.warn('Error fetching currencies from binance:', error.message || caught);
            return ApiResponse.fail(
                statusOf(error),
                error.message || error.response?.data?.errorDescription || '',
            )
        }
    },
    /** Loads the account's balances section by section. `onSection` hears about each section as
     *  it finishes, with the account as loaded so far (or the error that section failed with), so
     *  callers can show balances and progress before the slow sections are done. `money`: where what
     *  Binance says its coins are is kept between visits (see moneyTypes). */
    async getUserInfoAsync(
        key: string,
        secret: string,
        binanceCurrencies: { [index: string]: BinanceCurrencyResponse } | null,
        binanceUserData: AccountInfo | null,
        sections: Set<BinanceSection> = ALL_SECTIONS,
        onSection?: (section: BinanceSection, accountInfo: AccountInfo, error?: unknown) => void,
        money: MoneyStore = visitMoney,
    ) {
        const binanceApiService = new BinanceApiService(key, secret, binanceCurrencies);
        binanceApiService.typeOf = moneyTypes(readable(money.known()));
        // Spread preserves the fields of any section we're NOT refreshing this cycle (staggering).
        const accountInfo = binanceUserData ? {...binanceUserData} : new AccountInfo()
        // lockedStaking is disabled (Binance removed the endpoint) — no request, no section.
        accountInfo.lockedStaking = []
        // the Flexible Simple Earn positions were loaded during this refresh already (see 'spot')
        let flexibleLoaded = false;
        // DEPRECATED: liquidityFarming was removed as Binance discontinued bswap endpoints in January 2024
        // Replacement: Simple Earn products (savingsFixed and savingsFlexible) provide similar functionality
        const loaders: [BinanceSection, () => Promise<void>][] = [
            ['spot', async () => {
                const account: Account = await binanceApiService.accountInfo();
                const held = account.balances.filter(balance => +balance.free + +balance.locked);
                // An LD name that neither the Flexible Simple Earn positions as last loaded nor the
                // market list explain: money just put into Earn, or a coin of its own? The positions
                // are loaded now to tell, and until they tell, it isn't shown.
                const unclear = held.map(b => b.asset).filter(a => earnUnclear(a, binanceCurrencies, accountInfo.savingsFlexible)
                    && !earnCoins.has(a) && Date.now() - (earnCheckedAt.get(a) ?? 0) >= EARN_CHECK_GAP_MS);
                if (unclear.length) {
                    unclear.forEach(a => earnCheckedAt.set(a, Date.now()));
                    try {
                        accountInfo.savingsFlexible = await binanceApiService.savingsFlexible();
                        flexibleLoaded = true;
                        unclear.filter(a => earnUnclear(a, binanceCurrencies, accountInfo.savingsFlexible)).forEach(a => earnCoins.add(a));
                    } catch (e) {
                        console.warn('could not load Flexible Simple Earn to tell an LD balance apart:', errorKind(e));
                    }
                }
                accountInfo.account = {
                    ...account,
                    balances: held
                        // Flexible Simple Earn shows up in spot as "LD" + the coin (LDBTC); those come
                        // from the earn section (see isEarnWrapper)
                        .filter(balance => !isEarnWrapper(balance.asset, binanceCurrencies, accountInfo.savingsFlexible, earnCoins))
                        .map(balance => new AssetDTO(
                            "binance_" + account.accountType + "_" + balance.asset,
                            balance.asset,
                            String(+balance.free + +balance.locked),
                            balance.asset + " " + account.accountType + " binance",
                            (binanceCurrencies && binanceCurrencies[balance.asset]?.precision) || ((() => {
                                console.warn("not found precision for " + balance.asset)
                                return 8
                            })()),
                            binanceApiService.typeOf(balance.asset),
                            true,
                        ))
                } as SpotAccount
            }],
            ['marginIsolated', async () => {
                accountInfo.marginIsolated = await binanceApiService.isolatedMarginAssets()
            }],
            ['marginCross', async () => {
                accountInfo.marginCross = await binanceApiService.crossMarginAssets()
            }],
            ['futuresUsdM', async () => {
                accountInfo.futuresUsdM = await binanceApiService.futuresBalancesUsdM()
            }],
            ['futuresCoinM', async () => {
                accountInfo.futuresCoinM = await binanceApiService.futuresBalancesCoinM()
            }],
            ['funding', async () => {
                accountInfo.funding = await binanceApiService.fundingAssets()
            }],
            ['lockedDeFiStaking', async () => {
                accountInfo.lockedDeFiStaking = await binanceApiService.lockedDeFiStaking()
            }],
            ['flexibleDefiStaking', async () => {
                accountInfo.flexibleDefiStaking = await binanceApiService.flexibleDefiStaking()
            }],
            ['savingsFixed', async () => {
                accountInfo.savingsFixed = await binanceApiService.savingsFixed()
            }],
            ['savingsFlexible', async () => {
                // loaded a moment ago for the spot balances: not asked for twice
                if (flexibleLoaded) return;
                accountInfo.savingsFlexible = await binanceApiService.savingsFlexible()
            }],
        ];
        for (const [section, load] of loaders) {
            if (!sections.has(section)) continue;
            try {
                await load();
                onSection?.(section, {...accountInfo});
            } catch (e) {
                console.warn(`failed to load ${section} from binance:`, errorKind(e))
                onSection?.(section, {...accountInfo}, e);
            }
        }
        // After the balances, for the next refresh. Not waited for, so the loader's queue goes on at once.
        void askMoney(binanceApiService, money);
        return accountInfo
    },
}

export interface SpotAccount {
    accountType: TradingType.MARGIN | TradingType.SPOT
    balances: AssetDTO[]
    buyerCommission: number
    canDeposit: boolean
    canTrade: boolean
    canWithdraw: boolean
    makerCommission: number
    permissions: TradingType_LT[]
    sellerCommission: number
    takerCommission: number
    updateTime: number
}

/** LD names found to be coins of their own: Flexible Simple Earn, freshly loaded, holds no such coin
 *  (a listing newer than the saved market list). For this session; the market list catches up. */
const earnCoins = new Set<string>();
/** when the Flexible Simple Earn positions were last loaded to tell an LD name apart */
const earnCheckedAt = new Map<string, number>();
/** an unclear LD name asks for the positions at most this often (a failed try, mostly) */
const EARN_CHECK_GAP_MS = 5 * 60_000;

// ----- what a balance is -----

/** What Binance says of its coins (its coin list's isLegalMoney), as far as it isn't what their codes
 *  say: so a coin with a fiat's ticker is a coin. Small (most coins are what their codes say), and the
 *  same for every account. */
export interface BinanceMoney {
    /** each coin whose code says otherwise: true, money; false, a coin */
    odd: { [coin: string]: boolean };
    /** when Binance said it */
    at: number;
}
/** where what Binance said is kept: the loader keeps it on the device, so a visit knows it at once */
export interface MoneyStore {
    known: () => BinanceMoney | null;
    save: (money: BinanceMoney) => void;
}

const HOUR = 60 * 60_000;
/** Binance's coin list changes seldom: asked once a day, an hour after a failed ask */
const MONEY_KEEP_MS = 24 * HOUR;
const MONEY_RETRY_MS = HOUR;
/** kept for this visit only, where the caller keeps nothing */
let visitAnswer: BinanceMoney | null = null;
const visitMoney: MoneyStore = {known: () => visitAnswer, save: (m) => { visitAnswer = m; }};
/** when an ask last failed on this visit */
let moneyFailedAt = 0;
/** an ask is on its way */
let moneyAsking = false;

/** what is kept, if it can be read (a broken value counts as nothing: it's asked again) */
function readable(known: BinanceMoney | null): BinanceMoney | null {
    return known && typeof known.at === 'number' && !!known.odd && typeof known.odd === 'object' ? known : null;
}

/** The type of a balance in each coin: what Binance said, else (a coin it said nothing about, or before
 *  it was ever asked) by its code. */
function moneyTypes(known: BinanceMoney | null): (code: string) => AssetType {
    return (code) => {
        const money = known?.odd[code];
        return money === undefined ? typeOf(kindByCode(code)) : money ? AssetType.fiat : AssetType.crypto;
    };
}

/** Asks Binance what its coins are when what is known is a day old (or there is nothing), not within an
 *  hour of a failed ask. A failure keeps what was known. */
async function askMoney(service: BinanceApiService, store: MoneyStore): Promise<void> {
    const now = Date.now();
    const known = readable(store.known());
    if (known && now - known.at < MONEY_KEEP_MS) return;
    if (moneyAsking || now - moneyFailedAt < MONEY_RETRY_MS) return;
    moneyAsking = true;
    try {
        const coins = await service.legalMoney();
        const odd = Object.fromEntries(Object.entries(coins)
            .filter(([coin, money]) => money !== (kindByCode(coin) === 'fiat')));
        store.save({odd, at: now});
        moneyFailedAt = 0;
    } catch (e) {
        console.warn('could not load which Binance coins are money; going by their codes:', errorKind(e));
        moneyFailedAt = now;
    } finally {
        moneyAsking = false;
    }
}

export function resetLegalMoneyForTests() {
    visitAnswer = null;
    moneyFailedAt = 0;
    moneyAsking = false;
}

/** For tests: forget what was found out about LD names. */
export function resetEarnChecksForTests() {
    earnCoins.clear();
    earnCheckedAt.clear();
}

/** An LD name that neither the Flexible Simple Earn positions (loaded) nor the market list explain. */
export function earnUnclear(asset: string,
                            binanceCurrencies: { [index: string]: BinanceCurrencyResponse } | null,
                            flexibleEarn?: AssetDTO[]): boolean {
    if (asset.indexOf("LD") !== 0 || asset.length <= 2 || !flexibleEarn || !binanceCurrencies) return false;
    const coin = asset.slice(2);
    return !flexibleEarn.some(position => position.currency === coin)
        && !binanceCurrencies[asset] && !binanceCurrencies[coin];
}

/** "LDBTC": Binance's stand-in in the spot balances for BTC put into Flexible Simple Earn, not a
 *  coin of its own; the Flexible Simple Earn section shows that balance. `flexibleEarn` is that
 *  section as last loaded (undefined: not loaded yet).
 *  - the rest of the name is a coin held in Flexible Simple Earn: a stand-in;
 *  - a coin the market list has (LDO): a coin;
 *  - the rest is a coin the market list has (LDBTC, put in since the section was last loaded): a
 *    stand-in, the section shows it at its next refresh;
 *  - neither: a coin only once freshly loaded positions have shown it isn't in Earn (`knownCoins`);
 *    until then a stand-in (an earn-only coin, such as BFUSD, just put in).
 *  Before the section has loaded, a name the market list doesn't have counts as a stand-in. */
export function isEarnWrapper(asset: string,
                              binanceCurrencies: { [index: string]: BinanceCurrencyResponse } | null,
                              flexibleEarn?: AssetDTO[],
                              knownCoins: ReadonlySet<string> = new Set()): boolean {
    if (asset.indexOf("LD") !== 0 || asset.length <= 2) return false;
    if (!flexibleEarn) return !binanceCurrencies || !binanceCurrencies[asset];
    const coin = asset.slice(2);
    if (flexibleEarn.some(position => position.currency === coin)) return true;
    if (binanceCurrencies?.[asset]) return false;
    if (!binanceCurrencies || binanceCurrencies[coin]) return true;
    return !knownCoins.has(asset);
}

export class AccountInfo {
    constructor(
        public account?: SpotAccount,
        public marginIsolated?: AssetDTO[],
        public marginCross?: AssetDTO[],
        public futuresUsdM?: AssetDTO[],
        public futuresCoinM?: AssetDTO[],
        public funding?: AssetDTO[],
        public lockedStaking?: AssetDTO[],
        public lockedDeFiStaking?: AssetDTO[],
        public flexibleDefiStaking?: AssetDTO[],
        public liquidityFarming?: AssetDTO[], // DEPRECATED: kept for backwards compatibility but no longer populated
        public savingsFixed?: AssetDTO[],
        public savingsFlexible?: AssetDTO[],
    ) {
    }

    static assetsExist = (accountInfo: AccountInfo | null): boolean => {
        return !!(accountInfo && (accountInfo.account?.balances.length
            || accountInfo.marginIsolated?.length
            || accountInfo.marginCross?.length
            || accountInfo.futuresUsdM?.length
            || accountInfo.futuresCoinM?.length
            || accountInfo.funding?.length
            || accountInfo.lockedStaking?.length
            || accountInfo.lockedDeFiStaking?.length
            || accountInfo.flexibleDefiStaking?.length
            // || accountInfo.liquidityFarming?.length // DEPRECATED: no longer used
            || accountInfo.savingsFixed?.length
            || accountInfo.savingsFlexible?.length))
    }

    static getAllAssets = (accountInfo: AccountInfo | null): AssetDTO[] => {
        return accountInfo ? [...accountInfo.account?.balances || []]
                .concat(accountInfo.marginIsolated || [])
                .concat(accountInfo.marginCross || [])
                .concat(accountInfo.futuresUsdM || [])
                .concat(accountInfo.futuresCoinM || [])
                .concat(accountInfo.funding || [])
                .concat(accountInfo.lockedStaking || [])
                .concat(accountInfo.lockedDeFiStaking || [])
                .concat(accountInfo.flexibleDefiStaking || [])
                // .concat(accountInfo.liquidityFarming || []) // DEPRECATED: no longer used
                .concat(accountInfo.savingsFixed || [])
                .concat(accountInfo.savingsFlexible || [])
            : []
    }
}

export default binanceApiClient;
