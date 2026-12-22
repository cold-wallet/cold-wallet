import {useCallback, useEffect, useRef, useState} from "react";
import {useAnsweredAtStart} from "../answeredAtStart";
import {marketsDemand, marketsStale, MARKETS_MIN_GAP_MS, plausibleMarkets} from "../marketList";
import okxApiClient, {CLOCK_OKX_CODES, OkxAccount, OkxCredentials, okxRefused, withOkxSpotCurrency} from "./okxApiClient";
import {RefreshTracker, useRetry, useScopedRunner} from "../../refresh/useRefreshTracker";
import {dueForPoll, FailKind, planManual, stateOf, unanswered} from "../../refresh/refreshState";
import {DEMO_REFRESH_MS} from "../../refresh/demo";
import {OKX, OKX_EARN, OKX_FUNDING, OKX_ONCHAIN, OKX_SPOT, OKX_SUB} from "../../refresh/scopeKeys";
import useInterval from "../../../core/utils/useInterval";
import useLatest from "../../utils/useLatest";
import ApiResponse from "../../../core/domain/ApiResponse";
import StorageFactory from "../../domain/StorageFactory";
import OkxCurrencyResponse from "./OkxCurrencyResponse";
import type {Keys} from "../integrationKeys";
import {ConnectAnswer, refusalOf} from "../connecting";
import {sendableKeys} from "../sendable";
import {createDemoOkxAssets} from "../../utils/DemoAssetsGenerator";
import type AssetDTO from "../../domain/AssetDTO";
import {errorKind} from "../../utils/errorKind";

type OkxCurrencies = { [index: string]: OkxCurrencyResponse } | null;

const PRICES_SCOPE = 'prices/okx';
const PAIRS_SCOPE = 'prices/okx-markets';
const USER_DATA_INTERVAL_MS = 60_000;
/** Earn changes slowly: read every 5 minutes (as Binance's earn), at once on a manual refresh */
const EARN_INTERVAL_MS = 5 * 60_000;
const SLOW_PARTS = [OKX_EARN, OKX_ONCHAIN];

/** Each of OKX's accounts read whole: where its balances are kept, and how they are asked. */
const ACCOUNTS: Record<string, [keyof OkxAccount, (c: OkxCredentials, m: OkxCurrencies, sub: string) => Promise<AssetDTO[]>]> = {
    [OKX_SPOT]: ['spotAccountBalances', (c, m) => okxApiClient.fetchSpotBalances(c, m)],
    [OKX_SUB]: ['subAccountBalances', (c, m, sub) => okxApiClient.fetchSubAccountBalances(c, sub, m)],
    [OKX_FUNDING]: ['fundingBalances', (c, m) => okxApiClient.fetchFundingBalances(c, m)],
    [OKX_EARN]: ['earnBalances', (c, m) => okxApiClient.fetchEarnBalances(c, m)],
    [OKX_ONCHAIN]: ['onchainBalances', (c, m) => okxApiClient.fetchOnchainBalances(c, m)],
};
const PRICES_INTERVAL_MS = 15_000;

const clockOff = (e: unknown) => CLOCK_OKX_CODES.includes(String((e as { code?: unknown } | null)?.code));

/** Retry or give up. Network errors and throttling are retried. Any other error on the trading
 *  account means the keys don't work; on another account or a single coin, that it isn't there (or these keys
 *  may not read it). */
export function okxFailKind(scope: string, e: unknown): FailKind {
    if (!okxRefused(e)) return 'retry';
    return scope === OKX_SPOT ? 'fatal' : 'unavailable';
}
const sameCredentials = (a: OkxCredentials, b: OkxCredentials) =>
    a.apiKey === b.apiKey && a.apiSecret === b.apiSecret && a.apiPass === b.apiPass;
const message = (e: unknown) => (e as { msg?: string, message?: string } | null)?.msg || (e as { message?: string } | null)?.message || String(e);

const useOkxLoader = (
    isDemoMode: boolean,
    loadingUserDataAllowed: boolean,
    storageFactory: StorageFactory,
    // Store for okxUserData — in-memory during a demo session so injected demo assets never
    // persist. Prices/currencies stay on the (always-localStorage) storageFactory.
    userDataStorageFactory: StorageFactory,
    okxIntegrationEnabled: boolean,
    okxIntegrationApiKey: string | null,
    okxIntegrationApiSecret: string | null,
    okxIntegrationPassPhrase: string | null,
    okxIntegrationSubAccountName: string | null,
    tracker: RefreshTracker,
    /** false while the wallet is locked: the regular polling waits (the load at start still runs) */
    pollingActive = true,
) => {
    const [
        okxPrices,
        setOkxPrices
    ] = storageFactory.createStorageNullable<{ [p: string]: string }>("okxPrices");

    const [okxPricesLoaded, setOkxPricesLoaded] = useState(false);
    // nothing more to wait for at start: its prices came, or failed twice in a row (see answeredAtStart)
    const pricesAtStart = useAnsweredAtStart();
    const pricesRunner = useScopedRunner(tracker, false);
    const loadOkxPrices = (manual = false) => pricesRunner([PRICES_SCOPE], manual, async (_, settle) => {
        const response: ApiResponse<{ [p: string]: string }> = await okxApiClient.fetchPrices();
        if (response.success) {
            setOkxPrices(response.result);
            setOkxPricesLoaded(true);
            pricesAtStart.ok();
            settle.ok(PRICES_SCOPE);
        } else {
            console.warn('Error fetching prices from okx:', response);
            settle.fail(PRICES_SCOPE, response.error || 'Prices did not load', 'retry');
            pricesAtStart.failed();
        }
    });
    // (once, as it starts: see useLatest)
    const pricesNow = useLatest(loadOkxPrices);
    useEffect(() => { void pricesNow.current(); }, [pricesNow]);
    const pollPrices = () => {
        checkMarkets();
        // (not while its prices fail: their retry asks, less and less often; where the exchange turns the
        // device's address away, once a minute)
        const prices = stateOf(tracker.current(), PRICES_SCOPE);
        if (!prices.error && dueForPoll(prices, Date.now(), PRICES_INTERVAL_MS)) void loadOkxPrices();
    };
    useInterval(pollPrices, pollingActive ? PRICES_INTERVAL_MS : null);
    // back from the lock screen: catch up at once if a poll was missed meanwhile
    const pollingWas = useRef(pollingActive);
    useEffect(() => {
        if (pollingActive && !pollingWas.current) pollPrices();
        pollingWas.current = pollingActive;
    }, [pollingActive]); // eslint-disable-line react-hooks/exhaustive-deps

    const [
        okxCurrencies,
        setOkxCurrencies
    ] = storageFactory.createStorageNullable<{ [index: string]: OkxCurrencyResponse }>("okxCurrencies");

    // The market list (see marketList): kept, so a saved one counts as loaded at start; loaded again
    // when it is a day old (checked on unlocking and with every price poll) or when a held coin is
    // missing from it. With none saved it loads at once.
    const [
        okxCurrenciesFetchedAt,
        setOkxCurrenciesFetchedAt
    ] = storageFactory.createStorage<number>("okxCurrenciesFetchedAt", () => 0);
    // held coins the list was found not to have although fresh (delisted, left in a wallet): the wallet's
    // own, kept with its balances
    const [
        okxUnlisted,
        setOkxUnlisted
    ] = userDataStorageFactory.createStorage<string[]>("okxUnlisted", () => []);
    const [okxCurrenciesLoaded, setOkxCurrenciesLoaded] = useState(() => !!okxCurrencies);
    const listAtStart = useAnsweredAtStart(!!okxCurrencies);
    const marketsTriedAt = useRef(0);
    const loadOkxCurrencies = (manual = false) => {
        marketsTriedAt.current = Date.now();
        return pricesRunner([PAIRS_SCOPE], manual, async (_, settle) => {
            const response: ApiResponse<{ [index: string]: OkxCurrencyResponse }> = await okxApiClient.fetchCurrencies();
            if (response.success && plausibleMarkets(response.result)) {
                setOkxCurrencies(response.result);
                setOkxCurrenciesFetchedAt(Date.now());
                setOkxUnlisted([]);
                setOkxCurrenciesLoaded(true);
                listAtStart.ok();
                settle.ok(PAIRS_SCOPE);
            } else {
                // a reply with hardly any coins isn't saved over the list we have
                const error = response.success ? 'The market list came back nearly empty' : response.error;
                console.warn('Error fetching currencies from okx:', error);
                settle.fail(PAIRS_SCOPE, error || 'Markets did not load', 'retry');
                listAtStart.failed();
            }
        });
    };
    /** a day-old list (or one saved "in the future") is loaded again; after a failed try, not
     *  before an hour has passed (the retries of that try go on meanwhile) */
    const checkMarkets = () => {
        if (!okxCurrencies || !marketsStale(okxCurrenciesFetchedAt, Date.now())) return;
        if (Date.now() - marketsTriedAt.current < MARKETS_MIN_GAP_MS) return;
        if (stateOf(tracker.current(), PAIRS_SCOPE).running) return;
        void loadOkxCurrencies();
    };
    const marketsNow = useLatest(() => { if (!okxCurrencies) void loadOkxCurrencies(); });
    useEffect(() => { marketsNow.current(); }, [marketsNow]);
    useEffect(() => { if (pollingActive) checkMarkets(); }, [pollingActive]); // eslint-disable-line react-hooks/exhaustive-deps
    useRetry(tracker, PRICES_SCOPE, () => void loadOkxPrices());
    useRetry(tracker, PAIRS_SCOPE, () => void loadOkxCurrencies());

    /** Manual refresh of OKX's prices (and its market list, if it never loaded or is a day old). */
    const refreshOkxPrices = () => {
        const keys = okxCurrenciesLoaded && !marketsStale(okxCurrenciesFetchedAt, Date.now()) ? [PRICES_SCOPE] : [PRICES_SCOPE, PAIRS_SCOPE];
        const plan = planManual(tracker.current(), keys, Date.now());
        tracker.pulse(plan.fresh);
        return Promise.all(plan.fetch.map(k => k === PAIRS_SCOPE ? loadOkxCurrencies(true) : loadOkxPrices(true)))
            .then(() => undefined);
    };

    const [
        okxUserData,
        setOkxUserData
    ] = userDataStorageFactory.createStorageNullable<OkxAccount>("okxUserData");

    // A held coin the market list doesn't have: a listing newer than the list (load it again), or a
    // coin it no longer lists (remembered, so it doesn't cost a download on every visit).
    useEffect(() => {
        // not for a demo's sample balances: they say nothing about this device's wallet
        if (isDemoMode || !pollingActive || !okxCurrencies || !okxUserData) return;
        const held = OkxAccount.getAllAssets(okxUserData).map((a) => a.currency);
        const demand = marketsDemand(held, okxCurrencies, okxUnlisted, okxCurrenciesFetchedAt, Date.now());
        if (demand === 'load') {
            if (Date.now() - marketsTriedAt.current >= MARKETS_MIN_GAP_MS && !stateOf(tracker.current(), PAIRS_SCOPE).running) {
                void loadOkxCurrencies();
            }
        } else if (demand) {
            setOkxUnlisted((u) => [...u, ...demand]);
        }
    }, [pollingActive, okxUserData, okxCurrencies, okxUnlisted, okxCurrenciesFetchedAt]); // eslint-disable-line react-hooks/exhaustive-deps

    // the latest balances, also between a set and the render that shows it
    const latest = useRef(okxUserData);
    latest.current = okxUserData;
    const store = (account: OkxAccount) => {
        latest.current = account;
        setOkxUserData(account);
    };

    const configured = okxIntegrationEnabled && !!okxIntegrationApiKey && !!okxIntegrationApiSecret
        && !!okxIntegrationPassPhrase;
    const runner = useScopedRunner(tracker, true);
    const parts = () => Object.keys(ACCOUNTS).filter(k => k !== OKX_SUB || okxIntegrationSubAccountName);
    // what a queued load sends with: the settings as they are when it runs, not when it was queued
    const settingsNow = {
        configured, allowed: loadingUserDataAllowed, okxCurrencies, sub: okxIntegrationSubAccountName,
        credentials: {
            apiKey: okxIntegrationApiKey as string,
            apiSecret: okxIntegrationApiSecret as string,
            apiPass: okxIntegrationPassPhrase as string,
        },
    };
    const live = useRef(settingsNow);
    live.current = settingsNow;

    const forgetAll = useCallback(() => tracker.forget(k => k === OKX || k.startsWith(OKX + '/')), [tracker]);

    /** Load these scopes (the trading account, the sub-account, funding, earn, single coins), one after another. */
    const loadScopes = (keys: string[], manual: boolean): Promise<void> => {
        if (isDemoMode) {
            // the demo holdings stay as they are: the buttons just show a refresh
            return runner(keys, manual, async (todo, settle) => {
                await new Promise(r => setTimeout(r, DEMO_REFRESH_MS));
                todo.forEach(settle.ok);
            });
        }
        if (!configured || !okxCurrencies || !loadingUserDataAllowed || !keys.length) {
            return Promise.resolve();
        }
        return runner(keys, manual, async (todo, settle) => {
            const {configured: on, allowed, okxCurrencies, sub, credentials} = live.current;
            if (!on || !allowed || !okxCurrencies) {
                todo.forEach(settle.skip);
                return;
            }
            const asWhenSent = () => live.current.configured && live.current.sub === sub
                && sameCredentials(live.current.credentials, credentials);
            const failed = new Map<string, unknown>();
            for (const key of todo) {
                try {
                    if (!asWhenSent()) { settle.skip(key); continue; }
                    if (key === OKX_SUB && !sub) { settle.skip(key); continue; }
                    const account = ACCOUNTS[key];
                    const ccy = account ? undefined : key.slice(OKX_SPOT.length + 1);
                    const balances = account
                        ? await account[1](credentials, okxCurrencies, sub as string)
                        : await okxApiClient.fetchSpotBalances(credentials, okxCurrencies, ccy);
                    // the wallet was locked or replaced meanwhile, or OKX switched off (and maybe given
                    // other keys): its balances must not land
                    if (!settle.live() || !asWhenSent()) { settle.skip(key); continue; }
                    if (account) store({...(latest.current || new OkxAccount()), [account[0]]: balances});
                    else store(withOkxSpotCurrency(latest.current, ccy as string, balances));
                    settle.ok(key);
                } catch (e) {
                    failed.set(key, e);
                }
            }
            // told once both accounts have answered: what one gives says what the other's failure means
            const gives = (key: string) => {
                const s = stateOf(tracker.current(), key);
                return !failed.has(key) && !s.error && s.lastSuccessAt > 0;
            };
            failed.forEach((e, key) => {
                // (it would be said of one that is off, or of its new keys)
                if (!settle.live() || !asWhenSent()) { settle.skip(key); return; }
                console.warn(`failed to load ${key} from OKX:`, errorKind(e));
                const kind = okxFailKind(key, e);
                const onlySub = key === OKX_SPOT && kind === 'fatal' && !!sub && gives(OKX_SUB);
                const noSub = key === OKX_SUB && kind === 'unavailable' && gives(OKX_SPOT);
                settle.fail(key, message(e), kind, onlySub,
                    clockOff(e) ? 'clock' : onlySub ? 'only-sub' : noSub ? 'no-sub' : undefined);
            });
        });
    };

    /** OKX switched on: the trading account, asked with these keys, says whether they work (with a sub-account
     *  named, either of the two is enough). The other loads once it is on (see below). */
    const connectOkx = async ({key = '', secret = '', pass = '', sub = ''}: Keys): Promise<ConnectAnswer> => {
        if (!sendableKeys(key, pass)) return {refused: 'letters'}; // (the secret only signs)
        const credentials = {apiKey: key, apiSecret: secret, apiPass: pass};
        const markets = live.current.okxCurrencies;
        const answered = (scope: string, part: Partial<OkxAccount>): ConnectAnswer => ({
            take: () => {
                store({...(latest.current || new OkxAccount()), ...part});
                forgetAll();
                tracker.succeed(tracker.begin([scope], true), scope);
            },
        });
        try {
            return answered(OKX_SPOT, {spotAccountBalances: await okxApiClient.fetchSpotBalances(credentials, markets)});
        } catch (e) {
            const kind = okxFailKind(OKX_SPOT, e);
            console.warn('could not connect OKX:', errorKind(e));
            if (clockOff(e)) return {refused: 'clock'};
            if (!sub || kind === 'retry') return {refused: refusalOf(kind)};
            try {
                return answered(OKX_SUB, {subAccountBalances: await okxApiClient.fetchSubAccountBalances(credentials, sub, markets)});
            } catch {
                return {refused: refusalOf(kind)};
            }
        }
    };

    // a demo session gets one sample portfolio when it opens (see useBinanceLoader)
    useEffect(() => {
        if (isDemoMode) store(new OkxAccount(createDemoOkxAssets()));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isDemoMode]);

    // polling every minute, earn every 5; parts that loaded meanwhile (a manual refresh) wait for the next tick
    const dueParts = () => {
        const now = Date.now();
        const status = tracker.current();
        return parts().filter(k => dueForPoll(stateOf(status, k), now, SLOW_PARTS.includes(k) ? EARN_INTERVAL_MS : USER_DATA_INTERVAL_MS));
    };
    const loadOkxUserData = () => {
        if (isDemoMode) return;
        void loadScopes(dueParts(), false);
    };
    const userDataNow = useLatest(loadOkxUserData);
    useEffect(() => { userDataNow.current(); }, [userDataNow]);
    const marketsHere = !!okxCurrencies;
    useEffect(() => { if (marketsHere) userDataNow.current(); }, [marketsHere, userDataNow]);
    useInterval(loadOkxUserData, USER_DATA_INTERVAL_MS);
    // just switched on: what connecting didn't ask for (see useBinanceLoader)
    const loadMissing = () => loadScopes(parts().filter(k => unanswered(stateOf(tracker.current(), k))), false);
    const missing = useRef(loadMissing);
    missing.current = loadMissing;
    useEffect(() => {
        if (!configured || isDemoMode) return;
        void loadMissing().then(() => missing.current());
    }, [configured]); // eslint-disable-line react-hooks/exhaustive-deps
    useRetry(tracker, OKX, keys => void loadScopes(keys, false));

    useEffect(() => {
        if (!configured && !isDemoMode) forgetAll();
    }, [configured, isDemoMode, forgetAll]);
    useEffect(() => {
        if (!okxIntegrationSubAccountName) tracker.forget(k => k === OKX_SUB);
    }, [okxIntegrationSubAccountName, tracker]);

    /** Manual refresh of OKX scopes (default: everything); fresh ones answer at once. */
    const refreshOkx = (keys: string[] = parts()): Promise<void> => {
        if (!isDemoMode && !configured) return Promise.resolve();
        const plan = planManual(tracker.current(), keys, Date.now());
        tracker.pulse(plan.fresh);
        return loadScopes(plan.fetch, true);
    };

    return {
        okxPrices, okxPricesLoaded,
        okxPricesAnswered: pricesAtStart.answered, okxCurrenciesAnswered: listAtStart.answered,
        okxCurrencies, okxCurrenciesLoaded,
        okxUserData, setOkxUserData,
        connectOkx,
        loadOkxUserData,
        refreshOkx,
        refreshOkxPrices,
    }
}

export default useOkxLoader;
