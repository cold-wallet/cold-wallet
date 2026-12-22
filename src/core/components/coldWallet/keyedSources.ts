// components/coldWallet/keyedSources.ts — the sources of balances with keys of their own that the app reads by itself
// (Binance, OKX, Monobank), in one list: what is done with each of them alike (switched on, keys changed, another
// wallet opened, a refresh) goes through it. The ccxt exchanges are read by one loader (useCcxtLoader), the addresses
// by theirs (useMetaMaskLoader, useChainAddressLoader).
import type AssetDTO from '../../domain/AssetDTO';
import type {Keys} from '../../integrations/integrationKeys';
import type {ConnectAnswer} from '../../integrations/connecting';
import {binanceSectionOf} from '../../integrations/binance/binanceApiClient';
import {okxAssetPart} from '../../integrations/okx/okxApiClient';
import {okxPartScope} from '../../refresh/scopes';
import type useBinanceLoader from '../../integrations/binance/useBinanceLoader';
import type useOkxLoader from '../../integrations/okx/useOkxLoader';
import type useMonobankLoader from '../../integrations/monobank/useMonobankLoader';

export interface KeyedSource {
    /** its name in the wallet's settings, and its key on the dashboard */
    key: 'binance' | 'okx' | 'monobank';
    /** switched on with these keys: whether they work (see useIntegrationSwitches) */
    connect: (keys: Keys) => Promise<ConnectAnswer>;
    /** what was read with the keys it had is forgotten (its keys changed, or another wallet took the place) */
    forget: () => void;
    /** its balances, fetched with the settings of the wallet that is open */
    load: () => void;
    /** its balances read again, by hand */
    refresh: () => Promise<void>;
    /** its prices or rates asked again, by hand */
    refreshPrices: () => Promise<unknown>;
    /** a holding of its own read again, by hand (the part of the account it was read from); false: `asset` isn't
     *  one of its holdings */
    refreshHolding: (asset: AssetDTO) => boolean;
}

export function binanceSource(b: ReturnType<typeof useBinanceLoader>): KeyedSource {
    return {
        key: 'binance',
        connect: b.connectBinance,
        forget: () => b.setBinanceUserData(null),
        load: b.loadBinanceUserData,
        refresh: () => b.refreshBinance(),
        refreshPrices: b.refreshBinancePrices,
        refreshHolding: (asset) => {
            if (!asset.isBinanceAsset) return false;
            const section = binanceSectionOf(b.binanceUserData, asset.id);
            if (section) void b.refreshBinance([section]);
            return true;
        },
    };
}

export function okxSource(o: ReturnType<typeof useOkxLoader>): KeyedSource {
    return {
        key: 'okx',
        connect: o.connectOkx,
        forget: () => o.setOkxUserData(null),
        load: o.loadOkxUserData,
        refresh: () => o.refreshOkx(),
        refreshPrices: o.refreshOkxPrices,
        refreshHolding: (asset) => {
            if (!asset.isOkxAsset) return false;
            const part = okxAssetPart(asset.id);
            if (part) void o.refreshOkx([okxPartScope(part)]);
            return true;
        },
    };
}

export function monobankSource(m: ReturnType<typeof useMonobankLoader>): KeyedSource {
    return {
        key: 'monobank',
        connect: m.connectMonobank,
        forget: () => m.setMonobankUserData(null),
        load: m.loadMonobankUserData,
        refresh: m.refreshMonobank,
        refreshPrices: m.refreshMonobankRates,
        // (its accounts and jars are read at once: no holding has a refresh of its own)
        refreshHolding: () => false,
    };
}
