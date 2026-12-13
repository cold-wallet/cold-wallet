import {Dispatch, SetStateAction} from "react";
import UserData, {UserDataChange} from "../domain/UserData";
import UserDataHolder from "../domain/UserDataHolder";
import type {ImportedWallet, PinCheck} from "../services/UserDataService";
import type {PassPhraseKind, V3Info} from "../services/KeyVault";
import type {PasskeyCandidate} from "../services/passkey";
import AssetDTO from "../domain/AssetDTO";
import ApiResponse from "../domain/ApiResponse";
import {MonobankUserInfo} from "../integrations/monobank/monobankApiClient";
import MonobankUserData from "../integrations/monobank/MonobankUserData";
import BinanceCurrencyResponse from "../integrations/binance/BinanceCurrencyResponse";
import {AccountInfo} from "../integrations/binance/binanceApiClient";
import OkxCurrencyResponse from "../integrations/okx/OkxCurrencyResponse";
import {OkxAccount} from "../integrations/okx/okxApiClient";
import FiatCurrency from "../fiatCurrencies/FiatCurrency";
import MonobankCurrencyResponse from "../integrations/monobank/MonobankCurrencyResponse";
import CoinGeckoPriceResponse from "../integrations/coingecko/CoinGeckoPriceResponse";
import CoinGeckoCurrencyResponse from "../integrations/coingecko/CoinGeckoCurrencyResponse";
import {CcxtAccountsData} from "../integrations/ccxt/CcxtLoader";
import {CurrencyChoice, CurrencyService} from "../services/CurrencyService";
import PriceService from "../services/PriceService";
import {CurrencyPick} from "../domain/currencyKind";
import type {BalanceHistory} from "../history/balanceHistory";
import {MetaMaskWallet} from "../integrations/metamask/MetaMaskWallet";
import type {MetaMaskScanProgress} from "../integrations/metamask/MetaMaskLoader";
import type {MetaMaskSwitch} from "../integrations/metamask/useMetaMaskSwitch";
import type {RefreshStore} from "../refresh/useRefreshTracker";

/** What was just done to the PIN, said in Settings (see `pinChanged`). */
export type PinSaved = 'changed' | 'set' | false;

/** Manual refresh of the dashboard's data, and what is loading right now. */
export interface RefreshControls {
    /** what is loading or failed (the buttons subscribe to it) */
    store: RefreshStore;
    /** prices and every connected source */
    refreshAll: () => void;
    /** one source, by its dashboard key ("binance", "okx", "monobank", "metamask", "ccxt:<exchange>",
     *  "address:<0x…>") */
    refreshSource: (sourceKey: string) => void;
    /** the scope a holding's own refresh button loads (null: its source loads everything at once) */
    assetScope: (asset: AssetDTO) => string | null;
    refreshAsset: (asset: AssetDTO) => void;
    /** the token search of all the addresses, while it runs */
    metaMaskScan: MetaMaskScanProgress | null;
    /** the token search of one source's addresses (MetaMask's, an address's own), while it runs */
    scanOf?: (sourceKey: string) => MetaMaskScanProgress | null;
    /** the token search of one address, MetaMask's or its own, while it runs */
    scanOfAddress?: (address: string) => MetaMaskScanProgress | null;
    /** an address's tokens were looked for, and what was found can be shown (false: nothing is known of it yet) */
    addressRead?: (address: string) => boolean;
    /** the token search of a source that shows nothing, while it runs: its first (an address just added), or
     *  one a click on refresh asked for */
    awaitedScanOf?: (sourceKey: string) => MetaMaskScanProgress | null;
    /** the refresh scopes a source's button shows, where it isn't simply its key: MetaMask's are those of
     *  the addresses it gives here (undefined: its key) */
    scopesOf?: (sourceKey: string) => string[] | undefined;
}

export default interface Props {
    anyAssetExist: boolean,
    showCreateNewAssetWindow: boolean,
    setShowCreateNewAssetWindow: Dispatch<SetStateAction<boolean>>,
    creatingNewAsset: boolean,
    setCreatingNewAsset: Dispatch<SetStateAction<boolean>>,
    userData: UserData,
    /** change the wallet, from its data as it is now (see UserDataService) */
    changeUserData: (change: UserDataChange) => void,
    userDataHolder: UserDataHolder,
    /** replace the stored wallet with a validated backup (`pin`: the one it was opened with) */
    importWallet: (imported: ImportedWallet, pin?: string) => Promise<void>,
    isDemoMode: boolean,
    /** the demo page (/demo): its wallet is a demo one. Unlike isDemoMode, false on the start screen of
     *  a device without a wallet (whose empty placeholder also carries the demo flag). */
    demoPage: boolean,

    newAssetAmount: string | null,
    setNewAssetAmount: Dispatch<SetStateAction<string | null>>,
    /** the currency picked for a new holding, and what it is (ALL is the lek and a coin) */
    newAssetCurrency: CurrencyPick | null,
    setNewAssetCurrency: Dispatch<SetStateAction<CurrencyPick | null>>,
    newAssetName: string | null,
    setNewAssetName: Dispatch<SetStateAction<string | null>>,
    isNewAssetAmountInvalid: boolean,
    setIsNewAssetAmountInvalid: Dispatch<SetStateAction<boolean>>,
    isNewAssetNameInvalid: boolean,
    setIsNewAssetNameInvalid: Dispatch<SetStateAction<boolean>>,
    assetToDelete: AssetDTO | null,
    setAssetToDelete: Dispatch<SetStateAction<AssetDTO | null>>,
    assetToEdit: AssetDTO | null,
    setAssetToEdit: Dispatch<SetStateAction<AssetDTO | null>>,
    stateReset: () => void,
    showConfigsWindow: boolean,
    setShowConfigsWindow: Dispatch<SetStateAction<boolean>>,
    integrationWindowNameSelected: string | null,
    setIntegrationWindowNameSelected: Dispatch<SetStateAction<string | null>>,
    termsAndPolicyAgreed: boolean,
    setTermsAndPolicyAgreed: Dispatch<SetStateAction<boolean>>,

    enabledCcxtIntegrations: Set<string>,
    setEnabledCcxtIntegrations: Dispatch<SetStateAction<Set<string>>>,
    loadingUserDataFromResource: string | null,
    setLoadingUserDataFromResource: Dispatch<SetStateAction<string | null>>,
    currentSettingInputsInvalid: boolean,
    setCurrentSettingInputsInvalid: Dispatch<SetStateAction<boolean>>,
    currentIntegrationApiKey: string | null,
    setCurrentIntegrationApiKey: Dispatch<SetStateAction<string | null>>,
    currentIntegrationApiSecret: string | null,
    setCurrentIntegrationApiSecret: Dispatch<SetStateAction<string | null>>,
    currentIntegrationApiPassword: string | null,
    setCurrentIntegrationApiPassword: Dispatch<SetStateAction<string | null>>,
    currentIntegrationApiAdditionalSetting: string | null,
    setCurrentIntegrationApiAdditionalSetting: Dispatch<SetStateAction<string | null>>,
    ccxtUserData: CcxtAccountsData,
    setCcxtUserData: Dispatch<SetStateAction<CcxtAccountsData>>,

    monobankCurrencies: { [index: string]: FiatCurrency } | null,
    monobankRates: MonobankCurrencyResponse[] | null,
    monobankSettingsEnabled: boolean,
    setMonobankSettingsEnabled: Dispatch<SetStateAction<boolean>>,
    monobankApiTokenInput: string | null,
    setMonobankApiTokenInput: Dispatch<SetStateAction<string | null>>,
    monobankApiTokenInputInvalid: boolean,
    setMonobankApiTokenInputInvalid: Dispatch<SetStateAction<boolean>>,
    monobankUserData: MonobankUserData | null,
    setMonobankUserData: Dispatch<SetStateAction<MonobankUserData | null>>,
    /** Settings checking a Monobank token: the loader asks, and stores the answer as its own */
    checkMonobankToken: (token: string) => Promise<ApiResponse<MonobankUserInfo>>,
    monobankUserDataLoading: boolean,
    setMonobankUserDataLoading: Dispatch<SetStateAction<boolean>>,

    binancePrices: { [index: string]: string } | null,
    binancePricesLoaded: boolean,
    binanceCurrencies: { [index: string]: BinanceCurrencyResponse } | null,
    binanceCurrenciesLoaded: boolean,
    binanceSettingsEnabled: boolean,
    setBinanceSettingsEnabled: Dispatch<SetStateAction<boolean>>,
    binanceApiKeyInput: string | null,
    setBinanceApiKeyInput: Dispatch<SetStateAction<string | null>>,
    binanceApiSecretInput: string | null,
    setBinanceApiSecretInput: Dispatch<SetStateAction<string | null>>,
    binanceApiKeysInputInvalid: boolean,
    setBinanceApiKeysInputInvalid: Dispatch<SetStateAction<boolean>>,
    binanceUserData: AccountInfo | null,
    setBinanceUserData: Dispatch<SetStateAction<AccountInfo | null>>,
    binanceUserDataLoading: boolean,
    setBinanceUserDataLoading: Dispatch<SetStateAction<boolean>>,

    okxPrices: { [index: string]: string } | null,
    okxPricesLoaded: boolean,
    okxCurrencies: { [index: string]: OkxCurrencyResponse } | null,
    okxCurrenciesLoaded: boolean,
    okxSettingsEnabled: boolean,
    setOkxSettingsEnabled: Dispatch<SetStateAction<boolean>>,
    okxApiKeyInput: string | null,
    setOkxApiKeyInput: Dispatch<SetStateAction<string | null>>,
    okxApiSecretInput: string | null,
    setOkxApiSecretInput: Dispatch<SetStateAction<string | null>>,
    okxApiPassPhraseInput: string | null,
    setOkxApiPassPhraseInput: Dispatch<SetStateAction<string | null>>,
    okxApiSubAccountNameInput: string | null,
    setOkxApiSubAccountNameInput: Dispatch<SetStateAction<string | null>>,
    okxApiKeysInputInvalid: boolean,
    setOkxApiKeysInputInvalid: Dispatch<SetStateAction<boolean>>,
    okxUserData: OkxAccount | null,
    setOkxUserData: Dispatch<SetStateAction<OkxAccount | null>>,
    okxUserDataLoading: boolean,
    setOkxUserDataLoading: Dispatch<SetStateAction<boolean>>,

    coinGeckoPrices: CoinGeckoPriceResponse | null,
    coinGeckoPricesLoaded: boolean,
    coinGeckoCurrencies: { [index: string]: CoinGeckoCurrencyResponse } | null,
    coinGeckoCurrenciesLoaded: boolean,
    prefetchPrice: (symbol: string) => void,

    metaMaskSettingsEnabled: boolean,
    metaMaskAssets: AssetDTO[],
    refreshMetaMaskAsset: (assetId: string) => Promise<boolean>,
    metaMaskWallet: MetaMaskWallet,
    /** the accounts counted under MetaMask on this visit, as the dashboard counts them (those it gives, or
     *  until it answers, those it gave last time); without it, those of metaMaskWallet */
    metaMaskGiven?: string[],
    metaMaskHasProvider: boolean,
    metaMaskSwitch: MetaMaskSwitch,
    /** put an address on the wallet's list, or rename one on it; `name`: none, it is called by itself */
    saveAddress: (address: string, name: string | null) => void,
    /** take an address that MetaMask doesn't give off the wallet */
    removeMetaMaskAddress: (address: string) => void,
    /** search all the tokens of MetaMask's addresses now, not waiting for the day's rest to end */
    searchAllMetaMaskTokens: () => void,

    selectedPageNumber: number,
    setSelectedPageNumber: Dispatch<SetStateAction<number>>,
    /** Allocation's chart: 'change', 'tree', 'pie' (the donut) or 'history'; the wallet's setting (UserSettings.chartView) */
    firstPageChartView: string,
    setFirstPageChartView: (view: string) => void,
    hideAmounts: boolean,
    toggleHideAmounts: () => void,
    /** the currency the dashboard's sums are shown in: the wallet's setting (UserSettings.totalCurrency),
     *  restored with its backups */
    totalCurrency: CurrencyPick,
    setTotalCurrency: (currency: CurrencyPick) => void,
    /** the wallet's balance history on this device (a made-up one in the demo); null until it is read, empty
     *  where none is kept here or it can't be read */
    totalHistory: BalanceHistory | null,
    /** deletes the point of the history at `at` (from the History view); none in the demo, or where no history
     *  is kept here */
    deleteHistoryPoint?: (at: number) => Promise<void>,
    /** the period the change of the total is shown for (see totalChange): the wallet's setting */
    changePeriod: string,
    setChangePeriod: (period: string) => void,
    /** the period of Allocation's change view: the wallet's setting */
    allocationPeriod: string,
    setAllocationPeriod: (period: string) => void,
    /** what the History view draws ('total', 'type', 'currency', 'holding', see historySeries): the wallet's setting */
    historyKind: string,
    setHistoryKind: (kind: string) => void,
    importOrExportSettingRequested: string | null,
    setImportOrExportSettingRequested: Dispatch<SetStateAction<string | null>>,
    importDataBuffer: string | null,
    setImportDataBuffer: Dispatch<SetStateAction<string | null>>,

    loadMonobankUserData: () => void,
    loadBinanceUserData: () => void,
    loadOkxUserData: () => void,
    /** the market-data screen may give way to the dashboard */
    loaded: boolean,
    /** not every price source has answered yet (for at most a minute after the dashboard opened) */
    syncing: boolean,
    /** some price source never answered: values may rest on prices saved on an earlier visit */
    pricesStale: boolean,
    /** a price for this currency may still arrive */
    pricePending: (currency: string) => boolean,
    /** every holding the dashboard shows: manual plus connected integrations */
    allAssets: AssetDTO[],
    refresh: RefreshControls,

    pinCodeSettingsRequested: boolean,
    setPinCodeSettingsRequested: Dispatch<SetStateAction<boolean>>,
    /** the PIN was just saved: Settings says so ('changed': older backups keep the PIN they were made
     *  with; 'set': the first one, what it adds); false otherwise */
    pinChanged: PinSaved,
    setPinChanged: Dispatch<SetStateAction<PinSaved>>,
    /** check a PIN against the stored wallet without changing anything: null when it is wrong */
    verifyPin: (pin: string) => Promise<PinCheck | null>,
    /** set or change the wallet's PIN: the data is locked with it and stays unlocked. A wallet with
     *  a pass-phrase needs the result of checking its current PIN. */
    setWalletPin: (pin: string, check?: PinCheck | null) => Promise<void>,
    /** what the wallet opens with (a passkey, a pass-phrase, a PIN); null for a wallet that has only a PIN */
    vaultInfo: V3Info | null,
    /** the pass-phrase in place of the PIN (a forgotten PIN): null when it is wrong */
    verifyPassPhrase: (phrase: string) => Promise<PinCheck | null>,
    /** give the wallet a pass-phrase or a new one, after its current PIN was checked */
    setPassPhrase: (phrase: string, check: PinCheck, kind?: PassPhraseKind) => Promise<void>,
    /** the wallet couldn't be stored in this browser (storage full): it is only in this page */
    walletNotStored: boolean,
    /** Settings → Pass-phrase is open */
    passPhraseSettingsRequested: boolean,
    setPassPhraseSettingsRequested: Dispatch<SetStateAction<boolean>>,
    /** a pass-phrase was just set from Export: the export screen it returned to says so */
    passPhraseJustSet: boolean,
    setPassPhraseJustSet: Dispatch<SetStateAction<boolean>>,
    /** this browser can use passkeys */
    passkeysHere: boolean,
    /** a passkey in place of the PIN (call it right from a click): null when it doesn't open the wallet;
     *  `except`: passkeys not to ask for */
    verifyPasskey: (except?: string[]) => Promise<PinCheck | null>,
    /** make a passkey and add it to the wallet (call it right from a click), after its PIN was checked */
    addPasskey: (check: PinCheck, pending?: PasskeyCandidate) => Promise<void>,
    /** remove a passkey from the wallet */
    removePasskey: (cred: string) => Promise<void>,
    /** Settings → Passkeys is open */
    passkeySettingsRequested: boolean,
    setPasskeySettingsRequested: Dispatch<SetStateAction<boolean>>,
    /** Create a new empty wallet locked with `pin` (replaces whatever is stored on this device). */
    createWallet: (pin: string) => Promise<void>,
    /** Create a new empty wallet that opens with a new passkey (call it right from a click). */
    createWalletWithPasskey: (pending?: PasskeyCandidate) => Promise<void>,
    /** Restore a backup opened with its pass-phrase, opened on this device with a new passkey. */
    importWalletWithPasskey: (imported: ImportedWallet, pending?: PasskeyCandidate) => Promise<void>,
    /** A backup token of the wallet as it is stored now. */
    makeBackup: () => Promise<string>,
    /** Lock the wallet now (it has a PIN): open dialogs close, the PIN screen shows. */
    lockWallet: () => void,

    priceService: PriceService,
    currencyService: CurrencyService,
    /** every currency and coin, sorted (built on the first call) */
    currencyOptions: () => CurrencyChoice[],
}
