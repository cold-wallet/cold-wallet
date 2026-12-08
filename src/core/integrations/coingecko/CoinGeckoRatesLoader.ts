// CoinGeckoRatesLoader — what each fiat currency is worth in USD, from CoinGecko (one request for all of
// them). These rates price fiat holdings and show the total in another currency; Monobank's are the
// fallback for a currency CoinGecko has no rate for, and once these are old (see fiatRateSource).
import {useEffect, useRef, useState} from "react";
import useInterval from "../../utils/useInterval";
import StorageFactory from "../../domain/StorageFactory";
import apiClient, {FiatRates} from "./apiClient";
import {RefreshTracker, useRetry, useScopedRunner} from "../../refresh/useRefreshTracker";
import {dueForPoll, planManual, stateOf} from "../../refresh/refreshState";
import {COINGECKO_RATES, COINGECKO_RATES_INTERVAL_MS, COINGECKO_RATES_RETRY_DELAYS_MS, coinGeckoRatesLimits} from "../../refresh/scopeKeys";
import {coinGeckoFailed, coinGeckoPausedFor, coinGeckoTurn} from "./gate";

/** fewer currencies than this is a broken answer, not the rates (CoinGecko has some 80) */
const RATES_MIN = 10;

export default function CoinGeckoRatesLoader(
    storageFactory: StorageFactory,
    tracker: RefreshTracker,
    /** false while the wallet is locked: the regular polling waits (the load at start still runs) */
    pollingActive = true,
) {
    // saved for the next visit: they price fiat at once, and are refreshed
    const [rates, setRates] = storageFactory.createStorageNullable<FiatRates>("coinGeckoFiatRates");
    // when they came (0: not known, as for rates saved before this was kept)
    const [ratesAt, setRatesAt] = storageFactory.createStorage<number>("coinGeckoFiatRatesAt", () => 0);
    // the rates above may be the ones saved on an earlier visit; this says they were fetched now
    const [ratesFresh, setRatesFresh] = useState(false);

    const runner = useScopedRunner(tracker, false);
    // the last try didn't go: CoinGecko was asked to wait after another request's failure
    const waited = useRef(false);
    // the rates' own failed requests in a row (not the tries that waited)
    const failedInRow = useRef(0);
    const load = (manual = false) => runner([COINGECKO_RATES], manual, async (_, settle) => {
        // after the other requests to CoinGecko, not while it is asked to wait after a failure (see gate):
        // then it is retried once the pause is over
        waited.current = !(await coinGeckoTurn());
        if (waited.current) {
            settle.fail(COINGECKO_RATES, 'CoinGecko asked to wait a minute', 'retry');
            return;
        }
        const response = await apiClient.fetchFiatRates();
        if (!response.success) coinGeckoFailed();
        if (response.success && Object.keys(response.result || {}).length >= RATES_MIN) {
            failedInRow.current = 0;
            setRates(response.result);
            setRatesAt(Date.now());
            setRatesFresh(true);
            settle.ok(COINGECKO_RATES);
        } else {
            // (an answer with hardly any currencies isn't saved over the rates we have)
            failedInRow.current += 1;
            const error = response.success ? 'The exchange rates came back nearly empty' : response.error;
            console.warn('Error fetching exchange rates from coingecko:', error);
            settle.fail(COINGECKO_RATES, error || 'Exchange rates did not load', 'retry');
        }
    });
    useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
    const poll = () => {
        const s = stateOf(tracker.current(), COINGECKO_RATES);
        // a failed request is left to its retry (below), which backs off
        if (s.error?.kind === 'retry') return;
        if (dueForPoll(s, Date.now(), COINGECKO_RATES_INTERVAL_MS)) void load();
    };
    useInterval(poll, pollingActive ? COINGECKO_RATES_INTERVAL_MS : null);
    // back from the lock screen: catch up at once if a poll was missed meanwhile
    const pollingWas = useRef(pollingActive);
    useEffect(() => {
        if (pollingActive && !pollingWas.current) poll();
        pollingWas.current = pollingActive;
    }, [pollingActive]); // eslint-disable-line react-hooks/exhaustive-deps
    // A failed request is retried 1, 5, then 10 minutes after it failed (see COINGECKO_RATES_RETRY_DELAYS_MS):
    // retried each minute, rates that keep failing would hold the prices back. A try that waited for the pause
    // after another request's failure goes as soon as that is over (not a minute after the try, which may
    // fall in the next one).
    const retryDelay = () => COINGECKO_RATES_RETRY_DELAYS_MS[
        Math.min(Math.max(failedInRow.current, 1), COINGECKO_RATES_RETRY_DELAYS_MS.length) - 1];
    useRetry(tracker, COINGECKO_RATES, () => { if (!coinGeckoPausedFor()) void load(); },
        () => 0, pollingActive, () => [waited.current ? 0 : retryDelay()]);

    /** Manual refresh: answered from rates loaded lately (CoinGecko updates them every few minutes). */
    const refreshCoinGeckoRates = () => {
        const plan = planManual(tracker.current(), [COINGECKO_RATES], Date.now(), coinGeckoRatesLimits);
        tracker.pulse(plan.fresh);
        return plan.fetch.length ? load(true) : Promise.resolve();
    };

    return {coinGeckoRates: rates, coinGeckoRatesAt: ratesAt, coinGeckoRatesFresh: ratesFresh, refreshCoinGeckoRates};
}
