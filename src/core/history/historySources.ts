// history/historySources.ts — the integrations switched on, and how much is known of each one's balances.
import type {UserSettings} from "../domain/UserData";
import {CORE_SECTIONS, HEAVY_SECTIONS} from "../integrations/binance/binanceApiClient";
import {BINANCE, binanceScope, ccxtScope, METAMASK, MONOBANK, OKX, OKX_SPOT, OKX_SUB} from "../refresh/scopeKeys";
import type {RefreshStatus} from "../refresh/refreshState";
import {MetaMaskState, metaMaskState, SourceState, sourceState} from "./snapshot";

export function historySources({status, settings, metaMask, now}: {
    status: RefreshStatus;
    settings: UserSettings;
    /** null: switched off */
    metaMask: MetaMaskState | null;
    now: number;
}): SourceState[] {
    const sources: SourceState[] = [];
    const add = (key: string, scopes: string[]) => { sources.push(sourceState(key, scopes, status, now)); };
    // without its keys a source never loads (see the loaders): it isn't there yet
    if (settings.binanceIntegrationEnabled && settings.binanceIntegrationApiKey && settings.binanceIntegrationApiSecret) {
        add(BINANCE, [...CORE_SECTIONS, ...HEAVY_SECTIONS].map(binanceScope));
    }
    if (settings.okxIntegrationEnabled && settings.okxIntegrationApiKey && settings.okxIntegrationApiSecret
        && settings.okxIntegrationPassPhrase) {
        add(OKX, settings.okxIntegrationSubAccountName ? [OKX_SPOT, OKX_SUB] : [OKX_SPOT]);
    }
    if (settings.monobankIntegrationEnabled && settings.monobankIntegrationToken) add(MONOBANK, [MONOBANK]);
    Object.entries(settings.integrations || {}).filter(([, i]) => i?.enabled)
        .forEach(([exchange]) => add(ccxtScope(exchange), [ccxtScope(exchange)]));
    const found = metaMask && metaMaskState(METAMASK, metaMask, status, now);
    if (found) sources.push(found);
    return sources;
}
