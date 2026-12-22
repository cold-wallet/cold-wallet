// history/historySources.ts — the integrations switched on, and how much is known of each one's balances.
import type {UserSettings} from "../domain/UserData";
import {CORE_SECTIONS, HEAVY_SECTIONS} from "../integrations/binance/binanceApiClient";
import {BINANCE, binanceScope, ccxtScope, MONOBANK, OKX, OKX_EARN, OKX_FUNDING, OKX_ONCHAIN, OKX_SPOT, OKX_SUB} from "../refresh/scopeKeys";
import type {RefreshStatus} from "../refresh/refreshState";
import type {AccountInfo} from "../integrations/binance/binanceApiClient";
import type {OkxAccount} from "../integrations/okx/okxApiClient";
import type AssetDTO from "../domain/AssetDTO";
import type {CcxtAccountsData} from "../integrations/ccxt/useCcxtLoader";
import {accountScope, accountScopes, holdingAccount} from "../integrations/ccxt/exchangeAccounts";
import {MetaMaskState, metaMaskState, SourceState, sourceState} from "./snapshot";

/** Balances of this refresh scope are on the dashboard (an exchange's section or sub-account). */
export function scopeHolds(scope: string, binance: AccountInfo | null | undefined, okx: OkxAccount | null | undefined,
                           ccxt: CcxtAccountsData = {}): boolean {
    const any = (list: AssetDTO[] | undefined) => !!list?.length;
    if (scope === OKX_SPOT) return any(okx?.spotAccountBalances);
    if (scope === OKX_SUB) return any(okx?.subAccountBalances);
    if (scope === OKX_FUNDING) return any(okx?.fundingBalances);
    if (scope === OKX_EARN) return any(okx?.earnBalances);
    if (scope === OKX_ONCHAIN) return any(okx?.onchainBalances);
    if (scope.startsWith('ccxt:')) {
        return Object.entries(ccxt).some(([exchange, assets]) => assets.some((a) => {
            const title = holdingAccount(exchange, a);
            return !!title && accountScope(exchange, title) === scope;
        }));
    }
    if (!scope.startsWith(BINANCE + '/')) return false;
    const section = scope.slice(BINANCE.length + 1);
    if (section === 'spot') return any(binance?.account?.balances);
    const list = (binance as unknown as Record<string, AssetDTO[] | undefined> | null | undefined)?.[section];
    return Array.isArray(list) && any(list);
}

export function historySources({status, settings, addresses = [], now, holds}: {
    status: RefreshStatus;
    settings: UserSettings;
    /** each address, as a source of its own (MetaMask's too: see historySource), and whether its balances
     *  are all there are (see useMetaMaskLoader) */
    addresses?: { key: string; state: MetaMaskState }[];
    now: number;
    /** balances of that scope are on the dashboard (see scopeHolds) */
    holds?: (scope: string) => boolean;
}): SourceState[] {
    const sources: SourceState[] = [];
    const add = (key: string, scopes: string[]) => { sources.push(sourceState(key, scopes, status, now, holds)); };
    // without its keys a source never loads (see the loaders): it isn't there yet
    if (settings.binanceIntegrationEnabled && settings.binanceIntegrationApiKey && settings.binanceIntegrationApiSecret) {
        add(BINANCE, [...CORE_SECTIONS, ...HEAVY_SECTIONS].map(binanceScope));
    }
    if (settings.okxIntegrationEnabled && settings.okxIntegrationApiKey && settings.okxIntegrationApiSecret
        && settings.okxIntegrationPassPhrase) {
        add(OKX, [OKX_SPOT, ...(settings.okxIntegrationSubAccountName ? [OKX_SUB] : []), OKX_FUNDING, OKX_EARN, OKX_ONCHAIN]);
    }
    if (settings.monobankIntegrationEnabled && settings.monobankIntegrationToken) add(MONOBANK, [MONOBANK]);
    Object.entries(settings.integrations || {}).filter(([, i]) => i?.enabled)
        .forEach(([exchange]) => add(ccxtScope(exchange), [ccxtScope(exchange), ...accountScopes(exchange)]));
    addresses.forEach(({key, state}) => {
        const found = metaMaskState(key, state, status, now);
        if (found) sources.push(found);
    });
    return sources;
}
