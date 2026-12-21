import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import BinanceLoader from "./../integrations/binance/BinanceLoader";
import MonobankLoader from "./../integrations/monobank/MonobankLoader";
import NotLoggedIn from "./unauthorized/NotLoggedIn";
import AssetsDashboard from "./AssetsDashboard";
import StorageFactory from "../domain/StorageFactory";
import PinCodeOnLogin from "./unauthorized/PinCodeOnLogin";
import Vault from "./vault/Vault";
import useVault from "./vault/useVault";
import OkxLoader from "../integrations/okx/OkxLoader";
import UserDataService from "../services/UserDataService";
import useIdleLock, {AUTO_LOCK_AFTER} from "../utils/useIdleLock";
import useUpdate, {type LockScreenState} from "../utils/useUpdate";
import {lockReasonBeforeUpdate, passkeyAskedBeforeUpdate} from "../utils/update";
import UserData, {withSettings} from "../domain/UserData";
import CoinGeckoLoader from "../integrations/coingecko/CoinGeckoLoader";
import CoinGeckoRatesLoader from "../integrations/coingecko/CoinGeckoRatesLoader";
import AssetDTO, {AssetType, isAddressAsset} from "../domain/AssetDTO";
import OnStartupLoader from "./OnStartupLoader";
import { anyHoldingExists, collectHoldings } from "./holdings";
import { isPriced } from "../ui/portfolio";
import Props, { type PinSaved } from "./Props";
import CcxtLoader, {CcxtAccountsData} from "../integrations/ccxt/CcxtLoader";
import {CurrencyChoice, CurrencyService} from "../services/CurrencyService";
import {CurrencyPick, isFiatCode, kindOf} from "../domain/currencyKind";
import PriceService from "../services/PriceService";
import {isShownCurrency, USD} from "../ui/money";
import {fiatFresh, fiatPricesFresh, type FiatSources, usableCoinGeckoRates} from "../services/fiatRateSource";
import MetaMaskLoader from "../integrations/metamask/MetaMaskLoader";
import useMetaMaskSwitch from "../integrations/metamask/useMetaMaskSwitch";
import useIntegrationSwitches from "../integrations/useIntegrationSwitches";
import {isSwitchedOn, Keys, withKeys, withoutKeys, withSwitch} from "../integrations/integrationKeys";
import UserDataStorageFactory from "../domain/UserDataStorageFactory";
import {buildDemoUserDataHolder} from "../utils/DemoAssetsGenerator";
import uuidGenerator from "../utils/uuidGenerator";
import PinSetup from "./pin/PinSetup";
import usePassPhraseJustSet from "./passphrase/usePassPhraseJustSet";
import type {ImportedWallet} from "../services/UserDataService";
import type {PasskeyCandidate} from "../services/passkey";
import useRefreshTracker from "../refresh/useRefreshTracker";
import {assetRefreshScope, okxPartScope} from "../refresh/scopes";
import {binanceSectionOf} from "../integrations/binance/binanceApiClient";
import {okxAssetPart} from "../integrations/okx/okxApiClient";
import {isCacheKey, newCacheKey} from "../utils/cacheKey";
import {TERMS_DATE, termsChangedSince} from "../domain/termsDate";
import {isAddressSource, METAMASK} from "../refresh/scopeKeys";
import type {DeviceKeyStore} from "../services/DeviceKeyStore";
import {page} from "../utils/page";
import type {HistoryStore} from "../domain/HistoryStore";
import type {ServerTime} from "../history/historyClock";
import useBalanceHistory from "../history/useBalanceHistory";
import useStoredHistory from "../history/useStoredHistory";
import {demoHistory} from "../utils/DemoAssetsGenerator/demoHistory";
import {justLanded, lastKnownPrices, LATELY_MS, loadedLately, rateCurrencies, takeSnapshot} from "../history/snapshot";
import {historySources, scopeHolds} from "../history/historySources";
import {isChangePeriod} from "../history/totalChange";
import {isHistoryKind} from "../history/historySeries";
import {type BalanceHistory, emptyHistory} from "../history/balanceHistory";
import {withAddresses, withAddressNetwork, withNamedAddress, withoutTrackedAddress} from "../integrations/metamask/walletAddresses";
import ChainAddressLoader from "../integrations/chains/ChainAddressLoader";

/** the history of a wallet that keeps none on this device */
const NO_HISTORY = emptyHistory();

// read once, as the page starts
const lockedBeforeUpdate = lockReasonBeforeUpdate();
const passkeyAskedBefore = passkeyAskedBeforeUpdate();

export default function ColdWallet(
    {properties, startInDemoMode = false}: {
        properties: {
            storageFactory: StorageFactory,
            userDataStorageFactory: UserDataStorageFactory,
            // Store for what belongs to the wallet: exchange balances, MetaMask addresses and balances.
            // In-memory during a demo session so injected demo assets never persist; otherwise
            // localStorage, encrypted with the wallet's cache key (createWalletCache).
            integrationUserDataStorageFactory: StorageFactory,
            // This device's display preferences (hidden amounts, the chart's type); in memory in the demo.
            preferencesStorageFactory?: StorageFactory,
            // Where the wallet's balance history is kept; none in the demo.
            historyStore?: HistoryStore,
            // Where device keys are kept (default: this browser's); in memory in the demo.
            deviceKeys?: DeviceKeyStore,
            // A server's time, for the history's points (see historyClock); none in the demo.
            serverTime?: () => Promise<ServerTime | null>,
        },
        startInDemoMode?: boolean,
    }
) {
    const [termsAndPolicyAgreed, setTermsAndPolicyAgreed] = useState<boolean>(false);

    const {
        userData, userDataNow, changeUserData, setUserDataPin,
        userDataHolder,
        shouldEnterPinCode,
        isDemoMode,
        loggedIn,
        lockReason,
        unlock, verifyPin, lock,
        unlockOptions, checkPassPhrase, unlockWithPassPhrase, unlockWithNewPasskey, verifyPassPhrase,
        vaultInfo, setPassPhrase,
        passkeysHere, passkeyOnOpen, checkPasskey, unlockWithPasskey, verifyPasskey, addPasskey, removePasskey,
        walletNotStored, forgottenCount,
        createWallet: createStoredWallet, createWalletWithPasskey: createStoredWalletWithPasskey,
        importWallet, importWalletWithPasskey, startDemo, makeBackup, storedAsHere,
    } = UserDataService({
        storageFactory: properties.userDataStorageFactory,
        demo: startInDemoMode,
        deviceKeys: properties.deviceKeys,
        lockedBefore: startInDemoMode ? null : lockedBeforeUpdate,
        passkeyAskedBefore: !startInDemoMode && passkeyAskedBefore,
    });

    // The Terms of Use and the Privacy Policy changed since this wallet's user agreed to them or was told: said
    // once on the dashboard, until the note is closed. One who ticked the box on the start screen in this visit
    // (a wallet restored there) has agreed to those in force: it is kept without a note.
    const termsToTell = loggedIn && !isDemoMode && !shouldEnterPinCode && userDataHolder.pinCodeEncrypted
        && termsChangedSince(userData.terms);
    const acknowledgeTerms = () => changeUserData((now) => termsChangedSince(now.terms) ? {...now, terms: TERMS_DATE} : now);
    useEffect(() => {
        if (termsToTell && termsAndPolicyAgreed) acknowledgeTerms();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [termsToTell, termsAndPolicyAgreed, userData]);

    // The wallet's balances and addresses are saved encrypted with its own cache key, kept inside its
    // encrypted data: readable only while it is open. So is its history, with a key of its own. A wallet
    // that has no such key yet gets one now.
    const walletStore = properties.integrationUserDataStorageFactory;
    const cacheKeyWanted = loggedIn && !isDemoMode && !shouldEnterPinCode && userDataHolder.pinCodeEncrypted;
    // a damaged key (an edited backup) counts as none: it is replaced
    const cacheKey = isCacheKey(userData.cacheKey) ? userData.cacheKey : null;
    const walletCache = walletStore.createWalletCache?.(cacheKeyWanted ? cacheKey : null, userData.id);
    const balanceStorage = walletCache?.storage ?? walletStore;
    // the saved balances are read (balances loaded before that would be shown, then replaced)
    const balancesReadable = !walletCache || !cacheKeyWanted || walletCache.ready;
    const historyStore = properties.historyStore;
    const historyKey = isCacheKey(userData.historyKey) ? userData.historyKey : null;
    // (a key made here has no history yet: nothing to wait for while it is first read, see totalHistory)
    const [newHistoryKey, setNewHistoryKey] = useState<string | null>(null);
    useEffect(() => {
        if (!cacheKeyWanted) return;
        let madeHistoryKey: string | null = null;
        changeUserData((now) => {
            const missing: Partial<UserData> = {};
            if (walletCache && !isCacheKey(now.cacheKey)) missing.cacheKey = newCacheKey();
            if (historyStore && !isCacheKey(now.historyKey)) missing.historyKey = madeHistoryKey = newCacheKey();
            return Object.keys(missing).length ? {...now, ...missing} : now;
        });
        if (madeHistoryKey) setNewHistoryKey(madeHistoryKey);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [cacheKeyWanted, userData]);

    // The lock screen's doors close before the wallet locks, and open once the PIN is right. An
    // auto-lock is immediate: by then nobody should see the wallet any longer.
    const vault = useVault<'idle' | 'manual'>({ locked: shouldEnterPinCode, unlock, lock });
    function lockWallet(reason: 'idle' | 'manual') {
        vault.lock(reason, reason === 'manual');
    }
    // An unlocked wallet locks itself after a while without any user activity.
    useIdleLock(loggedIn && userDataHolder.pinCodeEncrypted, () => lockWallet('idle'), AUTO_LOCK_AFTER);

    // `/demo` route: drop straight into demo mode, bypassing the startup login screen.
    // Runs once on mount. Skips only if an active demo session is already logged in — the
    // default holder carries demo=true but isn't logged in (no user id), so we still need to
    // build a real demo UserData to land on the dashboard.
    const demoModeStarted = useRef(false);
    useEffect(() => {
        if (startInDemoMode && !demoModeStarted.current && !(loggedIn && isDemoMode)) {
            demoModeStarted.current = true;
            startDemo(buildDemoUserDataHolder());
        }
    }, [startInDemoMode, loggedIn, isDemoMode, startDemo]);

    // Market data works in the background only while the doors are open: on the lock screen the PIN
    // keypad has the page to itself (the first load at start still runs, so prices are there on
    // unlocking; the polling, the price sweep and reading the big coin list wait).
    // After unlocking it starts once the doors are open and the browser has a moment (an idle
    // callback, at most a second away), so the first scroll or tap on the dashboard isn't kept waiting.
    const doorsOpen = vault.phase === 'open';
    const [marketActive, setMarketActive] = useState(doorsOpen);
    useEffect(() => {
        if (!doorsOpen) { setMarketActive(false); return; }
        if (marketActive) return;
        const go = () => setMarketActive(true);
        if (typeof window.requestIdleCallback === 'function') {
            const id = window.requestIdleCallback(go, { timeout: 1_000 });
            return () => window.cancelIdleCallback(id);
        }
        const t = window.setTimeout(go, 300);
        return () => window.clearTimeout(t);
    }, [doorsOpen]); // eslint-disable-line react-hooks/exhaustive-deps

    // What is loading or failed, for the refresh buttons; every loader reports to it.
    const refreshTracker = useRefreshTracker();

    // Crypto symbols whose prices the UI actually needs (held assets across all sources);
    // collected by an effect below, AFTER every integration loader has produced its data.
    const [neededPriceSymbols, setNeededPriceSymbols] = useState<string[]>([]);
    const {
        coinGeckoPrices, coinGeckoPricesLoaded,
        coinGeckoCurrencies, coinGeckoCurrenciesLoaded,
        coinGeckoTokens, coinListRetryAt, savedCoinListRead, coinGeckoDirectoryCurrent,
        prefetchCoinGeckoPrice,
        coinGeckoPricePending, coinGeckoMayHavePrice, coinGeckoPricesSince, coinGeckoVisitPrices,
        refreshCoinGeckoPrices,
    } = CoinGeckoLoader(properties.storageFactory, neededPriceSymbols, refreshTracker, marketActive, balanceStorage, balancesReadable)
    const {coinGeckoRates: savedCoinGeckoRates, coinGeckoRatesAt, coinGeckoRatesFresh, refreshCoinGeckoRates} =
        CoinGeckoRatesLoader(properties.storageFactory, refreshTracker, marketActive);

    // balances too: not while the doors open (their replies would land in the middle of it), and
    // not before the saved ones are read
    const balancesActive = marketActive && balancesReadable;
    const loadingUserDataAllowed = !isDemoMode && !shouldEnterPinCode && balancesActive;
    // A demo that is actually open (or locked with a PIN set in it). A device without a wallet also
    // carries the demo flag (its empty default holder), but nothing demo may be generated for its
    // start screen.
    const demoSession = isDemoMode && (loggedIn || shouldEnterPinCode);
    const {
        binancePrices, binancePricesLoaded, binancePricesAnswered, binanceCurrenciesAnswered,
        binanceCurrencies, binanceCurrenciesLoaded,
        binanceUserData, setBinanceUserData,
        connectBinance,
        loadBinanceUserData,
        refreshBinance, refreshBinancePrices,
    } = BinanceLoader(
        demoSession,
        loadingUserDataAllowed,
        properties.storageFactory,
        balanceStorage,
        userData.settings.binanceIntegrationEnabled,
        userData.settings.binanceIntegrationApiKey,
        userData.settings.binanceIntegrationApiSecret,
        refreshTracker,
        marketActive,
    );
    const {
        okxPrices, okxPricesLoaded, okxPricesAnswered, okxCurrenciesAnswered,
        okxCurrencies, okxCurrenciesLoaded,
        okxUserData, setOkxUserData,
        connectOkx,
        loadOkxUserData,
        refreshOkx, refreshOkxPrices,
    } = OkxLoader(
        demoSession,
        loadingUserDataAllowed,
        properties.storageFactory,
        balanceStorage,
        userData.settings.okxIntegrationEnabled,
        userData.settings.okxIntegrationApiKey,
        userData.settings.okxIntegrationApiSecret,
        userData.settings.okxIntegrationPassPhrase,
        userData.settings.okxIntegrationSubAccountName,
        refreshTracker,
        marketActive,
    );
    const {
        monobankRates,
        monobankCurrencies,
        monobankRatesFresh,
        monobankRatesAt,
        monobankUserData,
        setMonobankUserData,
        connectMonobank,
        loadMonobankUserData,
        refreshMonobank, refreshMonobankRates,
    } = MonobankLoader(
        demoSession,
        loadingUserDataAllowed,
        properties.storageFactory,
        balanceStorage,
        userData.settings.monobankIntegrationEnabled,
        userData.settings.monobankIntegrationToken,
        refreshTracker,
        marketActive,
    );

    const [newAssetCurrency, setNewAssetCurrency] = useState<CurrencyPick | null>(null);
    const [newAssetAmount, setNewAssetAmount] = useState<string | null>(null);
    const [newAssetName, setNewAssetName] = useState<string | null>(null);
    const [isNewAssetAmountInvalid, setIsNewAssetAmountInvalid] = useState(false);
    const [isNewAssetNameInvalid, setIsNewAssetNameInvalid] = useState(false);
    const [assetToDelete, setAssetToDelete] = useState<AssetDTO | null>(null);
    const [assetToEdit, setAssetToEdit] = useState<AssetDTO | null>(null);
    const [showConfigsWindow, setShowConfigsWindow] = useState(false);
    const [integrationWindowNameSelected, setIntegrationWindowNameSelected] = useState<string | null>(null);

    const {
        ccxtUserData, setCcxtUserData,
        connectCcxt,
        loadCcxtUserData,
        refreshCcxt,
    } = CcxtLoader(loadingUserDataAllowed, balanceStorage, userData, refreshTracker)

    // (kept here, not in Settings: one may answer once that is closed)
    const integrationSwitches = useIntegrationSwitches({
        walletId: userData.id,
        settings: userData.settings,
        connect: (name, keys) => {
            switch (name) {
                case 'binance': return connectBinance(keys);
                case 'okx': return connectOkx(keys);
                case 'monobank': return connectMonobank(keys);
                default: return connectCcxt(name, keys);
            }
        },
        save: (name, on) => changeUserData((now) => withSwitch(now, name, on)),
        sample: startInDemoMode,
    });
    // An integration's keys saved or removed: what was read with those it had goes with them, so that nothing of
    // another account is shown once it is on.
    const changeKeys = (name: string, change: (now: UserData) => UserData) => {
        if (isSwitchedOn(userDataNow().settings, name)) return; // (they don't change while it is on)
        changeUserData(change);
        integrationSwitches.forgetRefusal(name);
        if (name === 'binance') setBinanceUserData(null);
        else if (name === 'okx') setOkxUserData(null);
        else if (name === 'monobank') setMonobankUserData(null);
        // (a ccxt exchange's went when it was switched off, see CcxtLoader)
    };
    const saveIntegrationKeys = (name: string, keys: Keys) => changeKeys(name, (now) => withKeys(now, name, keys));
    const removeIntegrationKeys = (name: string) => changeKeys(name, (now) => withoutKeys(now, name));

    // MetaMask's accounts as it gives them to this site, kept on the wallet's list of addresses: in its
    // backups, so a wallet opened on a device without MetaMask goes on reading them (see MetaMaskLoader)
    const keepMetaMaskAccounts = (accounts: string[]) => {
        changeUserData((now) => ({...now, settings: withAddresses(now.settings, accounts, Date.now())}));
    };
    const {
        clearMetaMaskData,
        forgetMetaMaskAddress,
        searchAllMetaMaskTokens,
        metaMaskSettingsEnabled,
        metaMaskAssets,
        refreshMetaMaskAsset,
        refreshMetaMask,
        metaMaskRefreshable,
        metaMaskScan,
        addressSources,
        scopesOf,
        searchOfSource,
        searchOfAddress,
        awaitedSearchOf,
        addressRead,
        noteOf,
        metaMaskWallet,
        metaMaskGiven,
        metaMaskHasProvider,
        metaMaskHandleConnect,
    } = MetaMaskLoader(demoSession, loadingUserDataAllowed, binanceCurrencies, coinGeckoCurrencies, coinGeckoTokens, balanceStorage, userData, refreshTracker, !startInDemoMode, keepMetaMaskAccounts, savedCoinListRead)
    // the wallet's Tron, TON, Bitcoin, Litecoin and Solana addresses (and keys): each a source of its own, as an EVM
    // address (their tokens are those of the directory as this version keeps it: an older one has none of their
    // contracts, or not Solana's)
    const chains = ChainAddressLoader(demoSession, loadingUserDataAllowed, binanceCurrencies,
        coinGeckoDirectoryCurrent ? coinGeckoCurrencies : null, balanceStorage, userData, refreshTracker,
        (address, network) => changeUserData((now) => ({...now, settings: withAddressNetwork(now.settings, address, network)})))
    const addressAssets = useMemo(() => [...metaMaskAssets, ...chains.chainAssets], [metaMaskAssets, chains.chainAssets])
    const allAddressSources = [...addressSources, ...chains.chainSources]
    // (kept here, not in Settings: MetaMask may be allowed once that is closed)
    const metaMaskSwitch = useMetaMaskSwitch({
        walletId: userData.id,
        accounts: metaMaskWallet.accounts,
        connect: metaMaskHandleConnect,
        save: (enabled) => changeUserData((now) => withSettings(now, {metaMask: {...now.settings.metaMask, enabled}})),
        sample: startInDemoMode,
    });
    // an address put on the wallet's list by hand, or one on it (MetaMask's too) given a name
    const saveAddress = (address: string, name: string | null) => {
        changeUserData((now) => ({...now, settings: withNamedAddress(now.settings, address, name, Date.now())}));
    };
    // An address MetaMask doesn't give (here, or with MetaMask not on this device) taken off the wallet,
    // its balances and token search with it. MetaMask stays as it was: on, it goes on with the addresses
    // it gives here.
    const removeMetaMaskAddress = (address: string) => {
        changeUserData((now) => ({...now, settings: withoutTrackedAddress(now.settings, address)}));
        if (chains.isChainAddress(address)) chains.forgetChainAddress(address);
        else forgetMetaMaskAddress(address);
    };

    // every holding the dashboard shows: manual + each integration that is switched on
    const allAssets = useMemo(() => collectHoldings({
        userData, binanceUserData, okxUserData, monobankUserData,
        metaMaskAssets: addressAssets, ccxtUserData,
    }), [userData, binanceUserData, okxUserData, monobankUserData, addressAssets, ccxtUserData]);

    // The holdings priced as coins, for the CoinGecko price fetch: not fiat (priced from the rates;
    // CoinGecko would answer for some coin with its ticker), unless its code isn't a known fiat (priced
    // as a coin, as PriceService.usdOf does), and not a source that is switched off (it keeps its last
    // balances on the device, but needs no prices). Updates only when the set actually changes.
    const heldCoins = useMemo(
        () => new Set(allAssets
            .filter((a) => kindOf(a) === 'crypto' || !isFiatCode(a.currency))
            .map((a) => a.currency.toUpperCase())),
        [allAssets]);
    useEffect(() => {
        const next = Array.from(heldCoins).sort();
        if (next.join(',') !== neededPriceSymbols.join(',')) {
            setNeededPriceSymbols(next);
        }
    }, [heldCoins, neededPriceSymbols]);

    const anyAssetExist = useMemo(
        () => anyHoldingExists(userData, binanceUserData, okxUserData, monobankUserData, ccxtUserData, addressAssets),
        [userData, binanceUserData, okxUserData, monobankUserData, ccxtUserData, addressAssets]
    )
    // The "Add asset" window. It opens by itself once, right after a new wallet is created; after
    // that only when asked for (the empty dashboard has its own "Add asset" button), so closing it
    // always works.
    const [showCreateNewAssetWindow, setShowCreateNewAssetWindow] = useState(false);
    const [creatingNewAsset, setCreatingNewAsset] = useState(false);
    // the id of a wallet just created, whose first opening shows "Add asset"
    const addAssetAfterCreate = useRef<string | null>(null);

    const [selectedPageNumber, setSelectedPageNumber] = useState(0);
    // This device's display preferences: kept in the browser, not in the wallet or its backup.
    const preferences = properties.preferencesStorageFactory ?? properties.storageFactory;
    // Representation-only privacy toggle: when on, all amounts/USD equivalents render as a
    // fixed mask. Persisted via the same storage abstraction as everything else (swappable
    // for native on mobile). Default off (amounts shown). Never touches userData/calculations.
    const [hideAmounts, setHideAmounts] = preferences.createStorage<boolean>("hideAmounts", () => false);
    const toggleHideAmounts = () => setHideAmounts((v) => !v);
    // How the dashboard shows the wallet: the wallet's (in its backups too, see UserSettings). Where the
    // wallet hasn't one yet, what this device kept before they moved there.
    const [deviceChartView] = preferences.createStorage<string>("chartView", () => 'pie');
    const [deviceChangePeriod] = preferences.createStorage<string>("changePeriod", () => '24h');
    const savedView = userData.settings?.chartView ?? deviceChartView;
    // Allocation's chart: 'change' (the treemap colored by the change), 'tree' (the treemap), 'pie' (the donut)
    // or 'history' (the worth over time)
    const firstPageChartView = savedView === 'change' || savedView === 'tree' || savedView === 'history' ? savedView : 'pie';
    const savedPeriod = userData.settings?.changePeriod ?? deviceChangePeriod;
    // the period the change of the total is shown for, and the change view's ('24h', '7d'…, see totalChange)
    const changePeriod = isChangePeriod(savedPeriod) ? savedPeriod : '24h';
    const savedAllocationPeriod = userData.settings?.allocationPeriod;
    const allocationPeriod = isChangePeriod(savedAllocationPeriod) ? savedAllocationPeriod : '24h';
    const savedHistoryKind = userData.settings?.historyKind;
    const historyKind = isHistoryKind(savedHistoryKind) ? savedHistoryKind : 'total';
    const setShownSetting = (key: 'chartView' | 'changePeriod' | 'allocationPeriod' | 'historyKind') => (value: string) => {
        changeUserData((now) => withSettings(now, {[key]: value}));
    };
    const setFirstPageChartView = setShownSetting('chartView');
    const setChangePeriod = setShownSetting('changePeriod');
    const setAllocationPeriod = setShownSetting('allocationPeriod');
    const setHistoryKind = setShownSetting('historyKind');
    // the currency the sums are shown in: the wallet's (it goes into its backups too); one saved that
    // can't be shown any more is USD
    const savedTotalCurrency = userData.settings?.totalCurrency;
    const totalCurrency = isShownCurrency(savedTotalCurrency) ? savedTotalCurrency : USD;
    const setTotalCurrency = (currency: CurrencyPick) =>
        changeUserData((now) => withSettings(now, {totalCurrency: currency}));

    const [importOrExportSettingRequested, setImportOrExportSettingRequested] = useState<string | null>(null);
    const [importDataBuffer, setImportDataBuffer] = useState<string | null>(null);

    const [pinCodeSettingsRequested, setPinCodeSettingsRequested] = useState(false);
    const [passPhraseSettingsRequested, setPassPhraseSettingsRequested] = useState(false);
    const [passPhraseJustSet, setPassPhraseJustSet] = usePassPhraseJustSet(importOrExportSettingRequested === 'export');
    const [passkeySettingsRequested, setPasskeySettingsRequested] = useState(false);
    const [pinChanged, setPinChanged] = useState<PinSaved>(false);

    // Cached integration balances belong to the wallet they were fetched for; they are dropped when
    // another wallet takes its place, so none of them show up in the new one.
    function dropIntegrationBalances() {
        refreshTracker.reset();
        // (on the device: the store alone can remove those of a wallet that is locked; the rest is for a
        // store without a cache, in memory)
        walletCache?.clear();
        setBinanceUserData(null);
        setOkxUserData(null);
        setMonobankUserData(null);
        setCcxtUserData({} as CcxtAccountsData);
        clearMetaMaskData();
        chains.clearChainData();
    }

    // A new wallet is created locked with a passkey or a PIN and opens unlocked.
    async function createNewWallet(create: (data: UserData) => Promise<void>) {
        const newUserData = new UserData(uuidGenerator.generateUUID());
        // (created with the box ticked)
        newUserData.terms = TERMS_DATE;
        // set before the wallet opens: the render that opens it picks this up
        addAssetAfterCreate.current = newUserData.id;
        try {
            await create(newUserData);
        } catch (e) {
            addAssetAfterCreate.current = null;
            throw e;
        }
        dropIntegrationBalances();
    }
    const createWallet = (pin: string) => createNewWallet((data) => createStoredWallet(data, pin));
    // (the passkey is asked for at once: nothing before it may wait, see createWalletWithPasskey)
    const createWalletWithPasskey = (pending?: PasskeyCandidate) => createNewWallet((data) => createStoredWalletWithPasskey(data, pending));

    // Exchange balances are fetched with the settings of the wallet that is open. After an unlock or
    // an import those settings change, so the next render (which has them) fetches once more.
    const [integrationsReload, setIntegrationsReload] = useState(0);
    useEffect(() => {
        if (!integrationsReload) return;
        loadBinanceUserData();
        loadOkxUserData();
        loadMonobankUserData();
        loadCcxtUserData();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [integrationsReload]);

    // An imported backup replaces the wallet: the previous one's cached balances go, and the
    // restored one's are fetched with its own settings. A demo backup restored in the demo keeps the
    // demo's sample balances: a backup holds none, and the samples are made once per demo.
    async function importReplacing(imported: ImportedWallet, pin?: string) {
        await importWallet(imported, pin);
        if (!startInDemoMode) dropIntegrationBalances();
        setIntegrationsReload((n) => n + 1);
    }
    async function importReplacingWithPasskey(imported: ImportedWallet, pending?: PasskeyCandidate) {
        await importWalletWithPasskey(imported, pending);
        dropIntegrationBalances();
        setIntegrationsReload((n) => n + 1);
    }

    // "Forgot PIN?" → the start screen over the locked wallet: creating or importing a wallet there
    // replaces it; until then it stays, and "Back to unlock" (or a reload) returns to its PIN.
    const [startingOver, setStartingOver] = useState(false);

    // A page left open gets the newer version of the app when someone comes back to it: on the lock
    // screen only, never in an open wallet (nor in a demo, which lives in the page).
    // (the lock screen says what a reload would take away there: a digit, the pass-phrase, a message)
    const lockScreen = useRef<{ state: LockScreenState, newer: boolean }>({ state: 'pristine', newer: false });
    const {checkNow: updateNow, updating, landing: reloading} = useUpdate({
        locked: shouldEnterPinCode && !startInDemoMode && !demoSession && !startingOver,
        lockReason,
        nothingToLose: storedAsHere,
        screen: () => lockScreen.current.state,
        newerShown: () => lockScreen.current.newer,
        passkeyAsked: passkeyOnOpen.asked,
    });
    const onLockScreenState = useCallback((state: LockScreenState, newer: boolean) => {
        lockScreen.current = { state, newer };
        // saved by a newer version: the newer version is what the lock screen asks for
        if (state === 'newer') updateNow();
    }, [updateNow]);

    // Every real wallet must have a PIN: an older wallet created without one, or one restored from
    // a backup that had none, has to set it before the dashboard opens. The demo never needs one.
    const pinSetupRequired = loggedIn && !isDemoMode && !userDataHolder.pinCodeEncrypted;
    // Set or change the wallet's PIN: the data is locked with the new one and stays unlocked.
    const setWalletPin = setUserDataPin;

    function stateReset() {
        setShowCreateNewAssetWindow(false);
        setCreatingNewAsset(false);
        setNewAssetCurrency(null);
        setNewAssetAmount(null);
        setNewAssetName(null);
        setIsNewAssetAmountInvalid(false);
        setIsNewAssetNameInvalid(false);
        setAssetToDelete(null);
        setAssetToEdit(null);
        setShowConfigsWindow(false);
        setIntegrationWindowNameSelected(null);

        setImportOrExportSettingRequested(null);
        setImportDataBuffer(null);

        setPinCodeSettingsRequested(false);
        setPinChanged(false);
        setPassPhraseSettingsRequested(false);
        setPassPhraseJustSet(false);
        setPasskeySettingsRequested(false);

    }

    // Every lock (idle, the Lock button, a PIN changed in another tab) closes whatever was open:
    // settings, a backup token on screen, half-typed keys or amounts. Nothing typed survives it.
    // Unlocking resets once more, from the data just opened, so the dashboard starts clean.
    const wasLocked = useRef(shouldEnterPinCode);
    useEffect(() => {
        if (wasLocked.current === shouldEnterPinCode) return;
        wasLocked.current = shouldEnterPinCode;
        // nothing of the closed wallet keeps spinning, and its retries stop
        refreshTracker.reset();
        stateReset();
        setStartingOver(false);
        if (!shouldEnterPinCode) setIntegrationsReload((n) => n + 1);
    });
    // A wallet forgotten because its stored copy was cleared: nothing of it stays on screen (an open
    // dialog, a half-filled form) for the next wallet to show.
    const forgottenSeen = useRef(forgottenCount);
    useEffect(() => {
        if (forgottenSeen.current === forgottenCount) return;
        forgottenSeen.current = forgottenCount;
        refreshTracker.reset();
        stateReset();
        setStartingOver(false);
    });
    // Balances wait for the doors to open and the saved ones to be read (see loadingUserDataAllowed):
    // load them as soon as that is allowed, for the wallet just opened (or imported) too.
    const wasBalancesActive = useRef(balancesActive);
    useEffect(() => {
        if (balancesActive && !wasBalancesActive.current && !shouldEnterPinCode) setIntegrationsReload((n) => n + 1);
        wasBalancesActive.current = balancesActive;
    }, [balancesActive]); // eslint-disable-line react-hooks/exhaustive-deps

    // Placed after the reset above, which a wallet replacing a locked one also triggers.
    useEffect(() => {
        const created = addAssetAfterCreate.current;
        if (!created || !loggedIn || shouldEnterPinCode) return;
        // whichever wallet opens next ends the wait: only the one just created gets the window
        addAssetAfterCreate.current = null;
        if (userData.id === created) setCreatingNewAsset(true);
    }, [loggedIn, shouldEnterPinCode, userData.id]);

    const currencyService = useMemo(() => new CurrencyService(
        binanceCurrencies || {},
        monobankCurrencies || {},
        okxCurrencies || {},
        coinGeckoCurrencies || {},
    ), [binanceCurrencies,
        monobankCurrencies,
        okxCurrencies,
        coinGeckoCurrencies])

    // CoinGecko's rates price fiat while they are young; old ones give way to Monobank's that came after
    // them on this visit (see fiatRateSource)
    const ratesNow = Date.now();
    const coinGeckoRates = usableCoinGeckoRates(savedCoinGeckoRates, coinGeckoRatesAt, monobankRatesAt, ratesNow);
    // Crypto is priced by the prices that came on this visit; one saved on an earlier visit only where none of
    // them prices the coin (at start, before any answer; a coin only an exchange that doesn't answer here
    // lists). So an exchange that turns the device away has no say in a price CoinGecko
    // just gave, and the price isn't called outdated (see pricesStale).
    const visitPrices = useMemo(() => new PriceService(
        (binancePricesLoaded && binancePrices) || {},
        monobankRates || [],
        (okxPricesLoaded && okxPrices) || {},
        coinGeckoVisitPrices,
        coinGeckoRates || {},
    ), [binancePricesLoaded, binancePrices, monobankRates, okxPricesLoaded, okxPrices, coinGeckoVisitPrices, coinGeckoRates]);
    const priceService = useMemo(() => visitPrices.or(new PriceService(
        binancePrices || {},
        monobankRates || [],
        okxPrices || {},
        coinGeckoPrices || {},
        coinGeckoRates || {},
    )), [visitPrices, binancePrices, monobankRates, okxPrices, coinGeckoPrices, coinGeckoRates]);

    // whether some holding has no price yet
    const pricesMissing = useMemo(
        () => allAssets.some((a) => !isPriced(a.currency, priceService, kindOf(a))),
        [allAssets, priceService]);
    const pinSetupFirst = loggedIn && !isDemoMode && !userDataHolder.pinCodeEncrypted;
    // a fiat holding's price is fresh by the source that prices it: CoinGecko's rates, or Monobank's for a
    // currency they don't have (or once they are old)
    const fiatSources: FiatSources = {
        coinGeckoRates, coinGeckoFresh: coinGeckoRatesFresh, coinGeckoAt: coinGeckoRatesAt,
        monobankFresh: monobankRatesFresh, now: ratesNow,
    };
    const fiatRatesFresh = fiatPricesFresh(
        allAssets.filter((a) => a.type !== AssetType.crypto).map((a) => a.currency), fiatSources);
    const {loaded, syncing, waited} = OnStartupLoader({
        binancePricesAnswered,
        binanceCurrenciesAnswered,
        okxPricesAnswered,
        okxCurrenciesAnswered,
        fiatRatesFresh,
        pricesMissing,
        dashboardOpen: loggedIn && !shouldEnterPinCode && !pinSetupFirst,
    });
    // "May be outdated" only when it is true of the sum on screen, once the sources had their time at start: a
    // coin priced only by a price saved on an earlier visit (whichever source didn't answer: Binance where it
    // turns the device away is no reason while another one priced the coin), a fiat by rates that aren't fresh.
    // (a holding with no price at all says so itself)
    const pricesStale = waited && allAssets.some((a) => a.type === AssetType.crypto
        ? !isPriced(a.currency, visitPrices, kindOf(a)) && isPriced(a.currency, priceService, kindOf(a))
        : !fiatFresh(a.currency, fiatSources));
    /** a price for `currency` may still arrive: some source hasn't answered, or CoinGecko owes it (only a
     *  coin's: it isn't asked about fiat) */
    const pricePending = (currency: string) => syncing
        || (heldCoins.has(currency.toUpperCase()) && coinGeckoPricePending(currency));

    // ----- history -----
    // (the history as last read: a price that hasn't come yet on this visit is recorded as it had it lately,
    // see lastKnownPrices)
    const historyRead = useRef<BalanceHistory | null>(null);
    const pointsSaved = useBalanceHistory({
        serverTime: properties.serverTime,
        store: historyStore,
        historyKey: cacheKeyWanted ? historyKey : null,
        open: loadingUserDataAllowed,
        since: integrationsReload,
        manual: userData.assets,
        take: (now, waited, at) => {
            const status = refreshTracker.current();
            if (justLanded(status, now)) return null;
            const fresh = (source: string) => loadedLately(status, `prices/${source}`, now);
            return takeSnapshot({
                at, waited, pricePending,
                mayHavePrice: (currency) => syncing
                    || (heldCoins.has(currency.toUpperCase()) && coinGeckoMayHavePrice(currency)),
                assets: allAssets,
                sources: historySources({
                    status, settings: userData.settings, now,
                    addresses: allAddressSources,
                    holds: (scope) => scopeHolds(scope, binanceUserData, okxUserData, ccxtUserData),
                }),
                fresh: new PriceService(
                    (fresh('binance') && binancePrices) || {},
                    (fresh('monobank') && monobankRates) || [],
                    (fresh('okx') && okxPrices) || {},
                    // (each coin's own: one CoinGecko stopped answering for keeps its price of then)
                    (fresh('coingecko') && coinGeckoPricesSince(now - LATELY_MS)) || {},
                    (fresh('coingecko-rates') && savedCoinGeckoRates) || {},
                ),
                anyFresh: ['binance', 'okx', 'monobank', 'coingecko', 'coingecko-rates'].some(fresh),
                lastKnown: lastKnownPrices(historyRead.current, at),
                shown: priceService,
                rates: rateCurrencies(monobankCurrencies, savedCoinGeckoRates, fresh('coingecko-rates')),
            });
        },
    });
    // (a point deleted from the History view: read again, as after a point saved)
    const [pointsDeleted, setPointsDeleted] = useState(0);
    const storedHistory = useStoredHistory(historyStore, cacheKeyWanted ? historyKey : null, pointsSaved + pointsDeleted);
    useEffect(() => { historyRead.current = storedHistory; }, [storedHistory]);
    // once read, a new key's history is as any other's: it grows, and is read again after an unlock
    useEffect(() => { if (storedHistory && newHistoryKey !== null) setNewHistoryKey(null); }, [storedHistory, newHistoryKey]);
    // (the demo has no history of its own: a made-up one shows what the change of the total looks like; a
    // wallet that keeps none on this device, with no storage for it, an empty one rather than one still being
    // read, so that nothing waits for it; so is one whose key is being made, or was just made, until it is
    // first read)
    const keepsHistory = !!historyStore && cacheKeyWanted && !!historyKey;
    const keyIsNew = historyKey !== null && historyKey === newHistoryKey;
    const totalHistory = useMemo(() => (isDemoMode ? demoHistory(allAssets, priceService, Date.now())
        : keepsHistory ? storedHistory ?? (keyIsNew ? NO_HISTORY : null) : NO_HISTORY),
        [isDemoMode, allAssets, priceService, storedHistory, keepsHistory, keyIsNew]);
    // (none for the demo's made-up history; the same one while nothing it needs changes: what the History view
    // draws is kept by it)
    const canDeletePoint = !isDemoMode && keepsHistory;
    const deletePoint = useCallback(async (at: number) => {
        if (!historyStore || !historyKey) return;
        await historyStore.remove(historyKey, at);
        setPointsDeleted((n) => n + 1);
    }, [historyStore, historyKey]);
    const deleteHistoryPoint = canDeletePoint ? deletePoint : undefined;

    // ----- manual refresh -----
    const refreshPrices = () => Promise.all([
        refreshBinancePrices(), refreshOkxPrices(), refreshMonobankRates(), refreshCoinGeckoPrices(),
        refreshCoinGeckoRates(),
    ]);
    /** A refresh asked for in the moment between the doors opening and the browser being idle:
     *  balances may load at once (the reload that follows covers every source). */
    function wakeBalances() {
        if (doorsOpen && !marketActive && !shouldEnterPinCode) setMarketActive(true);
    }
    function refreshSource(sourceKey: string) {
        wakeBalances();
        if (sourceKey === 'binance') void refreshBinance();
        else if (sourceKey === 'okx') void refreshOkx();
        else if (sourceKey === 'monobank') void refreshMonobank();
        else if (chains.isChainSource(sourceKey)) void chains.refreshChains(sourceKey);
        else if (sourceKey === METAMASK || isAddressSource(sourceKey)) void refreshMetaMask(sourceKey);
        else if (sourceKey.startsWith('ccxt:')) void refreshCcxt([sourceKey.slice('ccxt:'.length)]);
    }
    function refreshAll() {
        wakeBalances();
        void refreshPrices();
        void refreshBinance();
        void refreshOkx();
        void refreshMonobank();
        void refreshCcxt();
        void refreshMetaMask();
        void chains.refreshChains();
    }
    function refreshAsset(asset: AssetDTO) {
        wakeBalances();
        if (asset.isBinanceAsset) {
            const section = binanceSectionOf(binanceUserData, asset.id);
            if (section) void refreshBinance([section]);
        } else if (asset.isOkxAsset) {
            const part = okxAssetPart(asset.id);
            if (part) void refreshOkx([okxPartScope(part)]);
        } else if (chains.isChainHolding(asset.id)) {
            void chains.refreshChainAsset(asset.id);
        } else if (isAddressAsset(asset)) {
            void refreshMetaMaskAsset(asset.id);
        }
    }
    const refresh = {
        store: refreshTracker,
        refreshAll,
        refreshSource,
        assetScope: (asset: AssetDTO) => assetRefreshScope(asset, binanceUserData, metaMaskRefreshable),
        refreshAsset,
        metaMaskScan,
        scanOf: (sourceKey: string) => (chains.isChainSource(sourceKey) ? null : searchOfSource(sourceKey)),
        scanOfAddress: (address: string) => (chains.isChainAddress(address) ? null : searchOfAddress(address)),
        awaitedScanOf: (sourceKey: string) => (chains.isChainSource(sourceKey) ? chains.chainAwaitedOf(sourceKey) : awaitedSearchOf(sourceKey)),
        tokenListRetryAt: coinListRetryAt,
        addressRead: (address: string) => (chains.isChainAddress(address) ? chains.chainAddressRead(address) : addressRead(address)),
        keyOfAddress: chains.chainKeyOf,
        addressNote: (address: string) => (chains.isChainAddress(address) ? chains.chainNoteOf(address) : noteOf(address)),
        scopesOf: (sourceKey: string) => (chains.isChainSource(sourceKey) ? chains.chainScopesOf(sourceKey)
            : sourceKey === METAMASK || isAddressSource(sourceKey) ? scopesOf(sourceKey) : undefined),
    };

    // 16k coin names sorted: only when the Add asset search first asks for them, and once per change
    // of the lists (not each time one of the four sources loads at start, behind the lock screen)
    const currencyOptions = useMemo(() => {
        let sorted: CurrencyChoice[] | null = null;
        return () => (sorted ??= currencyService.getCurrencyChoices());
    }, [currencyService])

    const props: Props = {
        anyAssetExist,
        showCreateNewAssetWindow, setShowCreateNewAssetWindow,
        creatingNewAsset, setCreatingNewAsset,
        userData, changeUserData,
        userDataHolder, importWallet: importReplacing, importWalletWithPasskey: importReplacingWithPasskey, makeBackup,
        isDemoMode,
        demoPage: startInDemoMode,
        newAssetAmount, setNewAssetAmount,
        newAssetCurrency, setNewAssetCurrency,
        newAssetName, setNewAssetName,
        isNewAssetAmountInvalid, setIsNewAssetAmountInvalid,
        isNewAssetNameInvalid, setIsNewAssetNameInvalid,
        assetToDelete, setAssetToDelete,
        assetToEdit, setAssetToEdit,
        stateReset,
        showConfigsWindow, setShowConfigsWindow,
        integrationWindowNameSelected, setIntegrationWindowNameSelected,
        termsAndPolicyAgreed, setTermsAndPolicyAgreed,

        integrationSwitches, saveIntegrationKeys, removeIntegrationKeys,
        ccxtUserData,

        monobankCurrencies, monobankRates,
        monobankUserData,

        binanceCurrencies, binanceCurrenciesLoaded,
        binancePrices, binancePricesLoaded,
        binanceUserData,

        okxCurrencies, okxCurrenciesLoaded,
        okxPrices, okxPricesLoaded,
        okxUserData,

        coinGeckoCurrencies, coinGeckoCurrenciesLoaded,
        coinGeckoPrices, coinGeckoPricesLoaded,
        prefetchPrice: prefetchCoinGeckoPrice,

        metaMaskSettingsEnabled,
        metaMaskHasProvider,
        metaMaskSwitch,
        metaMaskAssets: addressAssets,
        refreshMetaMaskAsset,
        metaMaskWallet,
        metaMaskGiven,
        saveAddress, removeMetaMaskAddress,
        searchAllMetaMaskTokens,

        loadMonobankUserData, loadBinanceUserData, loadOkxUserData, loaded, syncing,
        pricesStale, pricePending, allAssets, refresh,

        selectedPageNumber, setSelectedPageNumber,
        firstPageChartView, setFirstPageChartView,
        hideAmounts, toggleHideAmounts,
        totalCurrency, setTotalCurrency,
        totalHistory, deleteHistoryPoint, changePeriod, setChangePeriod, allocationPeriod, setAllocationPeriod, historyKind, setHistoryKind,
        importOrExportSettingRequested, setImportOrExportSettingRequested,
        importDataBuffer, setImportDataBuffer,

        pinCodeSettingsRequested, setPinCodeSettingsRequested,
        pinChanged, setPinChanged,
        verifyPin, setWalletPin,
        vaultInfo, setPassPhrase, verifyPassPhrase, walletNotStored,
        termsChanged: termsToTell && !termsAndPolicyAgreed, acknowledgeTerms,
        passPhraseSettingsRequested, setPassPhraseSettingsRequested,
        passPhraseJustSet, setPassPhraseJustSet,
        passkeysHere, verifyPasskey, addPasskey, removePasskey,
        passkeySettingsRequested, setPasskeySettingsRequested,
        createWallet, createWalletWithPasskey,
        lockWallet: () => lockWallet('manual'),
        currencyService,
        priceService,
        currencyOptions,
    };
    return (
        <div className={"app-root"}>
            {shouldEnterPinCode ? (startingOver
                ? <NotLoggedIn props={props}
                               replacing={{ onBack: () => { stateReset(); setStartingOver(false); } }}/>
                : null
            ) : pinSetupRequired
                ? <PinSetup title="Set a PIN"
                            intro="This wallet has no PIN yet. Set one to lock it on this device."
                            onDone={setWalletPin}/>
                : loggedIn
                    // not before the saved balances are read: a wallet held on exchanges would show
                    // "No holdings yet" for a moment
                    ? (balancesReadable ? <AssetsDashboard props={props}/> : null)
                    : <NotLoggedIn props={props}/>
            }
            {vault.phase !== 'open' && !(shouldEnterPinCode && startingOver) && (
                <Vault phase={vault.phase} onSkip={vault.skip}>
                    {shouldEnterPinCode && <PinCodeOnLogin props={{
                        unlock: vault.unlock,
                        lockReason,
                        unlockOptions,
                        // the dial turns while the pass-phrase is checked; the doors open after the new PIN
                        checkPassPhrase: (phrase) => vault.spin(() => checkPassPhrase(phrase)),
                        unlockWithPassPhrase: (check, pin) => vault.openWith(() => unlockWithPassPhrase(check, pin)),
                        // after the pass-phrase: a new passkey in place of a new PIN (asked for at once, from the click)
                        unlockWithNewPasskey: passkeysHere ? (check, pending) => vault.openWith(() => unlockWithNewPasskey(check, pending)) : undefined,
                        // a demo whose PIN is forgotten: a new demo
                        demo: startInDemoMode,
                        // the browser shows its own passkey prompt; the doors open once it opened the wallet
                        checkPasskey,
                        unlockWithPasskey: (check) => vault.openWith(() => unlockWithPasskey(check)),
                        // as the app opens, the passkey is asked for at once where this device keeps it itself
                        passkeyOnOpen: passkeysHere ? passkeyOnOpen : undefined,
                        onState: onLockScreenState,
                        updating,
                        reloading,
                        startOver: () => { if (startInDemoMode) { page.go('/demo'); return; } stateReset(); setStartingOver(true); },
                    }}/>}
                </Vault>
            )}
        </div>
    );
}
