// useCoinGeckoRatesLoader — what each fiat currency is worth in USD, from CoinGecko (one request for all of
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

export default function useCoinGeckoRatesLoader(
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
    // A try while CoinGecko is asked to wait after a failed request (see gate) is held back: nothing is
    // recorded for it (it isn't sent, nor a failure, nor an attempt a click must wait a minute after), and
    // it goes once the pause is over (not as a click: nothing spins for it then).
    const afterPause = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => () => { if (afterPause.current) clearTimeout(afterPause.current); }, []);
    const heldBack = (): boolean => {
        const wait = coinGeckoPausedFor();
        if (!wait) return false;
        if (!afterPause.current) {
            afterPause.current = setTimeout(() => {
                afterPause.current = null;
                void loadRef.current();
            }, wait);
        }
        return true;
    };
    const load = (manual = false): Promise<void> => (heldBack() ? Promise.resolve() : runner([COINGECKO_RATES], manual, async (_, settle) => {
        // after the other requests to CoinGecko (see gate)
        if (!(await coinGeckoTurn())) {
            // a pause began while it waited its turn: held back as above (only its run is over)
            settle.skip(COINGECKO_RATES);
            heldBack();
            return;
        }
        const response = await apiClient.fetchFiatRates();
        if (!response.success) coinGeckoFailed();
        if (response.success && Object.keys(response.result || {}).length >= RATES_MIN) {
            setRates(response.result);
            setRatesAt(Date.now());
            setRatesFresh(true);
            settle.ok(COINGECKO_RATES);
        } else {
            // (an answer with hardly any currencies isn't saved over the rates we have)
            const error = response.success ? 'The exchange rates came back nearly empty' : response.error;
            console.warn('Error fetching exchange rates from coingecko:', error);
            settle.fail(COINGECKO_RATES, error || 'Exchange rates did not load', 'retry');
        }
    }));
    // (the latest, for a try held back: it goes after a later render)
    const loadRef = useRef(load);
    loadRef.current = load;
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
    // retried each minute, rates that keep failing would hold the prices back.
    useRetry(tracker, COINGECKO_RATES, () => void load(), () => 0, pollingActive,
        () => COINGECKO_RATES_RETRY_DELAYS_MS);

    /** Manual refresh: answered from rates loaded lately (CoinGecko updates them every few minutes). */
    const refreshCoinGeckoRates = () => {
        const plan = planManual(tracker.current(), [COINGECKO_RATES], Date.now(), coinGeckoRatesLimits);
        tracker.pulse(plan.fresh);
        return plan.fetch.length ? load(true) : Promise.resolve();
    };

    return {coinGeckoRates: rates, coinGeckoRatesAt: ratesAt, coinGeckoRatesFresh: ratesFresh, refreshCoinGeckoRates};
}
