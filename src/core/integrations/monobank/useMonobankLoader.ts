import {useEffect, useRef, useState} from "react";
import useInterval from "../../../core/utils/useInterval";
import useLatest from "../../utils/useLatest";
import monobankApiClient, {MONOBANK_UNREADABLE, MonobankUserInfo, UnreadMonobankItem} from "../../../core/integrations/monobank/monobankApiClient";
import ApiResponse from "../../../core/domain/ApiResponse";
import MonobankPublicDataResponse from "../../../core/integrations/monobank/MonobankPublicDataResponse";
import FiatCurrency from "../../../core/fiatCurrencies/FiatCurrency";
import MonobankCurrencyResponse from "../../../core/integrations/monobank/MonobankCurrencyResponse";
import StorageFactory from "../../domain/StorageFactory";
import MonobankUserDataStorage from "./MonobankUserDataStorage";
import MonobankUserData from "./MonobankUserData";
import AssetDTO from "../../domain/AssetDTO";
import type {Keys} from "../integrationKeys";
import {ConnectAnswer, refusalOf} from "../connecting";
import {sendableKeys} from "../sendable";
import {createDemoMonobankAssets} from "../../utils/DemoAssetsGenerator";
import {RefreshTracker, Settle, useRetry, useScopedRunner} from "../../refresh/useRefreshTracker";
import {dueForPoll, errorsUnder, FailKind, isUnder, planManual, stateOf} from "../../refresh/refreshState";
import {DEMO_REFRESH_MS} from "../../refresh/demo";
import {
    MONOBANK, MONOBANK_MIN_GAP_MS, MONOBANK_RATES, MONOBANK_RATES_INTERVAL_MS, MONOBANK_RETRY_DELAYS_MS,
    monobankItemScope, monobankLimits, monobankRatesLimits,
} from "../../refresh/scopeKeys";

const RATES_SCOPE = MONOBANK_RATES;
const USER_DATA_INTERVAL_MS = 5 * 60_000;

/** A rejected token won't pass by itself; anything else (network, rate limit) is retried. */
export function monobankFailKind(code: number | undefined): FailKind {
    return code === 401 || code === 403 ? 'fatal' : 'retry';
}

/** An account or jar that came but couldn't be read keeps the holding it had before, if it had one:
 *  its last known amount stays on the dashboard while it is retried. */
export function keepLastKnown(data: MonobankUserData, unread: UnreadMonobankItem[],
                              previous: MonobankUserData | null): MonobankUserData {
    if (!unread.length || !previous) return data;
    const ids = new Set(unread.map(u => u.id));
    const kept = (list: AssetDTO[] | undefined) => (list ?? []).filter(a => ids.has(a.id));
    return {...data, accounts: [...data.accounts, ...kept(previous.accounts)], jars: [...data.jars, ...kept(previous.jars)]};
}

const useMonobankLoader = (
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
    // when they last came on this visit (0: not yet)
    const [monobankRatesAt, setMonobankRatesAt] = useState(0);

    const ratesRunner = useScopedRunner(tracker, false);
    const loadMonobank = (manual = false) => ratesRunner([RATES_SCOPE], manual, async (_, settle) => {
        const response: ApiResponse<MonobankPublicDataResponse> = await monobankApiClient.fetchMonobankRatesAndCurrencies();
        if (response.success && response.result) {
            const result: MonobankPublicDataResponse = response.result;
            setMonobankRates(result.rates);
            setMonobankCurrencies(result.currencies);
            setMonobankRatesFresh(true);
            setMonobankRatesAt(Date.now());
            settle.ok(RATES_SCOPE);
        } else {
            console.warn('Error fetching rates from monobank:', response.error);
            settle.fail(RATES_SCOPE, response.error || 'Exchange rates did not load', 'retry');
        }
    });
    // (once, as it starts: see useLatest)
    const ratesNow = useLatest(loadMonobank);
    useEffect(() => { void ratesNow.current(); }, [ratesNow]);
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

    const userDataNow = useRef(monobankUserData);
    userDataNow.current = monobankUserData;

    /** The scopes of the accounts and jars that came unread before (see noteUnread). */
    const unreadScopes = () => Object.keys(tracker.current()).filter(k => k !== MONOBANK && isUnder(k, MONOBANK));
    const unreadMessage = (key: string) => stateOf(tracker.current(), key).error?.message || 'An account is being updated';

    /** What couldn't be read is retried quietly: the button spins as while loading, the tooltip
     *  names it. What reads again (or is gone) stops. `inRun`: the unread scopes this request was
     *  started with (settled through `settle`); a newly unread one counts as asked now, so its
     *  retry waits out Monobank's minute like the request did. */
    const noteUnread = (unread: UnreadMonobankItem[], manual: boolean, inRun: string[] = [], settle?: Settle) => {
        const names = new Map(unread.map(u => [monobankItemScope(u.id), `${u.name} is being updated`]));
        inRun.forEach(k => {
            const name = names.get(k);
            if (name) settle?.fail(k, name, 'retry', true);
            else settle?.skip(k);
        });
        tracker.forget(k => k !== MONOBANK && isUnder(k, MONOBANK) && !names.has(k));
        names.forEach((name, k) => {
            if (inRun.includes(k)) return;
            const ticket = tracker.begin([k], manual);
            tracker.fail(ticket, k, name, 'retry', true);
        });
    };

    // The last answer, for as long as Monobank gives no newer one: switched off and on again within that
    // minute, it would only refuse to answer.
    const lastAnswer = useRef<{ token: string, at: number, ticket: number, info: MonobankUserInfo } | null>(null);
    useEffect(() => { if (!loadingUserDataAllowed) lastAnswer.current = null; }, [loadingUserDataAllowed]);
    const answered = (token: string, ticket: number, info: MonobankUserInfo) => {
        lastAnswer.current = {token, at: Date.now(), ticket, info};
    };
    /** Monobank switched on: its answer to this token says whether it works. It is taken as the loader takes
     *  its own, and counts as the request of this minute (neither the poll nor a click asks again before
     *  Monobank allows it). */
    const connectMonobank = async ({token = ''}: Keys): Promise<ConnectAnswer> => {
        if (!sendableKeys(token)) return {refused: 'letters'};
        const ticket = tracker.ticket();
        const last = lastAnswer.current;
        if (last?.ticket !== ticket || Date.now() - last.at >= MONOBANK_MIN_GAP_MS) lastAnswer.current = null;
        let info = lastAnswer.current?.token === token ? lastAnswer.current.info : null;
        if (!info) {
            const response = await monobankApiClient.getUserInfo(token);
            if (!response.success || !response.result) {
                return {refused: response.code === 429 ? 'wait' : refusalOf(monobankFailKind(response.code))};
            }
            info = response.result;
            // (locked meanwhile: nothing of it is kept)
            if (tracker.ticket() === ticket) answered(token, ticket, info);
        }
        const {data, unread} = info;
        return {
            take: () => {
                setMonobankUserData(keepLastKnown(data, unread, userDataNow.current));
                tracker.forget(k => isUnder(k, MONOBANK));
                tracker.succeed(tracker.begin([MONOBANK], true), MONOBANK);
                noteUnread(unread, true);
            },
        };
    };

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
        // the accounts that came unread go with the request: it is their retry too, so they wait out
        // Monobank's minute with it and back off again when it fails
        return runner([MONOBANK, ...unreadScopes()], manual, async (keys, settle) => {
            const inRun = keys.filter(k => k !== MONOBANK);
            const skipAll = () => keys.forEach(k => settle.skip(k));
            // the token as it is when the request goes, not when it was queued
            const now = live.current;
            if (!now.configured || !now.allowed) {
                skipAll();
                return;
            }
            const response: ApiResponse<MonobankUserInfo> = await monobankApiClient.getUserInfo(now.token as string);
            if (!settle.live() || !live.current.configured || live.current.token !== now.token) {
                // the wallet was locked or replaced meanwhile, or Monobank switched off or given another
                // token: this answer must not land
                skipAll();
            } else if (response.success && response.result) {
                const {data, unread} = response.result;
                answered(now.token as string, tracker.ticket(), response.result);
                setMonobankUserData(keepLastKnown(data, unread, userDataNow.current));
                settle.ok(MONOBANK);
                noteUnread(unread, manual, inRun, settle);
            } else {
                console.warn('Error fetching user data from monobank:', response.error);
                const kind = monobankFailKind(response.code);
                // an answer that came but couldn't be read may read next time: retried as while loading
                settle.fail(MONOBANK, response.error || 'Accounts did not load', kind, response.error === MONOBANK_UNREADABLE);
                if (kind === 'retry') {
                    // still unread: each backs off from this failure, not from when it was last read
                    inRun.forEach(k => settle.fail(k, unreadMessage(k), 'retry', true));
                } else {
                    // a rejected token: nothing under it is retried either
                    noteUnread([], manual, inRun, settle);
                }
            }
        });
    };

    // a demo session gets one sample portfolio when it opens (see useBinanceLoader)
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
    const pollNow = useLatest(loadMonobankUserData);
    useEffect(() => { pollNow.current(); }, [pollNow]);
    // a failed request (or an account that couldn't be read) is left to its retry, which backs off:
    // the timed poll would ask on top of it
    useInterval(() => {
        if (!errorsUnder(tracker.current(), MONOBANK).some(e => e.kind === 'retry')) loadMonobankUserData();
    }, USER_DATA_INTERVAL_MS);
    useRetry(tracker, MONOBANK, () => void loadUserData(false), () => MONOBANK_MIN_GAP_MS, true,
        () => MONOBANK_RETRY_DELAYS_MS);

    useEffect(() => {
        if (!configured && !isDemoMode) tracker.forget(k => isUnder(k, MONOBANK));
    }, [configured, isDemoMode, tracker]);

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
        monobankRatesAt,
        monobankUserData,
        setMonobankUserData,
        connectMonobank,
        loadMonobankUserData,
        refreshMonobank,
        refreshMonobankRates,
    }
}

export default useMonobankLoader;
