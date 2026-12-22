// components/coldWallet/useViewSettings.ts — how the dashboard shows the wallet. The chart, the periods of the
// change, what the History view draws and the currency of the sums are the wallet's (in its backups too, see
// UserSettings); whether the amounts are hidden is this device's.
import type StorageFactory from '../../domain/StorageFactory';
import {type UserDataChange, type UserSettings, withSettings} from '../../domain/UserData';
import type {CurrencyPick} from '../../domain/currencyKind';
import {isChangePeriod} from '../../history/totalChange';
import {isHistoryKind} from '../../history/historySeries';
import {isShownCurrency, USD} from '../../ui/money';

/** `preferences`: this device's display preferences, kept in the browser, not in the wallet or its backup. */
export default function useViewSettings(preferences: StorageFactory, settings: UserSettings | undefined,
                                        changeUserData: (change: UserDataChange) => void) {
    // Representation-only privacy toggle: when on, all amounts/USD equivalents render as a
    // fixed mask. Persisted via the same storage abstraction as everything else (swappable
    // for native on mobile). Default off (amounts shown). Never touches userData/calculations.
    const [hideAmounts, setHideAmounts] = preferences.createStorage<boolean>("hideAmounts", () => false);
    const toggleHideAmounts = () => setHideAmounts((v) => !v);
    // How the dashboard shows the wallet: the wallet's (in its backups too, see UserSettings). Where the
    // wallet hasn't one yet, what this device kept before they moved there.
    const [deviceChartView] = preferences.createStorage<string>("chartView", () => 'pie');
    const [deviceChangePeriod] = preferences.createStorage<string>("changePeriod", () => '24h');
    const savedView = settings?.chartView ?? deviceChartView;
    // Allocation's chart: 'change' (the treemap colored by the change), 'tree' (the treemap), 'pie' (the donut)
    // or 'history' (the worth over time)
    const firstPageChartView = savedView === 'change' || savedView === 'tree' || savedView === 'history' ? savedView : 'pie';
    const savedPeriod = settings?.changePeriod ?? deviceChangePeriod;
    // the period the change of the total is shown for, and the change view's ('24h', '7d'…, see totalChange)
    const changePeriod = isChangePeriod(savedPeriod) ? savedPeriod : '24h';
    const savedAllocationPeriod = settings?.allocationPeriod;
    const allocationPeriod = isChangePeriod(savedAllocationPeriod) ? savedAllocationPeriod : '24h';
    const savedHistoryKind = settings?.historyKind;
    const historyKind = isHistoryKind(savedHistoryKind) ? savedHistoryKind : 'total';
    const setShownSetting = (key: 'chartView' | 'changePeriod' | 'allocationPeriod' | 'historyKind') => (value: string) => {
        changeUserData((now) => withSettings(now, {[key]: value}));
    };
    // the currency the sums are shown in: the wallet's (it goes into its backups too); one saved that
    // can't be shown any more is USD
    const savedTotalCurrency = settings?.totalCurrency;
    const totalCurrency = isShownCurrency(savedTotalCurrency) ? savedTotalCurrency : USD;
    const setTotalCurrency = (currency: CurrencyPick) =>
        changeUserData((now) => withSettings(now, {totalCurrency: currency}));
    return {
        hideAmounts, toggleHideAmounts,
        firstPageChartView, setFirstPageChartView: setShownSetting('chartView'),
        changePeriod, setChangePeriod: setShownSetting('changePeriod'),
        allocationPeriod, setAllocationPeriod: setShownSetting('allocationPeriod'),
        historyKind, setHistoryKind: setShownSetting('historyKind'),
        totalCurrency, setTotalCurrency,
    };
}
