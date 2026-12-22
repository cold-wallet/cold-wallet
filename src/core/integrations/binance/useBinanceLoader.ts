import {useCallback, useEffect, useRef, useState} from "react";
import {useAnsweredAtStart} from "../answeredAtStart";
import {marketsDemand, marketsStale, MARKETS_MIN_GAP_MS, plausibleMarkets} from "../marketList";
import binanceApiClient, {AccountInfo, BinanceMoney, BinanceSection, MoneyStore, CORE_SECTIONS, DIRECT_SECTIONS, HEAVY_SECTIONS, SpotAccount} from "../../../core/integrations/binance/binanceApiClient";
import {binanceFailKind, binanceRefusal, clockOff} from "./binanceErrors";
import {TURNED_DOWN_WAIT_MS} from "../ccxt/exchangeProxy";
import {RefreshTracker, useRetry, useScopedRunner} from "../../refresh/useRefreshTracker";
import {dueForPoll, FailKind, planManual, stateOf, unanswered} from "../../refresh/refreshState";
import {BINANCE, binanceLimits, binanceScope, binanceSectionOfScope} from "../../refresh/scopeKeys";
import {DEMO_REFRESH_MS} from "../../refresh/demo";
import useInterval from "../../../core/utils/useInterval";
import useLatest from "../../utils/useLatest";
import ApiResponse from "../../../core/domain/ApiResponse";
import StorageFactory from "../../domain/StorageFactory";
import BinanceCurrencyResponse from "./BinanceCurrencyResponse";
import type {Keys} from "../integrationKeys";
import {ConnectAnswer} from "../connecting";
import {sendableKeys} from "../sendable";
import {createDemoBinanceAssets} from "../../utils/DemoAssetsGenerator";

// Heavy (staking / simple-earn) sections change slowly and count the most against Binance's limits, which are
// the proxy's address's, so everyone's — refresh them at most this often, while core balances refresh every 60s tick.
const HEAVY_INTERVAL_MS = 5 * 60_000;
const CORE_INTERVAL_MS = 60_000;
const PRICES_INTERVAL_MS = 15_000;
/** Keys turned down this often in a row are asked with less often (TURNED_DOWN_WAIT_MS): once may be a slip of Binance's. */
const TURNED_DOWN_TIMES = 3;

const PRICES_SCOPE = 'prices/binance';
const PAIRS_SCOPE = 'prices/binance-markets';
const sectionOfScope = binanceSectionOfScope;
const isHeavy = (section: BinanceSection) => HEAVY_SECTIONS.includes(section);
const ALL: BinanceSection[] = [...CORE_SECTIONS, ...HEAVY_SECTIONS];

const message = (e: unknown) => (e as { message?: string } | null)?.message || String(e);

const useBinanceLoader = (
    isDemoMode: boolean,
    loadingUserDataAllowed: boolean,
    storageFactory: StorageFactory,
    // Store for binanceUserData — in-memory during a demo session so injected demo assets
    // never persist. Prices/currencies stay on the (always-localStorage) storageFactory.
    userDataStorageFactory: StorageFactory,
    binanceIntegrationEnabled: boolean,
    binanceIntegrationApiKey: string | null,
    binanceIntegrationApiSecret: string | null,
    tracker: RefreshTracker,
    /** false while the wallet is locked: the regular polling waits (the load at start still runs) */
    pollingActive = true,
) => {
    const [
        binancePrices,
        setBinancePrices
    ] = storageFactory.createStorageNullable<{ [p: string]: string }>("binancePrices");

    const [binancePricesLoaded, setBinancePricesLoaded] = useState(false);
    // nothing more to wait for at start: its prices came, or failed twice in a row (see answeredAtStart)
    const pricesAtStart = useAnsweredAtStart();
    const pricesRunner = useScopedRunner(tracker, false);
    const loadBinancePrices = (manual = false) => pricesRunner([PRICES_SCOPE], manual, async (_, settle) => {
        const response: ApiResponse<{ [p: string]: string }> = await binanceApiClient.fetchBinancePrices();
        if (response.success) {
            setBinancePrices(response.result);
            setBinancePricesLoaded(true);
            pricesAtStart.ok();
            settle.ok(PRICES_SCOPE);
        } else {
            console.warn('Error fetching prices from binance:', response);
            settle.fail(PRICES_SCOPE, response.error || 'Prices did not load', 'retry');
            pricesAtStart.failed();
        }
    });
    // (once, as it starts: see useLatest)
    const pricesNow = useLatest(loadBinancePrices);
    useEffect(() => { void pricesNow.current(); }, [pricesNow]);
    const pollPrices = () => {
        checkMarkets();
        // (not while its prices fail: their retry asks, less and less often, down to once a minute; where
        // api.binance.com turns the device's address away, as in the US, they come from Binance's market-data
        // host instead: see binanceApiClient)
        const prices = stateOf(tracker.current(), PRICES_SCOPE);
        if (!prices.error && dueForPoll(prices, Date.now(), PRICES_INTERVAL_MS)) void loadBinancePrices();
    };
    useInterval(pollPrices, pollingActive ? PRICES_INTERVAL_MS : null);
    // back from the lock screen: catch up at once if a poll was missed meanwhile
    const pollingWas = useRef(pollingActive);
    useEffect(() => {
        if (pollingActive && !pollingWas.current) pollPrices();
        pollingWas.current = pollingActive;
    }, [pollingActive]); // eslint-disable-line react-hooks/exhaustive-deps

    const [
        binanceCurrencies,
        setBinanceCurrencies
    ] = storageFactory.createStorageNullable<{ [index: string]: BinanceCurrencyResponse }>("binanceCurrencies");

    // The market list (see marketList): kept, so a saved one counts as loaded at start; loaded again
    // when it is a day old (checked on unlocking and with every price poll) or when a held coin is
    // missing from it. With none saved it loads at once.
    const [
        binanceCurrenciesFetchedAt,
        setBinanceCurrenciesFetchedAt
    ] = storageFactory.createStorage<number>("binanceCurrenciesFetchedAt", () => 0);
    // held coins the list was found not to have although fresh (delisted, left in a wallet): the wallet's
    // own, kept with its balances
    const [
        binanceUnlisted,
        setBinanceUnlisted
    ] = userDataStorageFactory.createStorage<string[]>("binanceUnlisted", () => []);
    const [binanceCurrenciesLoaded, setBinanceCurrenciesLoaded] = useState(() => !!binanceCurrencies);
    const listAtStart = useAnsweredAtStart(!!binanceCurrencies);
    // what Binance says its coins are (see BinanceMoney): kept, so a visit types the balances at once
    const [binanceMoney, setBinanceMoney] = storageFactory.createStorageNullable<BinanceMoney>("binanceMoney");
    const moneyRef = useRef(binanceMoney);
    moneyRef.current = binanceMoney;
    const money: MoneyStore = {
        known: () => moneyRef.current,
        save: (m) => { moneyRef.current = m; setBinanceMoney(m); },
    };
    const marketsTriedAt = useRef(0);
    const loadBinanceCurrencies = (manual = false) => {
        marketsTriedAt.current = Date.now();
        return pricesRunner([PAIRS_SCOPE], manual, async (_, settle) => {
            const response: ApiResponse<{ [index: string]: BinanceCurrencyResponse }> = await binanceApiClient.fetchBinanceCurrencies();
            if (response.success && plausibleMarkets(response.result)) {
                setBinanceCurrencies(response.result);
                setBinanceCurrenciesFetchedAt(Date.now());
                setBinanceUnlisted([]);
                setBinanceCurrenciesLoaded(true);
                listAtStart.ok();
                settle.ok(PAIRS_SCOPE);
            } else {
                // a reply with hardly any coins isn't saved over the list we have
                const error = response.success ? 'The market list came back nearly empty' : response.error;
                console.warn('Error fetching currencies from binance:', error);
                settle.fail(PAIRS_SCOPE, error || 'Markets did not load', 'retry');
                listAtStart.failed();
            }
        });
    };
    /** a day-old list (or one saved "in the future") is loaded again; after a failed try, not
     *  before an hour has passed (the retries of that try go on meanwhile) */
    const checkMarkets = () => {
        if (!binanceCurrencies || !marketsStale(binanceCurrenciesFetchedAt, Date.now())) return;
        if (Date.now() - marketsTriedAt.current < MARKETS_MIN_GAP_MS) return;
        if (stateOf(tracker.current(), PAIRS_SCOPE).running) return;
        void loadBinanceCurrencies();
    };
    const marketsNow = useLatest(() => { if (!binanceCurrencies) void loadBinanceCurrencies(); });
    useEffect(() => { marketsNow.current(); }, [marketsNow]);
    useEffect(() => { if (pollingActive) checkMarkets(); }, [pollingActive]); // eslint-disable-line react-hooks/exhaustive-deps
    useRetry(tracker, PRICES_SCOPE, () => void loadBinancePrices());
    useRetry(tracker, PAIRS_SCOPE, () => void loadBinanceCurrencies());

    /** Manual refresh of Binance's prices (and its market list, if it never loaded or is a day old). */
    const refreshBinancePrices = () => {
        const keys = binanceCurrenciesLoaded && !marketsStale(binanceCurrenciesFetchedAt, Date.now()) ? [PRICES_SCOPE] : [PRICES_SCOPE, PAIRS_SCOPE];
        const plan = planManual(tracker.current(), keys, Date.now());
        tracker.pulse(plan.fresh);
        return Promise.all(plan.fetch.map(k => k === PAIRS_SCOPE ? loadBinanceCurrencies(true) : loadBinancePrices(true)))
            .then(() => undefined);
    };

    const [
        binanceUserData,
        setBinanceUserData
    ] = userDataStorageFactory.createStorageNullable<AccountInfo>("binanceUserData");

    // A held coin the market list doesn't have: a listing newer than the list (load it again), or a
    // coin it no longer lists (remembered, so it doesn't cost a download on every visit).
    useEffect(() => {
        // not for a demo's sample balances: they say nothing about this device's wallet
        if (isDemoMode || !pollingActive || !binanceCurrencies || !binanceUserData) return;
        const held = AccountInfo.getAllAssets(binanceUserData).map((a) => a.currency);
        const demand = marketsDemand(held, binanceCurrencies, binanceUnlisted, binanceCurrenciesFetchedAt, Date.now());
        if (demand === 'load') {
            if (Date.now() - marketsTriedAt.current >= MARKETS_MIN_GAP_MS && !stateOf(tracker.current(), PAIRS_SCOPE).running) {
                void loadBinanceCurrencies();
            }
        } else if (demand) {
            setBinanceUnlisted((u) => [...u, ...demand]);
        }
    }, [pollingActive, binanceUserData, binanceCurrencies, binanceUnlisted, binanceCurrenciesFetchedAt]); // eslint-disable-line react-hooks/exhaustive-deps

    // The latest balances, also between a set and the render that shows it: a queued run starts
    // from what the previous one loaded.
    const latest = useRef(binanceUserData);
    latest.current = binanceUserData;
    const store = (info: AccountInfo) => {
        latest.current = info;
        setBinanceUserData(info);
    };

    const configured = binanceIntegrationEnabled && !!binanceIntegrationApiKey && !!binanceIntegrationApiSecret;
    const runner = useScopedRunner(tracker, true);
    // What a queued load sends with: the keys as they are when it runs, not when it was queued
    // (new keys saved meanwhile must not be followed by a request with the old ones).
    const live = useRef({configured, allowed: loadingUserDataAllowed, key: binanceIntegrationApiKey, secret: binanceIntegrationApiSecret, binanceCurrencies});
    live.current = {configured, allowed: loadingUserDataAllowed, key: binanceIntegrationApiKey, secret: binanceIntegrationApiSecret, binanceCurrencies};

    /** the keys the spot account turned down, and how often since it last answered */
    const turnedDown = useRef<{ key: string | null, secret: string | null, times: number } | null>(null);
    const noteSpot = (key: string | null, secret: string | null, kind: FailKind | null) => {
        const was = turnedDown.current;
        if (kind === null) turnedDown.current = null;
        else if (kind === 'fatal') {
            turnedDown.current = {key, secret, times: was?.key === key && was.secret === secret ? was.times + 1 : 1};
        }
        // (no answer says nothing of the keys)
    };
    /** Keys that don't work wait, for the proxy's address is everyone's. Not others given since, nor when the last
     *  answer was anything else, nor after the wallet was opened anew (nothing is known of them then). */
    const keysWait = (now: number): boolean => {
        const was = turnedDown.current;
        const error = stateOf(tracker.current(), binanceScope('spot')).error;
        return !!was && was.times >= TURNED_DOWN_TIMES && was.key === live.current.key && was.secret === live.current.secret
            && error?.kind === 'fatal' && now - error.at < TURNED_DOWN_WAIT_MS;
    };

    const forgetAll = useCallback(() => tracker.forget(k => k === BINANCE || k.startsWith(BINANCE + '/')), [tracker]);

    /** Load `sections` (one request each, queued behind any load already running). */
    const loadSections = (sections: BinanceSection[], manual: boolean): Promise<void> => {
        if (isDemoMode) {
            // the demo holdings stay as they are: the buttons just show a refresh
            return runner(sections.map(binanceScope), manual, async (keys, settle) => {
                await new Promise(r => setTimeout(r, DEMO_REFRESH_MS));
                keys.forEach(settle.ok);
            });
        }
        if (!configured || !binanceCurrencies || !loadingUserDataAllowed || !sections.length) {
            return Promise.resolve();
        }
        return runner(sections.map(binanceScope), manual, async (keys, settle) => {
            const now = live.current;
            if (!now.configured || !now.allowed || !now.binanceCurrencies) {
                keys.forEach(settle.skip);
                return;
            }
            await binanceApiClient.getUserInfoAsync(
                now.key as string, now.secret as string, now.binanceCurrencies, latest.current,
                new Set(keys.map(sectionOfScope)),
                (section, accountInfo, error) => {
                    // the wallet was locked or replaced meanwhile, or Binance switched off (and maybe
                    // given other keys): its balances must not land
                    if (!settle.live() || !live.current.configured
                        || live.current.key !== now.key || live.current.secret !== now.secret) {
                        settle.skip(binanceScope(section));
                    } else if (error) {
                        const kind = binanceFailKind(section, error);
                        if (section === 'spot') noteSpot(now.key, now.secret, kind);
                        settle.fail(binanceScope(section), message(error), kind, false, clockOff(error) ? 'clock' : undefined);
                    } else {
                        if (section === 'spot') noteSpot(now.key, now.secret, null);
                        store(accountInfo);
                        settle.ok(binanceScope(section));
                    }
                },
                money,
            );
        });
    };

    /** Binance switched on: the spot account, asked with these keys, says whether they work. The other sections
     *  load once it is on (see below). */
    const connectBinance = async ({key = '', secret = ''}: Keys): Promise<ConnectAnswer> => {
        if (!sendableKeys(key)) return {refused: 'letters'}; // (the secret only signs)
        let failed: unknown = null;
        let loadedInfo: AccountInfo | null = null;
        await binanceApiClient.getUserInfoAsync(key, secret, live.current.binanceCurrencies, latest.current,
            new Set<BinanceSection>(['spot']),
            (_, accountInfo, error) => { if (error) failed = error; else loadedInfo = accountInfo; }, money);
        if (!loadedInfo) return {refused: binanceRefusal(failed)};
        const info: AccountInfo = loadedInfo;
        return {
            take: () => {
                store(info);
                // only this section counts as loaded now, not what was when it was last on
                forgetAll();
                turnedDown.current = null;
                tracker.succeed(tracker.begin([binanceScope('spot')], true), binanceScope('spot'));
            },
        };
    };

    // A demo session gets one sample portfolio when it opens: a new one on every visit, never a
    // new one under the user's eyes (polls and refreshes leave it as it is).
    useEffect(() => {
        if (isDemoMode) store(new AccountInfo({accountType: "SPOT", balances: createDemoBinanceAssets()} as SpotAccount));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isDemoMode]);

    // Polling: core balances every minute; heavy sections every HEAVY_INTERVAL_MS (and on the first
    // load, so the initial view is complete). Sections that loaded meanwhile (a manual refresh) wait.
    const dueSections = () => {
        const now = Date.now();
        const status = tracker.current();
        const wait = keysWait(now);
        return ALL.filter(section => {
            if (wait && !DIRECT_SECTIONS.includes(section)) return false;
            return dueForPoll(stateOf(status, binanceScope(section)), now, isHeavy(section) ? HEAVY_INTERVAL_MS : CORE_INTERVAL_MS);
        });
    };
    const loadBinanceUserData = () => {
        if (isDemoMode) return;
        void loadSections(dueSections(), false);
    };
    const userDataNow = useLatest(loadBinanceUserData);
    useEffect(() => { userDataNow.current(); }, [userDataNow]);
    // the market list arrives after the first render on a first visit: load as soon as it's here
    const marketsHere = !!binanceCurrencies;
    useEffect(() => { if (marketsHere) userDataNow.current(); }, [marketsHere, userDataNow]);
    useInterval(loadBinanceUserData, CORE_INTERVAL_MS);
    // Just switched on: the rest of its sections at once. (Once more after that: one still on its way with
    // the keys it had before is waited for, not asked again, and its answer doesn't count.)
    const loadMissing = () => loadSections(
        ALL.filter(section => unanswered(stateOf(tracker.current(), binanceScope(section)))), false);
    const missing = useRef(loadMissing);
    missing.current = loadMissing;
    useEffect(() => {
        if (!configured || isDemoMode) return;
        void loadMissing().then(() => missing.current());
    }, [configured]); // eslint-disable-line react-hooks/exhaustive-deps
    useRetry(tracker, BINANCE, keys => void loadSections(keys.map(sectionOfScope), false), binanceLimits.minGapMs);

    // switched off or keys removed: its refresh state goes too
    useEffect(() => {
        if (!configured && !isDemoMode) forgetAll();
    }, [configured, isDemoMode, forgetAll]);

    /** Manual refresh of `sections` (all by default): fresh ones answer at once, rate-limited ones
     *  wait, the rest load. */
    const refreshBinance = (sections: BinanceSection[] = ALL): Promise<void> => {
        if (!isDemoMode && !configured) return Promise.resolve();
        const plan = planManual(tracker.current(), sections.map(binanceScope), Date.now(), binanceLimits);
        tracker.pulse(plan.fresh);
        return loadSections(plan.fetch.map(sectionOfScope), true);
    };

    return {
        binancePrices, binancePricesLoaded,
        binancePricesAnswered: pricesAtStart.answered, binanceCurrenciesAnswered: listAtStart.answered,
        binanceCurrencies, binanceCurrenciesLoaded,
        binanceUserData, setBinanceUserData,
        connectBinance,
        loadBinanceUserData,
        refreshBinance,
        refreshBinancePrices,
    }
}

export default useBinanceLoader;
