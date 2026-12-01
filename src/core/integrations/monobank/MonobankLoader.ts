import {useEffect, useRef, useState} from "react";
import useInterval from "../../../core/utils/useInterval";
import monobankApiClient from "../../../core/integrations/monobank/monobankApiClient";
import ApiResponse from "../../../core/domain/ApiResponse";
import MonobankPublicDataResponse from "../../../core/integrations/monobank/MonobankPublicDataResponse";
import FiatCurrency from "../../../core/fiatCurrencies/FiatCurrency";
import MonobankCurrencyResponse from "../../../core/integrations/monobank/MonobankCurrencyResponse";
import StorageFactory from "../../domain/StorageFactory";
import MonobankUserDataStorage from "./MonobankUserDataStorage";
import MonobankUserData from "./MonobankUserData";
import {createDemoMonobankAssets} from "../../utils/DemoAssetsGenerator";
import {RefreshTracker, useRetry, useScopedRunner} from "../../refresh/useRefreshTracker";
import {dueForPoll, FailKind, planManual, stateOf} from "../../refresh/refreshState";
import {DEMO_REFRESH_MS} from "../../refresh/demo";
import {
    MONOBANK, MONOBANK_MIN_GAP_MS, MONOBANK_RATES, MONOBANK_RATES_INTERVAL_MS, MONOBANK_RETRY_DELAYS_MS,
    monobankLimits, monobankRatesLimits,
} from "../../refresh/scopeKeys";

const RATES_SCOPE = MONOBANK_RATES;
const USER_DATA_INTERVAL_MS = 5 * 60_000;

/** A rejected token won't pass by itself; anything else (network, rate limit) is retried. */
export function monobankFailKind(code: number | undefined): FailKind {
    return code === 401 || code === 403 ? 'fatal' : 'retry';
}

const MonobankLoader = (
    isDemoMode: boolean,
    loadingUserDataAllowed: boolean,
    storageFactory: StorageFactory,
    // Store for monobankUserData — in-memory during a demo session so injected demo assets
    // never persist. Rates/currencies stay on the (always-localStorage) storageFactory.
    userDataStorageFactory: StorageFactory,
    monobankIntegrationEnabled: boolean,
    monobankIntegrationToken: string | null,
    tracker: RefreshTracker,
    /** false while the wallet is locked: the regular polling waits (the load at start still runs) */
    pollingActive = true,
) => {

    const [
        monobankRates,
        setMonobankRates
    ] = storageFactory.createStorageNullable<MonobankCurrencyResponse[]>("monobankRates");

    const [
        monobankCurrencies,
        setMonobankCurrencies
    ] = storageFactory.createStorageNullable<{ [index: string]: FiatCurrency }>("monobankCurrencies");

    // the rates above may be the ones saved on an earlier visit; this says they were fetched now
    const [monobankRatesFresh, setMonobankRatesFresh] = useState(false);

    const ratesRunner = useScopedRunner(tracker, false);
    const loadMonobank = (manual = false) => ratesRunner([RATES_SCOPE], manual, async (_, settle) => {
        const response: ApiResponse<MonobankPublicDataResponse | any> = await monobankApiClient.fetchMonobankRatesAndCurrencies();
        if (response.success && response.result) {
            const result: MonobankPublicDataResponse = response.result;
            setMonobankRates(result.rates);
            setMonobankCurrencies(result.currencies);
            setMonobankRatesFresh(true);
            settle.ok(RATES_SCOPE);
        } else {
            console.warn('Error fetching rates from monobank:', response.error);
            settle.fail(RATES_SCOPE, response.error || 'Exchange rates did not load', 'retry');
        }
    });
    useEffect(() => { void loadMonobank(); }, []);
    const pollRates = () => {
        const s = stateOf(tracker.current(), RATES_SCOPE);
        // a failed request is left to its retry (below), which backs off: polling would ask on top of it
        if (s.error?.kind === 'retry') return;
        if (dueForPoll(s, Date.now(), MONOBANK_RATES_INTERVAL_MS)) void loadMonobank();
    };
    useInterval(pollRates, pollingActive ? MONOBANK_RATES_INTERVAL_MS : null);
    // back from the lock screen: catch up at once if a poll was missed meanwhile
    const pollingWas = useRef(pollingActive);
    useEffect(() => {
        if (pollingActive && !pollingWas.current) pollRates();
        pollingWas.current = pollingActive;
    }, [pollingActive]); // eslint-disable-line react-hooks/exhaustive-deps
    // (not while the wallet is locked either: the catch-up above takes over on unlocking)
    useRetry(tracker, RATES_SCOPE, () => void loadMonobank(), () => MONOBANK_MIN_GAP_MS, pollingActive,
        () => MONOBANK_RETRY_DELAYS_MS);

    /** Manual refresh of the exchange rates: answered from rates under 5 minutes old (Monobank has no
     *  newer ones), and at most once a minute, like every request. */
    const refreshMonobankRates = () => {
        const plan = planManual(tracker.current(), [RATES_SCOPE], Date.now(), monobankRatesLimits);
        tracker.pulse(plan.fresh);
        return plan.fetch.length ? loadMonobank(true) : Promise.resolve();
    };

    const [
        monobankUserData,
        setMonobankUserData
    ] = MonobankUserDataStorage(userDataStorageFactory)

    const configured = monobankIntegrationEnabled && !!monobankIntegrationToken;
    const runner = useScopedRunner(tracker, true);
    const live = useRef({configured, allowed: loadingUserDataAllowed, token: monobankIntegrationToken});
    live.current = {configured, allowed: loadingUserDataAllowed, token: monobankIntegrationToken};
    const demoData = () => new MonobankUserData(
        "clientId",
        "name",
        "null",
        "null",
        createDemoMonobankAssets(),
        [],
    );

    const loadUserData = (manual: boolean): Promise<void> => {
        if (isDemoMode) {
            // the demo holdings stay as they are: the button just shows a refresh
            return runner([MONOBANK], manual, async (_, settle) => {
                await new Promise(r => setTimeout(r, DEMO_REFRESH_MS));
                settle.ok(MONOBANK);
            });
        }
        if (!configured || !loadingUserDataAllowed) {
            return Promise.resolve();
        }
        return runner([MONOBANK], manual, async (_, settle) => {
            // the token as it is when the request goes, not when it was queued
            const now = live.current;
            if (!now.configured || !now.allowed) {
                settle.skip(MONOBANK);
                return;
            }
            const response: ApiResponse<MonobankUserData | any> = await monobankApiClient.getUserInfo(now.token as string);
            if (!settle.live()) {
                // the wallet was locked or replaced meanwhile: its accounts must not land
                settle.skip(MONOBANK);
            } else if (response.success && response.result) {
                setMonobankUserData(response.result);
                settle.ok(MONOBANK);
            } else {
                console.warn('Error fetching user data from monobank:', response.error);
                settle.fail(MONOBANK, response.error || 'Accounts did not load', monobankFailKind(response.code));
            }
        });
    };

    // a demo session gets one sample portfolio when it opens (see BinanceLoader)
    useEffect(() => {
        if (isDemoMode) setMonobankUserData(demoData());
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isDemoMode]);

    // polling every 5 minutes, never sooner than a minute after the previous request
    const loadMonobankUserData = () => {
        if (isDemoMode) return;
        const s = stateOf(tracker.current(), MONOBANK);
        if (!dueForPoll(s, Date.now(), USER_DATA_INTERVAL_MS)
            || Date.now() - s.lastAttemptAt < MONOBANK_MIN_GAP_MS) {
            return;
        }
        void loadUserData(false);
    };
    useEffect(loadMonobankUserData, []);
    // a failed request is left to its retry, which backs off: the timed poll would ask on top of it
    useInterval(() => {
        if (stateOf(tracker.current(), MONOBANK).error?.kind !== 'retry') loadMonobankUserData();
    }, USER_DATA_INTERVAL_MS);
    useRetry(tracker, MONOBANK, () => void loadUserData(false), () => MONOBANK_MIN_GAP_MS, true,
        () => MONOBANK_RETRY_DELAYS_MS);

    useEffect(() => {
        if (!configured && !isDemoMode) tracker.forget(k => k === MONOBANK);
    }, [configured, isDemoMode]);

    /** Manual refresh: answered from data under a minute old, otherwise loaded once the minute since
     *  the previous request has passed (the button waits until then). */
    const refreshMonobank = (): Promise<void> => {
        if (!isDemoMode && !configured) return Promise.resolve();
        const plan = planManual(tracker.current(), [MONOBANK], Date.now(), monobankLimits);
        tracker.pulse(plan.fresh);
        return plan.fetch.length ? loadUserData(true) : Promise.resolve();
    };

    return {
        monobankRates,
        monobankCurrencies,
        monobankRatesFresh,
        monobankUserData,
        setMonobankUserData,
        loadMonobankUserData,
        refreshMonobank,
        refreshMonobankRates,
    }
}

export default MonobankLoader;
