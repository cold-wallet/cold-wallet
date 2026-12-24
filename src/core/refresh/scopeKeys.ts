// scopeKeys.ts — the refresh scope keys of each source and their rate limits (see refreshState.ts).
// Kept apart from the loaders so the UI and tests can use them without loading any integration.
import {BinanceSection, HEAVY_SECTIONS} from "../integrations/binance/binanceApiClient";
import {FRESH_MS} from "./refreshState";
import {COINGECKO_FAILURE_PAUSE_MS} from "../integrations/coingecko/gate";

/** after a failed request to CoinGecko, none goes for this long (see integrations/coingecko/gate) */
export {COINGECKO_FAILURE_PAUSE_MS};

export const BINANCE = 'binance';
export const binanceScope = (section: BinanceSection) => `${BINANCE}/${section}`;
export const binanceSectionOfScope = (key: string) => key.slice(BINANCE.length + 1) as BinanceSection;
const isHeavyScope = (key: string) => HEAVY_SECTIONS.includes(binanceSectionOfScope(key));
/** A manual refresh of a heavy (staking / Simple Earn) section is allowed once a minute. */
export const BINANCE_HEAVY_MANUAL_GAP_MS = 60_000;
export const binanceLimits = {
    freshMs: (key: string) => isHeavyScope(key) ? BINANCE_HEAVY_MANUAL_GAP_MS : FRESH_MS,
    minGapMs: (key: string) => isHeavyScope(key) ? BINANCE_HEAVY_MANUAL_GAP_MS : 0,
};

export const OKX = 'okx';
export const OKX_SPOT = `${OKX}/spot`;
export const OKX_SUB = `${OKX}/sub`;
/** where coins arrive and wait to be moved to trade */
export const OKX_FUNDING = `${OKX}/funding`;
/** Simple Earn, and on-chain earn: each changes slowly, read less often (see useOkxLoader) */
export const OKX_EARN = `${OKX}/earn`;
export const OKX_ONCHAIN = `${OKX}/onchain`;
export const okxCoinScope = (ccy: string) => `${OKX_SPOT}/${ccy}`;

export const MONOBANK = 'monobank';
// Monobank's personal API answers one request per 60 s (client-info): it is asked at most once a
// minute, a manual refresh included, and so are its public rates (below).
export const MONOBANK_MIN_GAP_MS = 60_000;
export const monobankLimits = {freshMs: () => MONOBANK_MIN_GAP_MS, minGapMs: () => MONOBANK_MIN_GAP_MS};
/** A Monobank account or jar that came but couldn't be read: retried with the rest (one request). */
export const monobankItemScope = (assetId: string) => `${MONOBANK}/${assetId}`;
// Monobank updates its public exchange rates once in 5 minutes, and blocks an address that asks too
// often: they are polled that often, and a click within that time is answered from them.
export const MONOBANK_RATES = 'prices/monobank';
export const MONOBANK_RATES_INTERVAL_MS = 5 * 60_000;
// A failed Monobank request (the rates or the accounts) is retried twice a minute apart, then every 5
// minutes, as often as each is polled: an address that keeps asking gets blocked.
export const MONOBANK_RETRY_DELAYS_MS = [MONOBANK_MIN_GAP_MS, MONOBANK_MIN_GAP_MS, 5 * 60_000];
export const monobankRatesLimits = {freshMs: () => MONOBANK_RATES_INTERVAL_MS, minGapMs: () => MONOBANK_MIN_GAP_MS};

export const METAMASK = 'metamask';
/** A wallet in the browser other than MetaMask, as a source on the dashboard: its key is this and the identifier
 *  the wallet gives itself ('wallet:io.rabby'). MetaMask keeps the key it has always had. */
export const WALLET_SOURCE = 'wallet:';
/** A wallet in the browser, as a source: MetaMask or another. */
export const isBrowserWallet = (key: string) => key === METAMASK || (key.startsWith(WALLET_SOURCE) && key.length > WALLET_SOURCE.length);
/** A MetaMask holding's refresh scope (one token on one chain for one address). */
export const metaMaskScope = (assetId: string) => `${METAMASK}/${assetId}`;

/** An address as a source: its key in the history (MetaMask's too, see historySource) and on the dashboard
 *  where MetaMask doesn't count it, and the scope its holdings' refresh scopes are under, always. */
export const ADDRESS_SOURCE = 'address:';
export const addressSourceKey = (address: string) => ADDRESS_SOURCE + address.toLowerCase();
export const isAddressSource = (key: string) => key.startsWith(ADDRESS_SOURCE) && !key.includes('/');
/** A holding read from an address's tokens: its refresh scope, under its address (addressSourceKey),
 *  whichever source counts it on the dashboard (the demo's samples: metaMaskScope). */
export const addressScope = (source: string, assetId: string) => `${source}/${assetId}`;
/** The refresh scope of a holding read from an address's tokens, MetaMask's or an address's own. */
export const isAddressScope = (key: string) =>
    key.startsWith(METAMASK + '/') || (key.startsWith(ADDRESS_SOURCE) && key.includes('/'));
/** The holding such a scope is of. */
export const assetIdOfAddressScope = (key: string) => key.slice(key.indexOf('/') + 1);

/** A Tron or TON address's holdings are all read in one answer (see useChainAddressLoader): one scope for them
 *  all, under the address, "address:<address>/chain <address>". */
export const chainScope = (address: string) => addressScope(addressSourceKey(address), 'chain ' + address);
export const isChainScope = (key: string) => isAddressScope(key) && assetIdOfAddressScope(key).startsWith('chain ');
/** The holdings of a Tron or TON address: "chain <SYMBOL> <network> <address>". */
export const isChainHolding = (assetId: string) => assetId.startsWith('chain ');

/** An exchange's refresh scope: the same key as its source on the dashboard. */
export const ccxtScope = (exchange: string) => `ccxt:${exchange}`;

/** CoinGecko's fiat exchange rates: they change slowly, and the keyless API has few requests to spare.
 *  Asked at most once a minute, a click included, and a click within 5 minutes is answered from them. */
export const COINGECKO_RATES = 'prices/coingecko-rates';
export const COINGECKO_RATES_INTERVAL_MS = 10 * 60_000;
/** After the rates' own failed requests in a row, the next one waits this long: each failure pauses every
 *  request to CoinGecko for a minute, the prices' too (see integrations/coingecko/gate), and the saved rates
 *  price fiat for 6 hours anyway (see fiatRateSource). */
export const COINGECKO_RATES_RETRY_DELAYS_MS = [60_000, 5 * 60_000, 10 * 60_000];
export const coinGeckoRatesLimits = {freshMs: () => 5 * 60_000, minGapMs: () => COINGECKO_FAILURE_PAUSE_MS};
