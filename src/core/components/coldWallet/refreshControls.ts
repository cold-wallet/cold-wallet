// components/coldWallet/refreshControls.ts — the dashboard's refresh buttons: all of it, a source, a holding, and
// what each button shows while its source loads.
import AssetDTO, {isAddressAsset} from '../../domain/AssetDTO';
import type {RefreshControls} from '../Props';
import type {RefreshTracker} from '../../refresh/useRefreshTracker';
import {assetRefreshScope} from '../../refresh/scopes';
import {isAddressSource, METAMASK} from '../../refresh/scopeKeys';
import type BinanceLoader from '../../integrations/binance/BinanceLoader';
import type CcxtLoader from '../../integrations/ccxt/CcxtLoader';
import type CoinGeckoLoader from '../../integrations/coingecko/CoinGeckoLoader';
import type CoinGeckoRatesLoader from '../../integrations/coingecko/CoinGeckoRatesLoader';
import type MetaMaskLoader from '../../integrations/metamask/MetaMaskLoader';
import type ChainAddressLoader from '../../integrations/chains/ChainAddressLoader';
import type {KeyedSource} from './keyedSources';

export default function refreshControls({refreshTracker, wakeBalances, keyedSources, chains, ...s}:
    Pick<ReturnType<typeof BinanceLoader>, 'binanceUserData'>
    & Pick<ReturnType<typeof CcxtLoader>, 'refreshCcxt'>
    & Pick<ReturnType<typeof CoinGeckoLoader>, 'refreshCoinGeckoPrices' | 'coinListRetryAt'>
    & Pick<ReturnType<typeof CoinGeckoRatesLoader>, 'refreshCoinGeckoRates'>
    & Pick<ReturnType<typeof MetaMaskLoader>, 'refreshMetaMask' | 'refreshMetaMaskAsset' | 'metaMaskRefreshable'
        | 'metaMaskScan' | 'searchOfSource' | 'searchOfAddress' | 'awaitedSearchOf' | 'addressRead' | 'noteOf' | 'scopesOf'>
    & {
    refreshTracker: RefreshTracker,
    /** a refresh may load balances at once (see useMarketActive) */
    wakeBalances: () => void,
    /** Binance, OKX and Monobank (see keyedSources) */
    keyedSources: KeyedSource[],
    /** the wallet's Tron, TON, Bitcoin, Litecoin and Solana addresses */
    chains: ReturnType<typeof ChainAddressLoader>,
}): RefreshControls {
    const refreshPrices = () => Promise.all([
        ...keyedSources.map((source) => source.refreshPrices()), s.refreshCoinGeckoPrices(), s.refreshCoinGeckoRates(),
    ]);
    function refreshSource(sourceKey: string) {
        wakeBalances();
        const keyed = keyedSources.find((source) => source.key === sourceKey);
        if (keyed) void keyed.refresh();
        else if (chains.isChainSource(sourceKey)) void chains.refreshChains(sourceKey);
        else if (sourceKey === METAMASK || isAddressSource(sourceKey)) void s.refreshMetaMask(sourceKey);
        else if (sourceKey.startsWith('ccxt:')) void s.refreshCcxt([sourceKey.slice('ccxt:'.length)]);
    }
    function refreshAll() {
        wakeBalances();
        void refreshPrices();
        keyedSources.forEach((source) => void source.refresh());
        void s.refreshCcxt();
        void s.refreshMetaMask();
        void chains.refreshChains();
    }
    function refreshAsset(asset: AssetDTO) {
        wakeBalances();
        if (keyedSources.some((source) => source.refreshHolding(asset))) return;
        if (chains.isChainHolding(asset.id)) {
            void chains.refreshChainAsset(asset.id);
        } else if (isAddressAsset(asset)) {
            void s.refreshMetaMaskAsset(asset.id);
        }
    }
    return {
        store: refreshTracker,
        refreshAll,
        refreshSource,
        assetScope: (asset: AssetDTO) => assetRefreshScope(asset, s.binanceUserData, s.metaMaskRefreshable),
        refreshAsset,
        metaMaskScan: s.metaMaskScan,
        scanOf: (sourceKey: string) => (chains.isChainSource(sourceKey) ? null : s.searchOfSource(sourceKey)),
        scanOfAddress: (address: string) => (chains.isChainAddress(address) ? null : s.searchOfAddress(address)),
        awaitedScanOf: (sourceKey: string) => (chains.isChainSource(sourceKey) ? chains.chainAwaitedOf(sourceKey) : s.awaitedSearchOf(sourceKey)),
        tokenListRetryAt: s.coinListRetryAt,
        addressRead: (address: string) => (chains.isChainAddress(address) ? chains.chainAddressRead(address) : s.addressRead(address)),
        keyOfAddress: chains.chainKeyOf,
        addressNote: (address: string) => (chains.isChainAddress(address) ? chains.chainNoteOf(address) : s.noteOf(address)),
        scopesOf: (sourceKey: string) => (chains.isChainSource(sourceKey) ? chains.chainScopesOf(sourceKey)
            : sourceKey === METAMASK || isAddressSource(sourceKey) ? s.scopesOf(sourceKey) : undefined),
    };
}
