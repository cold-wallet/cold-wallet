// scopes.ts — which refresh scope a holding belongs to, what each scope is called, and the rate
// limits the buttons respect. Only sources whose API can load part of an account get a per-holding
// button: Binance (a section), OKX (one coin of the trading account, or the sub-account) and
// MetaMask (one token). Monobank and the ccxt exchanges load everything in one request.
import AssetDTO, {isAddressAsset} from "../domain/AssetDTO";
import {AccountInfo, BINANCE_SECTION_LABELS, BinanceSection, binanceSectionOf} from "../integrations/binance/binanceApiClient";
import {okxAssetPart} from "../integrations/okx/okxApiClient";
import {exchangeAccounts} from "../integrations/ccxt/exchangeAccounts";
import {
    ADDRESS_SOURCE, addressScope, addressSourceKey, assetIdOfAddressScope, BINANCE, binanceLimits, binanceScope, chainScope, isChainHolding, isChainScope,
    isAddressScope, isAddressSource, METAMASK, metaMaskScope, MONOBANK, MONOBANK_MIN_GAP_MS,
    MONOBANK_RATES, MONOBANK_RETRY_DELAYS_MS,
    OKX, OKX_EARN, OKX_FUNDING, OKX_ONCHAIN, OKX_SPOT, OKX_SUB, okxCoinScope, COINGECKO_FAILURE_PAUSE_MS, COINGECKO_RATES,
} from "./scopeKeys";
import {isUnder, RETRY_DELAYS_MS} from "./refreshState";
import {shortAddress} from "../ui/visual";
import {CHAIN_NAMES, networkOfAddress, utxoNetworksOf} from "../integrations/chains/chainAddresses";
import {exchangeTitle} from "../integrations/ccxt/exchangeNames";

/** The scope an OKX holding's own refresh loads: its coin in the trading account, or its whole other account. */
export const okxPartScope = ({part, ccy}: { part: string, ccy: string }): string =>
    part === 'spot' ? okxCoinScope(ccy) : `${OKX}/${part}`;

/** The scope a holding's own refresh button loads (null: its source has no per-holding refresh). */
export function assetRefreshScope(asset: AssetDTO, binanceUserData: AccountInfo | null,
                                  metaMaskRefreshable: (assetId: string) => boolean = () => true): string | null {
    if (asset.isBinanceAsset) {
        const section = binanceSectionOf(binanceUserData, asset.id);
        return section ? binanceScope(section) : null;
    }
    if (asset.isOkxAsset) {
        const part = okxAssetPart(asset.id);
        if (!part) return null;
        return okxPartScope(part);
    }
    // (a Tron or TON address's are all read together: see chainScope)
    if (asset.address && isChainHolding(asset.id)) return chainScope(asset.address);
    if (!isAddressAsset(asset) || !metaMaskRefreshable(asset.id)) return null;
    // under its address, whichever source counts it (the demo's samples have none: MetaMask's)
    return asset.address ? addressScope(addressSourceKey(asset.address), asset.id) : metaMaskScope(asset.id);
}

/** At most one request per this many ms (0: no limit). */
export function refreshMinGap(key: string): number {
    if (isUnder(key, MONOBANK) || key === MONOBANK_RATES) return MONOBANK_MIN_GAP_MS;
    if (isUnder(key, BINANCE)) return binanceLimits.minGapMs(key);
    // CoinGecko pauses a minute after a failed request (its keyless API rate-limits hard)
    if (key === 'prices/coingecko' || key === COINGECKO_RATES) return COINGECKO_FAILURE_PAUSE_MS;
    return 0;
}

/** The back-off between retries of a failed request. */
export function refreshRetryDelays(key: string): number[] {
    return isUnder(key, MONOBANK) || key === MONOBANK_RATES ? MONOBANK_RETRY_DELAYS_MS : RETRY_DELAYS_MS;
}

const SOURCE_LABELS: Record<string, string> = {
    [BINANCE]: 'Binance', [OKX]: 'OKX', [MONOBANK]: 'Monobank', [METAMASK]: 'MetaMask', prices: 'Prices',
};

/** The source a scope belongs to, as the dashboard names it. */
export function sourceLabelOf(key: string): string {
    if (key.startsWith('ccxt:')) {
        return exchangeTitle(key.slice(5).split('/')[0]);
    }
    // an address's own: "0x1234…abcd" (a Tron one as it is written: its key is in lower case)
    if (isChainScope(key)) return shortAddress(assetIdOfAddressScope(key).slice('chain '.length));
    const source = key.split('/')[0];
    if (isAddressSource(source)) return shortAddress(source.slice(ADDRESS_SOURCE.length));
    return SOURCE_LABELS[key.split('/')[0]] || key;
}

const PRICE_LABELS: Record<string, string> = {
    'prices/binance': 'Binance prices',
    'prices/binance-markets': 'Binance market list',
    'prices/okx': 'OKX prices',
    'prices/okx-markets': 'OKX market list',
    'prices/monobank': 'Monobank exchange rates',
    'prices/coingecko': 'CoinGecko prices',
    'prices/coingecko-list': 'CoinGecko coin list',
    [COINGECKO_RATES]: 'CoinGecko exchange rates',
};

/** What a scope is called in a tooltip ("USDⓈ-M futures", "Sub-account", "BTC"). */
export function scopeLabel(key: string): string {
    if (PRICE_LABELS[key]) return PRICE_LABELS[key];
    if (key.startsWith(BINANCE + '/')) {
        return BINANCE_SECTION_LABELS[key.slice(BINANCE.length + 1) as BinanceSection] || key;
    }
    if (key === OKX_SPOT) return 'Trading account';
    if (key === OKX_SUB) return 'Sub-account';
    if (key === OKX_FUNDING) return 'Funding account';
    if (key === OKX_EARN) return 'Simple Earn';
    if (key === OKX_ONCHAIN) return 'On-chain earn';
    if (key.startsWith(OKX_SPOT + '/')) return key.slice(OKX_SPOT.length + 1);
    // an exchange's other account, as the exchange calls it: "Funding account", "USDC Futures account"
    if (key.startsWith('ccxt:') && key.includes('/')) {
        const [source, account] = key.split('/');
        const title = exchangeAccounts(source.slice(5)).find((a) => a.title.toLowerCase() === account)?.title
            ?? `${account.charAt(0).toUpperCase()}${account.slice(1)}`;
        return `${title} account`;
    }
    if (isChainScope(key)) {
        const address = assetIdOfAddressScope(key).slice('chain '.length);
        // (a wallet's key that may be Bitcoin's or Litecoin's is read on both: see readUtxo)
        const both = utxoNetworksOf(address);
        if (both.length > 1) return `${both.map(n => CHAIN_NAMES[n]).join(' and ')} balances`;
        const network = networkOfAddress(address);
        return network && network !== 'evm' ? `${CHAIN_NAMES[network]} balances` : sourceLabelOf(key);
    }
    if (isAddressScope(key)) {
        // "metamask <SYMBOL> <chain> <address>": chain names can have spaces ("BNB Smart Chain")
        const words = assetIdOfAddressScope(key).split(' ');
        const symbol = words[1];
        const chain = words.slice(2, -1).join(' ');
        return symbol && chain ? `${symbol} on ${chain}` : sourceLabelOf(key);
    }
    return sourceLabelOf(key);
}
