import {useEffect, useMemo, useRef, useState} from "react";
import useInterval from "../../../core/utils/useInterval";
import ApiResponse from "../../../core/domain/ApiResponse";
import StorageFactory from "../../domain/StorageFactory";
import apiClient from "./apiClient";
import {CoinGeckoDirectory, DirectoryRest, MarketCaps, remakeDirectory, restFits} from "./directory";
import CoinGeckoPriceResponse from "./CoinGeckoPriceResponse";
import CoinGeckoCurrencyResponse from "./CoinGeckoCurrencyResponse";
import {CoinGeckoTokenIndex} from "./tokenIndex";
import {RefreshTracker, useRetry} from "../../refresh/useRefreshTracker";
import {planManual} from "../../refresh/refreshState";
import {COINGECKO_FAILURE_PAUSE_MS} from "../../refresh/scopeKeys";
import {coinGeckoFailed, coinGeckoPausedFor, coinGeckoSent, coinGeckoTurn} from "./gate";
import {isFiatCode} from "../../domain/currencyKind";
import {priceTicker} from "../../domain/pricedAs";

const PRICES_SCOPE = 'prices/coingecko';
// The held coins can change several times while a wallet opens (manual holdings first, then each
// integration's balances). Wait this long for them to settle, so opening sends one request, not a
// burst that the keyless API answers with 429s.
const NEEDED_SETTLE_MS = 500;
// a request for coins added while another one was on its way follows it after this gap
const FOLLOW_UP_GAP_MS = 1_000;
const LIST_SCOPE = 'prices/coingecko-list';

const name = "coingecko"
const subCurrencies = ["btc", "eur", "uah", "usd", "xag", "xau", "xdr"]

// CoinGecko's keyless API allows only a handful of requests per minute, and its 429
// responses carry no CORS headers (browsers report them as CORS errors). So only the prices
// shown are asked for, in ONE request per tick: the held coins plus the popular ones. A coin
// picked in the add-asset dialog is asked for on its own as it's picked.
const POPULAR_SYMBOLS = ["USDT", "BTC", "ETH"];
const TICK_MS = 30_000;
// how long an answer counts as just in: a tick and the time its request takes
const ANSWERED_LATELY_MS = TICK_MS + 10_000;
const FAILURE_PAUSE_MS = COINGECKO_FAILURE_PAUSE_MS; // back off after any failure (rate limit etc.)
const CURRENCIES_TTL_MS = 7 * 24 * 3_600_000;
// after a failed download, the next try (the saved directory serves meanwhile)
const CURRENCIES_RETRY_MS = 3_600_000;
// …and with none saved (the first visit on a device): sooner, for until it comes no address can be searched
// but for ETH; then as above
const FIRST_LIST_RETRIES_MS = [60_000, 2 * 60_000, 5 * 60_000, 15 * 60_000];
// fewer coins than this is a broken reply, not the directory (it lists ~16k)
const CURRENCIES_MIN = 1_000;
// What the saved directory holds; a directory saved by a version with another number is loaded again
// (2: with the contracts of the coins it leaves out, see tokenIndex; 3: with Tron's and TON's contracts too; 4:
// with Solana's too).
const DIRECTORY_SCHEMA = 4;
// The market caps that tell which coin a symbol stands for (see coinChoice): of the biggest coins, this many
// pages of them, each its own request, two minutes apart (the keyless API counts only a few a minute, and the
// prices go every half minute); none in the first minute of a visit, nor for two minutes after the directory was
// asked for (its download alone uses up CoinGecko's count for a minute or more). The directory is made again with
// each page on the device (see directory.ts), not downloaded again: a page tells the coin of every symbol whose
// coins it has (the biggest of them is on it, or on a page before), the others stay as they are. The pages that
// came are kept, so the next visit goes on from there; a page that fails is asked again in five minutes. All of
// them again weekly (a round older than that, not done, starts again).
const MARKET_PAGES = 4;
const MARKET_PAGE_GAP_MS = 2 * 60_000;
const MARKET_FIRST_PAGE_MS = 60_000;
const MARKET_CAPS_AFTER_LIST_MS = 2 * 60_000;
const MARKET_CAPS_TTL_MS = CURRENCIES_TTL_MS;
const MARKET_PAGE_RETRY_MS = 5 * 60_000;
const FAILURES_BEFORE_GIVING_UP = 3;

/** A round of market cap pages (see MARKET_PAGES): when it began, the page to ask next, the caps of those that came. */
type MarketCapsRound = { startedAt: number, next: number, caps: MarketCaps };
const readRound = (saved: unknown): MarketCapsRound | null => {
    const r = saved as MarketCapsRound | null;
    return r && typeof r === 'object' && typeof r.startedAt === 'number' && Number.isInteger(r.next) && r.next >= 1
        && r.caps && typeof r.caps === 'object' ? r : null;
};

export default function useCoinGeckoLoader(
    storageFactory: StorageFactory,
    neededSymbols: string[],
    tracker: RefreshTracker,
    /** false while the wallet is locked: the coin list isn't read and no price is asked for, so the
     *  PIN keypad has the page to itself */
    active = true,
    /** where the wallet's own values are kept (encrypted, see walletCache): the prices saved are those of the
     *  coins it holds, and so name them */
    walletStorage: StorageFactory = storageFactory,
    /** what is saved there has been read (nothing is saved over it before that) */
    walletStorageRead = true,
) {
    // The directory is big (16k coins, megabytes): kept where reading it doesn't block the page, and
    // read only once the wallet is open. `…Ready`: that read is done.
    const large = <T,>(key: string): [T | null, (v: T | null) => void, boolean] => storageFactory.createLargeStorageNullable
        ? storageFactory.createLargeStorageNullable<T>(key, active)
        : [...storageFactory.createStorageNullable<T>(key), true];
    const [
        coinGeckoCurrencies,
        setCoinGeckoCurrencies,
        currenciesReady,
    ] = large<{ [index: string]: CoinGeckoCurrencyResponse }>("coinGeckoCurrencies");
    const [
        coinGeckoCurrenciesFetchedAt,
        setCoinGeckoCurrenciesFetchedAt
    ] = storageFactory.createStorage<number>("coinGeckoCurrenciesFetchedAt", () => 0);
    // contracts of the coins the directory leaves out (see tokenIndex), for the MetaMask token search
    const [
        coinGeckoTokens,
        setCoinGeckoTokens,
        tokensReady,
    ] = large<CoinGeckoTokenIndex>("coinGeckoTokens");
    const [
        directorySchema,
        setDirectorySchema
    ] = storageFactory.createStorage<number>("coinGeckoDirectorySchema", () => 0);
    // the coins the directory leaves out, for making it again (see directory.ts), and the download they came with
    // (`of`: when it was; those of another download, when the browser couldn't keep the newer ones, aren't used)
    const [
        savedRest,
        setSavedRest,
        restReady,
    ] = large<{ of: number, coins: DirectoryRest }>("coinGeckoDirectoryRest");
    // (nor those that don't go with the directory kept: see restFits)
    const directoryRest = useMemo(() => (coinGeckoCurrencies && savedRest && savedRest.of === coinGeckoCurrenciesFetchedAt
        && Array.isArray(savedRest.coins) && restFits(coinGeckoCurrencies, savedRest.coins) ? savedRest.coins : null),
    [coinGeckoCurrencies, savedRest, coinGeckoCurrenciesFetchedAt]);

    // the market caps of the biggest coins, when they came, and those the saved directory was made with (0: none)
    const [marketCaps, setMarketCaps] = storageFactory.createStorageNullable<MarketCaps>("coinGeckoMarketCaps");
    const [marketCapsAt, setMarketCapsAt] = storageFactory.createStorage<number>("coinGeckoMarketCapsAt", () => 0);
    const [directoryRankedAt, setDirectoryRankedAt] =
        storageFactory.createStorage<number>("coinGeckoDirectoryRankedAt", () => 0);
    // (the latest of them, as saved or as they came this very moment: a check doesn't wait for a render)
    const capsNow = useRef<{ caps: MarketCaps | null; at: number }>({caps: marketCaps, at: marketCapsAt});
    if (marketCapsAt > capsNow.current.at || (marketCaps && !capsNow.current.caps)) capsNow.current = {caps: marketCaps, at: marketCapsAt};
    // the round of pages going on, or the last one (`next` past MARKET_PAGES: done): when it began, the next page, and
    // the caps of its pages so far
    const [savedRound, setSavedRound] = storageFactory.createStorageNullable<MarketCapsRound>("coinGeckoMarketCapsRound");
    const roundNow = useRef<MarketCapsRound | null>(readRound(savedRound));

    // the directory request failed (it is tried again later, see listRetryAt): no CoinGecko price is coming meanwhile
    const [currenciesFailed, setCurrenciesFailed] = useState(false);
    // when the directory is tried again after a failed try (null: it isn't waited for)
    const [listRetryAt, setListRetryAt] = useState<number | null>(null);
    const listFailures = useRef(0);

    const loadCoinGeckoCurrencies = () => {
        // Sentinel: the corrected map resolves BTC to "bitcoin", and now carries per-chain
        // `platforms` (added for the MetaMask token scan). Check platforms on USDT, not BTC —
        // Bitcoin has no EVM contract so its `platforms` is legitimately absent. A cached map
        // missing either marker is an older schema → refetch even within the weekly TTL. So is one
        // saved under another DIRECTORY_SCHEMA. (Not keyed on coinGeckoTokens being there: when the
        // browser can't keep it, the directory isn't downloaded again on every load.)
        const corrected = coinGeckoCurrencies
            && coinGeckoCurrencies["BTC"]?.id === "bitcoin"
            && !!coinGeckoCurrencies["USDT"]?.platforms
            && directorySchema === DIRECTORY_SCHEMA;
        // the 16k-coin directory rarely changes — refetch at most weekly (a date "in the future",
        // after the device clock went back, counts as due)
        const age = Date.now() - coinGeckoCurrenciesFetchedAt;
        // (market caps newer than those it was made with: it is made again, each symbol's coin told by them; on the
        // device where the coins it leaves out are kept, see rankDirectory, else downloaded: once the round of pages
        // is done, not after each, for where the browser can't keep them it would be a download a visit)
        const round = roundNow.current;
        const roundGoingOn = !!round && round.next <= MARKET_PAGES;
        const ranked = !capsNow.current.caps || capsNow.current.at <= directoryRankedAt || !!directoryRest || roundGoingOn;
        if (corrected && directorySize && age >= 0 && age < CURRENCIES_TTL_MS && ranked) {
            return
        }
        if (Date.now() < listTriedAt.current + listRetryGap()) return;
        // not while CoinGecko is asked to wait after a failure (see gate): checked again with the next tick
        // (a try that is waited for moves to the end of that pause)
        const paused = coinGeckoPausedFor();
        if (paused > 0) {
            setListRetryAt((at) => (at === null ? null : Math.max(at, Date.now() + paused)));
            return;
        }
        listTriedAt.current = Date.now();
        listInFlight.current = true;
        // (no market caps asked for while its download takes up CoinGecko's count, see MARKET_CAPS_AFTER_LIST_MS)
        capsNotBefore.current = Math.max(capsNotBefore.current, Date.now() + MARKET_CAPS_AFTER_LIST_MS);
        // being asked now: not waited for any more
        setListRetryAt(null);
        const ticket = tracker.begin([LIST_SCOPE], false);
        coinGeckoSent();
        const {caps, at: capsAt} = capsNow.current;
        apiClient.fetchCurrencies(caps)
            .then((response: ApiResponse<CoinGeckoDirectory>) => {
                listInFlight.current = false;
                if (!response.success) coinGeckoFailed();
                if (response.success && response.result && Object.keys(response.result.currencies || {}).length >= CURRENCIES_MIN) {
                    setCurrenciesFailed(false);
                    listFailures.current = 0;
                    setListRetryAt(null);
                    // market caps that came while it was on its way: it is made again with them at once
                    const latest = capsNow.current;
                    const newer = !!latest.caps && latest.at > capsAt;
                    const directory: CoinGeckoDirectory = newer ? remakeDirectory(response.result, latest.caps) : response.result;
                    const now = Date.now();
                    setCoinGeckoCurrencies(directory.currencies);
                    setCoinGeckoTokens(directory.tokens);
                    setSavedRest({of: now, coins: directory.rest});
                    setDirectorySchema(DIRECTORY_SCHEMA);
                    setDirectoryRankedAt(newer ? latest.at : caps ? capsAt : 0);
                    setCoinGeckoCurrenciesFetchedAt(now);
                    tracker.succeed(ticket, LIST_SCOPE);
                } else {
                    setCurrenciesFailed(true);
                    listFailures.current += 1;
                    // (not retried by the tracker: by the check of the directory, see listRetryGap)
                    setListRetryAt(Math.max(listTriedAt.current + listRetryGap(), Date.now() + coinGeckoPausedFor()));
                    // a reply with hardly any coins isn't saved over the directory we have
                    const error = response.success ? 'The coin list came back nearly empty' : response.error;
                    tracker.fail(ticket, LIST_SCOPE, error || 'Coin list did not load', 'unavailable');
                    console.warn(`Error fetching currencies from ${name}:`, error);
                }
            });
    };
    // Checked once the saved directory has been read (it may make the download unnecessary), on every
    // unlock, and with each polling tick below, so a tab left open for weeks keeps it current too.
    const listTriedAt = useRef(0);
    const listInFlight = useRef(false);
    /** how long after a try the next one may be: with no directory saved, or one an older version saved (Tron's
     *  and TON's tokens can't be told from it, see useChainAddressLoader), sooner after the first failures */
    const listRetryGap = () => ((coinGeckoCurrencies && directorySchema === DIRECTORY_SCHEMA) || !listFailures.current ? CURRENCIES_RETRY_MS
        : FIRST_LIST_RETRIES_MS[listFailures.current - 1] ?? CURRENCIES_RETRY_MS);
    // The market caps, page by page (see MARKET_PAGES), one with a check of the directory when its time has come:
    // once the directory is here, so they hold none of it back, nor the prices (each page goes in its turn, see
    // gate). Not while the wallet is locked: the pages that came wait for the unlock.
    const capsBusy = useRef(false);
    const capsNotBefore = useRef(Date.now() + MARKET_FIRST_PAGE_MS);
    const activeNow = useRef(active);
    activeNow.current = active;
    // (nor once the wallet is gone: a page on its way isn't followed by the next)
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);
    /** The round of pages to go on with: the one going on, or a new one when the last is a week old (none yet:
     *  when the caps, saved by an earlier version, are) */
    const roundDue = (now: number): MarketCapsRound | null => {
        const round = roundNow.current;
        const since = round ? round.startedAt : capsNow.current.caps ? capsNow.current.at : 0;
        const age = now - since;
        const fresh = since > 0 && age >= 0 && age < MARKET_CAPS_TTL_MS;
        if (fresh && (!round || round.next > MARKET_PAGES)) return null;
        return fresh && round ? round : {startedAt: now, next: 1, caps: {}};
    };
    const loadMarketCaps = () => {
        if (!coinGeckoCurrencies || capsBusy.current || Date.now() < capsNotBefore.current) return;
        if (!roundDue(Date.now())) return;
        capsBusy.current = true;
        capsNotBefore.current = Date.now() + MARKET_PAGE_GAP_MS;
        void (async () => {
            // (CoinGecko asked to wait, or the wallet locked meanwhile: with a check after that)
            if (!await coinGeckoTurn() || !mounted.current || !activeNow.current) return;
            const round = roundDue(Date.now());
            if (!round) return;
            const response = await apiClient.fetchMarketCaps(round.next);
            if (!mounted.current) return;
            if (!response?.success) {
                coinGeckoFailed();
                capsNotBefore.current = Date.now() + MARKET_PAGE_RETRY_MS;
                return;
            }
            const next: MarketCapsRound = {startedAt: round.startedAt, next: round.next + 1, caps: {...round.caps, ...response.result}};
            // (the round done: only its caps, not those of coins no longer among the biggest)
            const caps = next.next > MARKET_PAGES ? next.caps : {...(capsNow.current.caps ?? {}), ...response.result};
            roundNow.current = next;
            capsNow.current = {caps, at: Date.now()};
            setSavedRound(next);
            setMarketCaps(caps);
            setMarketCapsAt(capsNow.current.at); // (the directory is made again with them: see rankDirectory)
        })().finally(() => { capsBusy.current = false; });
    };
    /** The directory made again with market caps newer than those it was made with, from the coins it leaves out
     *  (see directory.ts); not while a download is on its way (it is made with them once it comes). */
    const rankedWith = useRef(0); // (the caps it was last made with: once per caps, before the saved date is read back)
    const rankDirectory = () => {
        const {caps, at} = capsNow.current;
        if (!caps || at <= directoryRankedAt || at === rankedWith.current || listInFlight.current || !coinGeckoCurrencies
            || !directoryRest || directorySchema !== DIRECTORY_SCHEMA) return;
        rankedWith.current = at;
        const directory = remakeDirectory({currencies: coinGeckoCurrencies, tokens: coinGeckoTokens ?? {}, rest: directoryRest}, caps);
        setCoinGeckoCurrencies(directory.currencies);
        setCoinGeckoTokens(directory.tokens);
        setSavedRest({of: coinGeckoCurrenciesFetchedAt, coins: directory.rest});
        setDirectoryRankedAt(at);
    };
    const checkDirectory = () => {
        if (!active || !currenciesReady || !tokensReady || !restReady) return;
        loadCoinGeckoCurrencies();
        loadMarketCaps();
        rankDirectory(); // (after a download that failed: the caps that came while it was on its way)
    };
    useEffect(checkDirectory, [active, currenciesReady, tokensReady, restReady]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (active && currenciesReady && tokensReady && restReady) rankDirectory();
    }, [active, currenciesReady, tokensReady, restReady, marketCapsAt, directoryRankedAt, coinGeckoCurrencies, directoryRest]); // eslint-disable-line react-hooks/exhaustive-deps

    // the held/needed prices, saved for the next visit (not a coin only looked at in the add-asset dialog)
    const [
        persistedPrices,
        setPersistedPrices
    ] = walletStorage.createStorage<CoinGeckoPriceResponse>("coinGeckoPrices", () => {
        return {} as CoinGeckoPriceResponse
    });
    const savedRead = useRef(walletStorageRead);
    savedRead.current = walletStorageRead;
    const savePrices = (prices: CoinGeckoPriceResponse) => { if (savedRead.current) setPersistedPrices(prices); };
    // every price that came on this visit, the coins picked in the add-asset dialog too, over the saved ones
    // (which are read once the wallet is open)
    const [visitPrices, setCoinGeckoPrices] = useState<CoinGeckoPriceResponse>(() => ({} as CoinGeckoPriceResponse));
    const coinGeckoPrices = useMemo(() => ({...persistedPrices, ...visitPrices}), [persistedPrices, visitPrices]);
    const [coinGeckoPricesLoaded, setCoinGeckoPricesLoaded] = useState(false);

    // Which coins a price may still come for: CoinGecko hasn't answered a request that included
    // them yet. A coin it answered without a price, or one it doesn't list, has no price coming;
    // after FAILURES_BEFORE_GIVING_UP failed requests in a row it stops claiming one is on the way.
    // A ref, not state: every answer re-renders anyway (new prices). By ticker, when it answered.
    const answered = useRef<Map<string, number>>(new Map());
    /** CoinGecko answered for `ticker` within the last tick and its request (with a price or without) */
    const answeredLately = (ticker: string) => {
        const at = answered.current.get(ticker);
        return at !== undefined && Date.now() - at < ANSWERED_LATELY_MS;
    };
    // Coins picked in the add-asset dialog whose own request couldn't go or failed: they go with the
    // next request for the held coins.
    const pickedLater = useRef<Set<string>>(new Set());
    // When each price (by lowercase symbol) came on this visit: CoinGecko leaves a coin without a price out
    // of its answer, and the price it had stays in the map.
    const pricedAt = useRef<Map<string, number>>(new Map());
    const [failuresInRow, setFailuresInRow] = useState(0);

    // (made again only when the coins change, not when the same ones come in a new list)
    const neededKey = neededSymbols.join(',');
    const neededSet = useMemo(() => {
        const set = new Set<string>(POPULAR_SYMBOLS);
        (neededKey ? neededKey.split(',') : []).forEach(s => set.add(priceTicker(s)));
        return set;
    }, [neededKey]);

    // how many coins the directory lists, counted once per directory (not on every check)
    const directorySize = useMemo(
        () => (coinGeckoCurrencies ? Object.keys(coinGeckoCurrencies).length : 0),
        [coinGeckoCurrencies]);

    // The subset of prices worth persisting — held assets + cross-rate favourites. Prices are
    // keyed by lowercase symbol; neededSet is uppercase.
    const pickNeeded = (full: CoinGeckoPriceResponse): CoinGeckoPriceResponse => {
        const subset = {} as CoinGeckoPriceResponse;
        neededSet.forEach(sym => {
            const k = sym.toLowerCase();
            if (full[k]) subset[k] = full[k];
        });
        return subset;
    };

    // the latest values, for a follow-up request or a retry that runs after a later render
    const neededRef = useRef(neededSet);
    neededRef.current = neededSet;
    const pricesRef = useRef(coinGeckoPrices);
    pricesRef.current = coinGeckoPrices;
    // One request for the held coins at a time: another one asked for meanwhile follows it.
    const inFlight = useRef(false);
    const followUp = useRef(false);
    const followUpTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    // no follow-up after the dashboard is gone
    useEffect(() => () => { if (followUpTimer.current) clearTimeout(followUpTimer.current); }, []);

    // One request: prices for `symbols`.
    // `track`: it carries the held coins' prices, so the refresh buttons show it (a single coin
    // prefetched for the add-asset dialog doesn't count); only one such request runs at a time.
    // `queue`: if one is already on its way, send this one after it (new coins to price) instead
    // of dropping it (a polling tick, a click: the request on its way already covers them).
    // A request that isn't tracked and can't go or fails leaves its coins to the next tracked one.
    const fetchPrices = (symbols: Set<string>, {track = false, manual = false, queue = false} = {}): Promise<void> => {
        const later = () => { if (!track) symbols.forEach((ticker) => pickedLater.current.add(ticker)); };
        // (none goes while CoinGecko is asked to wait after a failure of any request to it: see gate)
        if (!coinGeckoCurrencies || coinGeckoPausedFor() > 0) {
            later();
            return Promise.resolve()
        }
        if (track && inFlight.current) {
            if (queue) followUp.current = true;
            return Promise.resolve()
        }
        const toLoad = {} as { [index: string]: CoinGeckoCurrencyResponse };
        symbols.forEach((ticker) => {
            const currency = coinGeckoCurrencies[ticker];
            if (currency) toLoad[ticker] = currency;
        });
        if (track) pickedLater.current.forEach((ticker) => {
            const currency = coinGeckoCurrencies[ticker];
            if (currency) toLoad[ticker] = currency;
            else pickedLater.current.delete(ticker); // CoinGecko doesn't list it
        });

        if (!Object.keys(toLoad).length) {
            return Promise.resolve()
        }
        const ticket = track ? tracker.begin([PRICES_SCOPE], manual) : 0;
        if (track) inFlight.current = true;
        coinGeckoSent();
        return apiClient.fetchPrices(toLoad, subCurrencies)
            .then((response: ApiResponse<CoinGeckoPriceResponse>) => {
                if (response.success) {
                    if (track) tracker.succeed(ticket, PRICES_SCOPE);
                    setFailuresInRow(0);
                    const at = Date.now();
                    Object.keys(toLoad).forEach((ticker) => {
                        answered.current.set(ticker, at);
                        pickedLater.current.delete(ticker);
                    });
                    Object.keys(response.result || {}).forEach((symbol) => pricedAt.current.set(symbol, at));
                    const merged = {...pricesRef.current, ...(response.result)};
                    // a fiat code's price an earlier version kept (it asked about fiat holdings as coins, and
                    // CoinGecko answered for some coin with that ticker) isn't used any more
                    Object.keys(merged).forEach((symbol) => {
                        if (isFiatCode(symbol) && !pricedAt.current.has(symbol) && !neededRef.current.has(symbol.toUpperCase())) {
                            delete merged[symbol];
                        }
                    });
                    pricesRef.current = merged;
                    setCoinGeckoPrices(merged)
                    savePrices(pickNeeded(merged))
                    setCoinGeckoPricesLoaded(true)
                } else {
                    if (track) {
                        // after a few failures in a row the buttons stop waiting for it (polling goes on)
                        tracker.fail(ticket, PRICES_SCOPE, response.error || 'Prices did not load',
                            failuresInRow + 1 >= FAILURES_BEFORE_GIVING_UP ? 'unavailable' : 'retry');
                    }
                    // (a coin picked in the add-asset dialog doesn't count toward giving up on the held ones)
                    if (track) setFailuresInRow((n) => n + 1);
                    later();
                    // most likely a 429 (rate limit) — give the API a breather, every request to it
                    coinGeckoFailed();
                    console.warn(`Error fetching prices from ${name}, pausing for ${FAILURE_PAUSE_MS / 1000}s:`, response.error);
                }
            })
            .catch((e: unknown) => {
                if (track) tracker.fail(ticket, PRICES_SCOPE, String(e), 'retry');
                later();
            })
            .finally(() => {
                if (!track) return;
                inFlight.current = false;
                if (followUp.current) {
                    followUp.current = false;
                    if (followUpTimer.current) clearTimeout(followUpTimer.current);
                    followUpTimer.current = setTimeout(() => {
                        followUpTimer.current = null;
                        void fetchRef.current(neededRef.current, {track: true, queue: true});
                    }, FOLLOW_UP_GAP_MS);
                }
            })
    };
    const fetchRef = useRef(fetchPrices);
    fetchRef.current = fetchPrices;

    /** CoinGecko answered lately for every needed coin it lists, and no picked coin waits (false before
     *  the coin list is there: nothing has been answered yet) */
    const allAnsweredLately = () => !!coinGeckoCurrencies && !pickedLater.current.size
        && Array.from(neededRef.current).every((ticker) => !coinGeckoCurrencies[ticker] || answeredLately(ticker));
    // held/picker symbols: refresh as soon as the set settles after a change (new asset added), …
    // Not while locked: an auto-lock empties the holdings, and that change needs no request. Nor when
    // every one of them was answered lately, as for a coin saved right after it was picked in the
    // add-asset dialog; then only the prices are saved.
    useEffect(() => {
        if (!active) return;
        const t = setTimeout(() => {
            if (!allAnsweredLately()) void fetchRef.current(neededRef.current, {track: true, queue: true});
            // a coin saved right after it was picked: its price came before it was needed, so is saved now
            else savePrices(pickNeeded(pricesRef.current));
        }, NEEDED_SETTLE_MS);
        return () => clearTimeout(t);
    }, [neededSet, coinGeckoCurrencies, active]); // eslint-disable-line react-hooks/exhaustive-deps
    // …and again every tick
    useInterval(() => {
        checkDirectory();
        void fetchPrices(neededSet, {track: true});
    }, active ? TICK_MS : null);
    // after a failure: once the pause is over (the polling tick would come up to 30 s later)
    useRetry(tracker, PRICES_SCOPE, () => void fetchRef.current(neededRef.current, {track: true}),
        () => FAILURE_PAUSE_MS, active);

    /** Manual refresh of the held coins' prices (answered at once when they loaded seconds ago). */
    const refreshCoinGeckoPrices = (): Promise<void> => {
        const plan = planManual(tracker.current(), [PRICES_SCOPE], Date.now());
        tracker.pulse(plan.fresh);
        return plan.fetch.length ? fetchPrices(neededSet, {track: true, manual: true}) : Promise.resolve();
    };

    /** Fetch one symbol's price ahead of time (as soon as it's picked in the add-asset dialog), unless
     *  CoinGecko answered for it lately (a held or popular coin is kept fresh anyway). If
     *  it can't be asked now (the pause after a failure, the coin list still loading), it goes with the
     *  next request for the held coins. */
    const prefetchCoinGeckoPrice = (symbol: string) => {
        const ticker = priceTicker(symbol);
        if (answeredLately(ticker)) return;
        void fetchPrices(new Set([ticker]))
    };

    /** The prices that came on this visit at `since` or later (not those saved earlier, nor one CoinGecko
     *  has stopped giving). */
    const coinGeckoPricesSince = (since: number): CoinGeckoPriceResponse => {
        const recent = {} as CoinGeckoPriceResponse;
        Object.entries(coinGeckoPrices).forEach(([symbol, prices]) => {
            const at = pricedAt.current.get(symbol);
            if (at !== undefined && at >= since) recent[symbol] = prices;
        });
        return recent;
    };
    /** the prices that came on this visit (`coinGeckoPricesSince(0)`), kept as one value: `pricedAt` is a ref, and
     *  is only set together with a new `coinGeckoPrices` object (see the answer above), which renews this */
    const coinGeckoVisitPrices = useMemo(() => coinGeckoPricesSince(0), [coinGeckoPrices]); // eslint-disable-line react-hooks/exhaustive-deps

    /** a CoinGecko price for `symbol` may still arrive (see `answered` above) */
    const coinGeckoPricePending = (symbol: string): boolean => {
        const ticker = priceTicker(symbol);
        if (coinGeckoPrices[ticker.toLowerCase()]) return false;
        if (failuresInRow >= FAILURES_BEFORE_GIVING_UP) return false;
        if (!coinGeckoCurrencies) return !currenciesFailed; // the directory is still loading
        return !!coinGeckoCurrencies[ticker] && !answered.current.has(ticker);
    };

    /** CoinGecko may have a price for `symbol`: it lists the coin and hasn't said otherwise on this visit
     *  (it can have stopped answering) */
    const coinGeckoMayHavePrice = (symbol: string): boolean => {
        const ticker = priceTicker(symbol);
        return !coinGeckoCurrencies || (!!coinGeckoCurrencies[ticker] && !answered.current.has(ticker));
    };

    return {
        coinGeckoPrices, coinGeckoPricesLoaded,
        coinGeckoPricePending, coinGeckoMayHavePrice, coinGeckoPricesSince, coinGeckoVisitPrices,
        coinGeckoCurrencies,
        // only as saved by this version: an older build kept them in another shape
        coinGeckoTokens: directorySchema === DIRECTORY_SCHEMA ? coinGeckoTokens : null,
        /** the directory as saved by this version (an older one kept no Tron, TON or Solana contracts: its tokens there
         *  can't be told from it, see useChainAddressLoader) */
        coinGeckoDirectoryCurrent: !!coinGeckoCurrencies && directorySchema === DIRECTORY_SCHEMA,
        coinGeckoCurrenciesLoaded: !!coinGeckoCurrencies,
        /** the directory saved on this device was read (or there is none) */
        savedCoinListRead: currenciesReady,
        /** when CoinGecko is asked for the directory again, after it didn't give it (null: none is waited for) */
        coinListRetryAt: coinGeckoCurrencies ? null : listRetryAt,
        prefetchCoinGeckoPrice,
        refreshCoinGeckoPrices,
    }
}
