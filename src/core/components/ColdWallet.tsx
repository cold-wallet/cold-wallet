import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import useBinanceLoader from "./../integrations/binance/useBinanceLoader";
import useMonobankLoader from "./../integrations/monobank/useMonobankLoader";
import NotLoggedIn from "./unauthorized/NotLoggedIn";
import AssetsDashboard from "./AssetsDashboard";
import StorageFactory from "../domain/StorageFactory";
import PinCodeOnLogin from "./unauthorized/PinCodeOnLogin";
import Vault from "./vault/Vault";
import useVault from "./vault/useVault";
import useOkxLoader from "../integrations/okx/useOkxLoader";
import useUserDataService from "../services/useUserDataService";
import useIdleLock, {AUTO_LOCK_AFTER} from "../utils/useIdleLock";
import useUpdate, {type LockScreenState} from "../utils/useUpdate";
import {lockReasonBeforeUpdate, passkeyAskedBeforeUpdate, updateTo} from "../utils/update";
import {useFoundNewer} from "../utils/latePart";
import {onDevSite} from "../utils/devSite";
import useLockTrace from "../utils/lockTrace";
import UserData from "../domain/UserData";
import useCoinGeckoLoader from "../integrations/coingecko/useCoinGeckoLoader";
import useCoinGeckoRatesLoader from "../integrations/coingecko/useCoinGeckoRatesLoader";
import {anyHoldingExists, collectHoldings} from "./holdings";
import Props, {type BrowserWalletView} from "./Props";
import useCcxtLoader, {CcxtAccountsData} from "../integrations/ccxt/useCcxtLoader";
import {isFiatCode, kindOf} from "../domain/currencyKind";
import useMetaMaskLoader from "../integrations/metamask/useMetaMaskLoader";
import {withWalletConnected} from "../integrations/metamask/browserWallets";
import useWalletSwitches from "../integrations/metamask/useWalletSwitches";
import {METAMASK_WALLET} from "../domain/AssetDTO";
import useIntegrationSwitches from "../integrations/useIntegrationSwitches";
import {isSwitchedOn, Keys, withKeys, withoutKeys, withSwitch} from "../integrations/integrationKeys";
import UserDataStorageFactory from "../domain/UserDataStorageFactory";
import {buildDemoUserDataHolder} from "../utils/DemoAssetsGenerator";
import PinSetup from "./pin/PinSetup";
import useRefreshTracker from "../refresh/useRefreshTracker";
import type {DeviceKeyStore} from "../services/DeviceKeyStore";
import {page} from "../utils/page";
import type {HistoryStore} from "../domain/HistoryStore";
import type {ServerTime} from "../history/historyClock";
import {withAddresses, withAddressNetwork, withNamedAddress, withoutTrackedAddress} from "../integrations/metamask/walletAddresses";
import useChainAddressLoader from "../integrations/chains/useChainAddressLoader";
import useTermsNote from "./coldWallet/useTermsNote";
import useWalletStores from "./coldWallet/useWalletStores";
import useMarketActive from "./coldWallet/useMarketActive";
import useViewSettings from "./coldWallet/useViewSettings";
import useWalletOpenings from "./coldWallet/useWalletOpenings";
import useHeldStocks from "./coldWallet/useHeldStocks";
import usePrices from "./coldWallet/usePrices";
import useWalletHistory from "./coldWallet/useWalletHistory";
import refreshControls from "./coldWallet/refreshControls";
import {binanceSource, monobankSource, okxSource} from "./coldWallet/keyedSources";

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
    } = useUserDataService({
        storageFactory: properties.userDataStorageFactory,
        demo: startInDemoMode,
        deviceKeys: properties.deviceKeys,
        lockedBefore: startInDemoMode ? null : lockedBeforeUpdate,
        passkeyAskedBefore: !startInDemoMode && passkeyAskedBefore,
    });

    // a wallet of the user's own is open: not the demo, not locked, with a PIN
    const walletOpen = loggedIn && !isDemoMode && !shouldEnterPinCode && userDataHolder.pinCodeEncrypted;
    const {termsChanged, acknowledgeTerms} = useTermsNote({walletOpen, userData, changeUserData, termsAndPolicyAgreed});

    const historyStore = properties.historyStore;
    const {walletCache, balanceStorage, balancesReadable, historyKey, newHistoryKey, setNewHistoryKey} = useWalletStores({
        walletStore: properties.integrationUserDataStorageFactory, historyStore, keysWanted: walletOpen, userData, changeUserData,
    });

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

    const doorsOpen = vault.phase === 'open';
    const {marketActive, wakeBalances} = useMarketActive(doorsOpen, shouldEnterPinCode);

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
    } = useCoinGeckoLoader(properties.storageFactory, neededPriceSymbols, refreshTracker, marketActive, balanceStorage, balancesReadable)
    const {coinGeckoRates: savedCoinGeckoRates, coinGeckoRatesAt, coinGeckoRatesFresh, refreshCoinGeckoRates} =
        useCoinGeckoRatesLoader(properties.storageFactory, refreshTracker, marketActive);

    const {heldStockPrices, stockVisitPrices, stockPricesSince, stockPricePending, firstStockPriceComing, stockMayHavePrice, refreshStockPrices, stocksOffered} =
        useHeldStocks({assets: userData.assets, storageFactory: properties.storageFactory, active: marketActive,
            walletStorage: balanceStorage, walletStorageRead: balancesReadable});

    // balances too: not while the doors open (their replies would land in the middle of it), and
    // not before the saved ones are read
    const balancesActive = marketActive && balancesReadable;
    const loadingUserDataAllowed = !isDemoMode && !shouldEnterPinCode && balancesActive;
    // A demo that is actually open (or locked with a PIN set in it). A device without a wallet also
    // carries the demo flag (its empty default holder), but nothing demo may be generated for its
    // start screen.
    const demoSession = isDemoMode && (loggedIn || shouldEnterPinCode);
    const binance = useBinanceLoader(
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
        binancePrices, binancePricesLoaded, binancePricesAnswered, binanceCurrenciesAnswered,
        binanceCurrencies, binanceCurrenciesLoaded,
        binanceUserData,
    } = binance;
    const okx = useOkxLoader(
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
        okxPrices, okxPricesLoaded, okxPricesAnswered, okxCurrenciesAnswered,
        okxCurrencies, okxCurrenciesLoaded,
        okxUserData,
    } = okx;
    const monobank = useMonobankLoader(
        demoSession,
        loadingUserDataAllowed,
        properties.storageFactory,
        balanceStorage,
        userData.settings.monobankIntegrationEnabled,
        userData.settings.monobankIntegrationToken,
        refreshTracker,
        marketActive,
    );
    const {
        monobankRates,
        monobankCurrencies,
        monobankRatesFresh,
        monobankRatesAt,
        monobankUserData,
    } = monobank;
    // Binance, OKX and Monobank: what is done with each of them alike goes through this list
    const keyedSources = [binanceSource(binance), okxSource(okx), monobankSource(monobank)];
    const keyedSource = (name: string) => keyedSources.find((source) => source.key === name);

    const {
        ccxtUserData, setCcxtUserData,
        connectCcxt,
        loadCcxtUserData,
        refreshCcxt,
    } = useCcxtLoader(loadingUserDataAllowed, balanceStorage, userData, refreshTracker)

    // (kept here, not in Settings: one may answer once that is closed)
    const integrationSwitches = useIntegrationSwitches({
        walletId: userData.id,
        settings: userData.settings,
        connect: (name, keys) => keyedSource(name)?.connect(keys) ?? connectCcxt(name, keys),
        save: (name, on) => changeUserData((now) => withSwitch(now, name, on)),
        sample: startInDemoMode,
    });
    // An integration's keys saved or removed: what was read with those it had goes with them, so that nothing of
    // another account is shown once it is on.
    const changeKeys = (name: string, change: (now: UserData) => UserData) => {
        if (isSwitchedOn(userDataNow().settings, name)) return; // (they don't change while it is on)
        changeUserData(change);
        integrationSwitches.forgetRefusal(name);
        keyedSource(name)?.forget();
        // (a ccxt exchange's went when it was switched off, see useCcxtLoader)
    };
    const saveIntegrationKeys = (name: string, keys: Keys) => changeKeys(name, (now) => withKeys(now, name, keys));
    const removeIntegrationKeys = (name: string) => changeKeys(name, (now) => withoutKeys(now, name));

    // The accounts the wallets in the browser (MetaMask) give this site, kept on this wallet's list of addresses: in its
    // backups, so that opened on a device without them it goes on reading them (see useMetaMaskLoader)
    const keepWalletAccounts = (accounts: string[]) => {
        changeUserData((now) => ({...now, settings: withAddresses(now.settings, accounts, Date.now())}));
    };
    const {
        clearMetaMaskData,
        forgetMetaMaskAddress,
        searchAllMetaMaskTokens,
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
        walletsHere, walletsSearched, walletsOn,
        walletAccounts, walletGiven, connectWallet,
    } = useMetaMaskLoader(demoSession, loadingUserDataAllowed, binanceCurrencies, coinGeckoCurrencies, coinGeckoTokens, balanceStorage, userData, refreshTracker, !startInDemoMode, keepWalletAccounts, savedCoinListRead)
    // the wallet's Tron, TON, Bitcoin, Litecoin and Solana addresses (and keys): each a source of its own, as an EVM
    // address (their tokens are those of the directory as this version keeps it: an older one has none of their
    // contracts, or not Solana's)
    const chains = useChainAddressLoader(demoSession, loadingUserDataAllowed, binanceCurrencies,
        coinGeckoDirectoryCurrent ? coinGeckoCurrencies : null, balanceStorage, userData, refreshTracker,
        (address, network) => changeUserData((now) => ({...now, settings: withAddressNetwork(now.settings, address, network)})))
    const addressAssets = useMemo(() => [...metaMaskAssets, ...chains.chainAssets], [metaMaskAssets, chains.chainAssets])
    const allAddressSources = [...addressSources, ...chains.chainSources]
    // (kept here, not in Settings: a wallet may allow its accounts once that is closed)
    const walletSwitch = useWalletSwitches({
        walletId: userData.id,
        accounts: walletAccounts,
        connect: connectWallet,
        save: (wallet, on) => changeUserData((now) => ({...now, settings: withWalletConnected(now.settings, wallet, on, Date.now())})),
        sample: startInDemoMode,
    });
    // the wallets in the browser, MetaMask first, then by name; the demo has a sample of MetaMask's alone
    const browserWallets: BrowserWalletView[] = startInDemoMode
        ? [{wallet: METAMASK_WALLET, here: true, on: walletsOn.length > 0, given: Object.keys(userData.settings.metaMask?.accounts || {}), switch: walletSwitch(METAMASK_WALLET)}]
        : [...walletsHere, ...walletsOn.filter((w) => !walletsHere.includes(w))]
            .sort((a, b) => +(b.key === METAMASK_WALLET.key) - +(a.key === METAMASK_WALLET.key) || a.name.localeCompare(b.name))
            .map((wallet) => ({
                wallet, here: walletsHere.includes(wallet), on: walletsOn.includes(wallet), given: walletGiven(wallet.key), switch: walletSwitch(wallet),
            }));
    // an address put on the wallet's list by hand, or one on it (MetaMask's too) given a name
    const saveAddress = (address: string, name: string | null) => {
        changeUserData((now) => ({...now, settings: withNamedAddress(now.settings, address, name, Date.now())}));
    };
    // An address no wallet in the browser gives (here, or with it not on this device) taken off the wallet,
    // its balances and token search with it. MetaMask and the others stay as they were: on, they go on with
    // the addresses they give here.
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
            .filter((a) => kindOf(a) === 'crypto' || (kindOf(a) === 'fiat' && !isFiatCode(a.currency)))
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
    // how the dashboard shows the wallet (this device's display preferences: in memory in the demo)
    const view = useViewSettings(properties.preferencesStorageFactory ?? properties.storageFactory, userData.settings, changeUserData);

    // Cached integration balances belong to the wallet they were fetched for; they are dropped when
    // another wallet takes its place, so none of them show up in the new one.
    function dropIntegrationBalances() {
        refreshTracker.reset();
        // (on the device: the store alone can remove those of a wallet that is locked; the rest is for a
        // store without a cache, in memory)
        walletCache?.clear();
        keyedSources.forEach((source) => source.forget());
        setCcxtUserData({} as CcxtAccountsData);
        clearMetaMaskData();
        chains.clearChainData();
    }

    // every integration's balances, fetched with the settings of the wallet that is open
    function loadIntegrationBalances() {
        keyedSources.forEach((source) => source.load());
        loadCcxtUserData();
    }

    // "Forgot PIN?" → the start screen over the locked wallet: creating or importing a wallet there
    // replaces it; until then it stays, and "Back to unlock" (or a reload) returns to its PIN.
    const [startingOver, setStartingOver] = useState(false);

    // A page left open gets the newer version of the app when someone comes back to it: on the lock
    // screen only, never in an open wallet (nor in a demo, which lives in the page).
    // (the lock screen says what a reload would take away there: a digit, the pass-phrase, a message)
    const lockScreen = useRef<{ state: LockScreenState, newer: boolean }>({ state: 'pristine', newer: false });
    // (before the PIN, or the passkey, is asked for: a moment with only the shield, `cover`)
    const {checkNow: updateNow, updating, landing: reloading, cover} = useUpdate({
        locked: shouldEnterPinCode && !startInDemoMode && !demoSession && !startingOver,
        locking: walletOpen && (vault.phase === 'closing' || vault.phase === 'latching'),
        lockReason,
        nothingToLose: storedAsHere,
        screen: () => lockScreen.current.state,
        newerShown: () => lockScreen.current.newer,
        passkeyAsked: passkeyOnOpen.asked,
    });
    // On the dev site, under the PIN: what locked the wallet (see lockTrace).
    const lockTrace = useLockTrace({on: onDevSite() && !startInDemoMode, open: walletOpen, locked: shouldEnterPinCode && !demoSession, reason: lockReason});
    // An open wallet isn't reloaded by itself: once a part of this version is found gone from the site, the dashboard has
    // a button. Not over a wallet this browser couldn't save: that says to export it first.
    const newer = useFoundNewer();
    const updateApp = newer && !walletNotStored ? () => updateTo(newer) : null;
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

    const opening = useWalletOpenings({
        locked: shouldEnterPinCode, loggedIn, walletId: userData.id, forgottenCount, balancesActive,
        demoPage: startInDemoMode, refreshTracker, setStartingOver,
        createStoredWallet, createStoredWalletWithPasskey,
        importStoredWallet: importWallet, importStoredWalletWithPasskey: importWalletWithPasskey,
        loadBalances: loadIntegrationBalances, dropBalances: dropIntegrationBalances,
    });

    const {priceService, loaded, heldStocks, syncing, pricesStale, pricePending, currencyOptions} = usePrices({
        binancePrices, binancePricesLoaded, binancePricesAnswered, binanceCurrenciesAnswered, binanceCurrencies,
        okxPrices, okxPricesLoaded, okxPricesAnswered, okxCurrenciesAnswered, okxCurrencies,
        monobankRates, monobankCurrencies, monobankRatesFresh, monobankRatesAt,
        coinGeckoPrices, coinGeckoVisitPrices, coinGeckoCurrencies, coinGeckoPricePending,
        savedCoinGeckoRates, coinGeckoRatesAt, coinGeckoRatesFresh,
        heldStockPrices, stockVisitPrices, stockPricePending, firstStockPriceComing,
        allAssets, heldCoins,
        dashboardOpen: loggedIn && !shouldEnterPinCode && !pinSetupRequired,
    });

    const {totalHistory, historyGrows, deleteHistoryPoint} = useWalletHistory({
        serverTime: properties.serverTime, historyStore, keysWanted: walletOpen, historyKey, newHistoryKey, setNewHistoryKey,
        isDemoMode, userData, open: loadingUserDataAllowed, since: opening.balancesReload, refreshTracker,
        allAssets, heldCoins, addressSources: allAddressSources, priceService, pricePending, syncing,
        binanceUserData, binancePrices, okxUserData, okxPrices, monobankRates, monobankCurrencies, ccxtUserData,
        coinGeckoMayHavePrice, coinGeckoPricesSince, savedCoinGeckoRates, stockMayHavePrice, stockPricesSince,
    });

    const refresh = refreshControls({
        refreshTracker, wakeBalances, keyedSources, chains, binanceUserData, refreshCcxt, refreshCoinGeckoPrices, coinListRetryAt, refreshCoinGeckoRates, refreshStockPrices,
        refreshMetaMask, refreshMetaMaskAsset, metaMaskRefreshable, metaMaskScan,
        searchOfSource, searchOfAddress, awaitedSearchOf, addressRead, noteOf, scopesOf, walletsOn,
    });

    const props: Props = {
        anyAssetExist,
        userData, changeUserData,
        userDataHolder, importWallet: opening.importWallet, importWalletWithPasskey: opening.importWalletWithPasskey, makeBackup,
        isDemoMode,
        demoPage: startInDemoMode,
        termsAndPolicyAgreed, setTermsAndPolicyAgreed,

        integrationSwitches, saveIntegrationKeys, removeIntegrationKeys,

        monobankCurrencies, monobankRates,

        binanceCurrencies, binanceCurrenciesLoaded,
        binancePrices, binancePricesLoaded,

        okxCurrencies, okxCurrenciesLoaded,
        okxPrices, okxPricesLoaded,

        coinGeckoCurrencies, coinGeckoCurrenciesLoaded,
        coinGeckoPricesLoaded,
        prefetchPrice: prefetchCoinGeckoPrice,

        browserWallets, walletsSearched,
        saveAddress, removeMetaMaskAddress,
        searchAllMetaMaskTokens,

        loaded, heldStocks, syncing,
        pricesStale, pricePending, allAssets, refresh,

        ...view,
        totalHistory, historyGrows, deleteHistoryPoint,
        verifyPin, setWalletPin,
        vaultInfo, setPassPhrase, verifyPassPhrase, walletNotStored,
        termsChanged, acknowledgeTerms, updateApp,
        passkeysHere, verifyPasskey, addPasskey, removePasskey,
        createWallet: opening.createWallet, createWalletWithPasskey: opening.createWalletWithPasskey,
        lockWallet: () => lockWallet('manual'),
        priceService,
        currencyOptions, stocksOffered,
    };
    return (
        <div className={"app-root"}>
            {shouldEnterPinCode ? (startingOver
                ? <NotLoggedIn key={`replacing-${forgottenCount}`} props={props}
                               replacing={{ onBack: () => setStartingOver(false) }}/>
                : null
            ) : pinSetupRequired
                ? <PinSetup title="Set a PIN"
                            intro="This wallet has no PIN yet. Set one to lock it on this device."
                            onDone={setWalletPin}/>
                : loggedIn
                    // not before the saved balances are read: a wallet held on exchanges would show
                    // "No holdings yet" for a moment
                    ? (balancesReadable ? <AssetsDashboard props={props} addFirst={opening.addAssetFirst}
                                                           onAddShown={opening.addAssetShown}/> : null)
                    // the demo page starts its demo just after the first render: the start screen would show for a moment
                    : startInDemoMode ? null : <NotLoggedIn key={`start-${forgottenCount}`} props={props}/>
            }
            {vault.phase !== 'open' && !(shouldEnterPinCode && startingOver) && (
                <Vault phase={vault.phase} cover={cover} onSkip={vault.skip}>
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
                        covered: !!cover,
                        startOver: () => { if (startInDemoMode) { page.go('/demo'); return; } setStartingOver(true); },
                    }}/>}
                    {lockTrace.length > 0 && <div className="lock-trace">{lockTrace.map((line) => <p key={line}>{line}</p>)}</div>}
                </Vault>
            )}
        </div>
    );
}
