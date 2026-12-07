import ApiResponse from "../../domain/ApiResponse";
import Binance, {Account, Symbol, TradingType, TradingType_LT} from 'binance-api-node'
import BinanceApiService from "./BinanceApiService";
import reduceToObject from "../../utils/reduceToObject";
import BinanceCurrencyResponse from "./BinanceCurrencyResponse";
import AssetDTO, {AssetType} from "../../domain/AssetDTO";
import {exchangeAssetType} from "../../domain/currencyKind";
import {flushThrottleStats, runThrottled} from "./proxyThrottle";
import appClock from "../../utils/appClock";

// A user-data refresh is split into sections so the slow-changing, throttle-prone ones can be
// refreshed less often (see BinanceLoader). Each maps to one signed proxy call / AccountInfo field.
export type BinanceSection =
    'spot' | 'marginIsolated' | 'marginCross' | 'futuresUsdM' | 'futuresCoinM' | 'funding'
    | 'lockedDeFiStaking' | 'flexibleDefiStaking' | 'savingsFixed' | 'savingsFlexible';

// Core balances move with trades → refresh every cycle. Staking / simple-earn change slowly and
// are the endpoints that 429 most → refresh on a longer cadence.
export const CORE_SECTIONS: BinanceSection[] = ['spot', 'marginIsolated', 'marginCross', 'futuresUsdM', 'futuresCoinM', 'funding'];
export const HEAVY_SECTIONS: BinanceSection[] = ['lockedDeFiStaking', 'flexibleDefiStaking', 'savingsFixed', 'savingsFlexible'];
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

const binanceApiClient = {
    fetchBinancePrices: async (): Promise<ApiResponse<{ [p: string]: string } | any>> => {
        try {
            const prices = await Binance().prices();
            return ApiResponse.success(200, prices,)
        } catch (error: any) {
            console.warn('Error fetching prices from binance:', error.message || error);
            return ApiResponse.fail(
                error?.response?.status,
                error.message || error.response?.data?.errorDescription,
            )
        }
    },
    fetchBinanceCurrencies: async (): Promise<ApiResponse<{ [index: string]: BinanceCurrencyResponse } | any>> => {
        try {
            // without the permission sets of every pair: they are most of the reply (17 MB → 7 MB)
            // and nothing here reads them
            // (the library passes any query on; its typings only know `symbol`)
            const exchangeInfo = Binance().exchangeInfo as unknown as
                (q: { showPermissionSets: boolean }) => ReturnType<ReturnType<typeof Binance>['exchangeInfo']>;
            const response = await exchangeInfo({showPermissionSets: false});
            const binanceCurrenciesLoaded: {
                [index: string]: BinanceCurrencyResponse
            } = reduceToObject(response.symbols, (symbol: Symbol) => {
                return [
                    symbol.baseAsset, new BinanceCurrencyResponse(symbol.baseAsset, symbol.baseAssetPrecision,),
                    symbol.quoteAsset, new BinanceCurrencyResponse(symbol.quoteAsset, symbol.quoteAssetPrecision,)
                ]
            })
            return ApiResponse.success(200, binanceCurrenciesLoaded,)
        } catch (error: any) {
            console.warn('Error fetching currencies from binance:', error.message || error);
            return ApiResponse.fail(
                error?.response?.status,
                error.message || error.response?.data?.errorDescription,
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
        // lockedStaking is disabled (Binance removed the endpoint) — no proxy call, no section.
        accountInfo.lockedStaking = []
        // the Flexible Simple Earn positions were loaded during this refresh already (see 'spot')
        let flexibleLoaded = false;
        // DEPRECATED: liquidityFarming was removed as Binance discontinued bswap endpoints in January 2024
        // Replacement: Simple Earn products (savingsFixed and savingsFlexible) provide similar functionality
        const loaders: [BinanceSection, () => Promise<void>][] = [
            ['spot', async () => {
                const account: Account = await runThrottled(() => binanceApiService.accountInfo(), 'spot');
                const held = account.balances.filter(balance => +balance.free + +balance.locked);
                // An LD name that neither the Flexible Simple Earn positions as last loaded nor the
                // market list explain: money just put into Earn, or a coin of its own? The positions
                // are loaded now to tell, and until they tell, it isn't shown.
                const unclear = held.map(b => b.asset).filter(a => earnUnclear(a, binanceCurrencies, accountInfo.savingsFlexible)
                    && !earnCoins.has(a) && appClock.steady() - (earnCheckedAt.get(a) ?? 0) >= EARN_CHECK_GAP_MS);
                if (unclear.length) {
                    unclear.forEach(a => earnCheckedAt.set(a, appClock.steady()));
                    try {
                        accountInfo.savingsFlexible = await runThrottled(() => binanceApiService.savingsFlexible(), 'savingsFlexible');
                        flexibleLoaded = true;
                        unclear.filter(a => earnUnclear(a, binanceCurrencies, accountInfo.savingsFlexible)).forEach(a => earnCoins.add(a));
                    } catch (e) {
                        console.warn('could not load Flexible Simple Earn to tell an LD balance apart', e);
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
                accountInfo.marginIsolated = await runThrottled(() => binanceApiService.isolatedMarginAssets(), 'marginIsolated')
            }],
            ['marginCross', async () => {
                accountInfo.marginCross = await runThrottled(() => binanceApiService.crossMarginAssets(), 'marginCross')
            }],
            ['futuresUsdM', async () => {
                accountInfo.futuresUsdM = await runThrottled(() => binanceApiService.futuresBalancesUsdM(), 'futuresUsdM')
            }],
            ['futuresCoinM', async () => {
                accountInfo.futuresCoinM = await runThrottled(() => binanceApiService.futuresBalancesCoinM(), 'futuresCoinM')
            }],
            ['funding', async () => {
                accountInfo.funding = await runThrottled(() => binanceApiService.fundingAssets(), 'funding')
            }],
            ['lockedDeFiStaking', async () => {
                accountInfo.lockedDeFiStaking = await runThrottled(() => binanceApiService.lockedDeFiStaking(), 'lockedDeFiStaking')
            }],
            ['flexibleDefiStaking', async () => {
                accountInfo.flexibleDefiStaking = await runThrottled(() => binanceApiService.flexibleDefiStaking(), 'flexibleDefiStaking')
            }],
            ['savingsFixed', async () => {
                accountInfo.savingsFixed = await runThrottled(() => binanceApiService.savingsFixed(), 'savingsFixed')
            }],
            ['savingsFlexible', async () => {
                // loaded a moment ago for the spot balances: not asked for twice
                if (flexibleLoaded) return;
                accountInfo.savingsFlexible = await runThrottled(() => binanceApiService.savingsFlexible(), 'savingsFlexible')
            }],
        ];
        for (const [section, load] of loaders) {
            if (!sections.has(section)) continue;
            try {
                await load();
                onSection?.(section, {...accountInfo});
            } catch (e) {
                console.warn(`failed to load ${section} from binance`, e)
                onSection?.(section, {...accountInfo}, e);
            }
        }
        // After the balances, for the next refresh. Not waited for, so the loader's queue goes on at once;
        // its proxy call still takes its turn on the shared throttle chain (runThrottled) like any other,
        // and a throttled one delays the calls behind it as any throttled call does.
        void askMoney(binanceApiService, money);
        const stats = flushThrottleStats();
        if (stats.retries) console.warn(`binance refresh: ${stats.calls} proxy calls, ${stats.retries} throttle-retries`);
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
        return money === undefined ? exchangeAssetType(code) : money ? AssetType.fiat : AssetType.crypto;
    };
}

/** Asks Binance what its coins are when what is known is a day old (or there is nothing), not within an
 *  hour of a failed ask. A failure keeps what was known. */
async function askMoney(service: BinanceApiService, store: MoneyStore): Promise<void> {
    const now = appClock.steady();
    const known = readable(store.known());
    // (a date "in the future", from when the device's clock was ahead, counts as due)
    if (known && now >= known.at && now - known.at < MONEY_KEEP_MS) return;
    if (moneyAsking || now - moneyFailedAt < MONEY_RETRY_MS) return;
    moneyAsking = true;
    try {
        const coins = await runThrottled(() => service.legalMoney(), 'legalMoney');
        const odd = Object.fromEntries(Object.entries(coins)
            .filter(([coin, money]) => money !== (exchangeAssetType(coin) === AssetType.fiat)));
        store.save({odd, at: now});
        moneyFailedAt = 0;
    } catch (e) {
        console.warn('could not load which Binance coins are money; going by their codes', e);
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
