// history/historySources.ts — the integrations switched on, and how much is known of each one's balances.
import type {UserSettings} from "../domain/UserData";
import type {AccountInfo} from "../integrations/binance/binanceApiClient";
import {CORE_SECTIONS, HEAVY_SECTIONS} from "../integrations/binance/binanceApiClient";
import type {OkxAccount} from "../integrations/okx/okxApiClient";
import type MonobankUserData from "../integrations/monobank/MonobankUserData";
import type {CcxtAccountsData} from "../integrations/ccxt/CcxtLoader";
import {BINANCE, binanceScope, ccxtScope, METAMASK, MONOBANK, OKX, OKX_SPOT, OKX_SUB} from "../refresh/scopeKeys";
import type {RefreshStatus} from "../refresh/refreshState";
import {SourceState, sourceState} from "./snapshot";

export function historySources(s: {
    status: RefreshStatus;
    settings: UserSettings;
    binanceUserData: AccountInfo | null;
    okxUserData: OkxAccount | null;
    monobankUserData: MonobankUserData | null;
    ccxtUserData: CcxtAccountsData;
    /** null: switched off. `known`: all its tokens have been found; `searching`: that is going on */
    metaMask: { known: boolean, searching: boolean } | null;
}): SourceState[] {
    const {status, settings} = s;
    const sources: SourceState[] = [];
    // without its keys a source never loads (see the loaders): nothing to wait for
    const add = (source: SourceState, hasKeys = true) => { sources.push(hasKeys ? source : {...source, settled: true}); };
    if (settings.binanceIntegrationEnabled) {
        const saved = s.binanceUserData;
        add(sourceState(BINANCE, [...CORE_SECTIONS, ...HEAVY_SECTIONS].map((section) => ({
            scope: binanceScope(section),
            saved: !!saved && !!(section === 'spot' ? saved.account : saved[section]),
        })), status), !!settings.binanceIntegrationApiKey && !!settings.binanceIntegrationApiSecret);
    }
    if (settings.okxIntegrationEnabled) {
        const parts = [{scope: OKX_SPOT, saved: !!s.okxUserData?.spotAccountBalances}];
        if (settings.okxIntegrationSubAccountName) parts.push({scope: OKX_SUB, saved: !!s.okxUserData?.subAccountBalances});
        add(sourceState(OKX, parts, status), !!settings.okxIntegrationApiKey && !!settings.okxIntegrationApiSecret
            && !!settings.okxIntegrationPassPhrase);
    }
    if (settings.monobankIntegrationEnabled) {
        add(sourceState(MONOBANK, [{scope: MONOBANK, saved: !!s.monobankUserData}], status), !!settings.monobankIntegrationToken);
    }
    Object.entries(settings.integrations || {}).filter(([, i]) => i?.enabled).forEach(([exchange]) => {
        const scope = ccxtScope(exchange);
        add(sourceState(scope, [{scope, saved: !!s.ccxtUserData[exchange]}], status));
    });
    // its search starts over every half an hour: the balances stay meanwhile
    if (s.metaMask) add({key: METAMASK, known: s.metaMask.known, settled: s.metaMask.known || !s.metaMask.searching});
    return sources;
}
