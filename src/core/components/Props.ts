import {Dispatch, SetStateAction} from "react";
import UserData, {TrackedAddress, UserDataChange} from "../domain/UserData";
import UserDataHolder from "../domain/UserDataHolder";
import type {ImportedWallet, PinCheck} from "../services/storedWallet";
import type {PassPhraseKind, V3Info} from "../services/KeyVault";
import type {PasskeyCandidate} from "../services/passkey";
import AssetDTO, {type BrowserWallet} from "../domain/AssetDTO";
import BinanceCurrencyResponse from "../integrations/binance/BinanceCurrencyResponse";
import OkxCurrencyResponse from "../integrations/okx/OkxCurrencyResponse";
import FiatCurrency from "../fiatCurrencies/FiatCurrency";
import MonobankCurrencyResponse from "../integrations/monobank/MonobankCurrencyResponse";
import CoinGeckoCurrencyResponse from "../integrations/coingecko/CoinGeckoCurrencyResponse";
import {CurrencyChoice} from "../services/CurrencyService";
import PriceService from "../services/PriceService";
import {type AssetKind, CurrencyPick} from "../domain/currencyKind";
import type {StocksOffered} from "./coldWallet/useHeldStocks";
import type {BalanceHistory} from "../history/balanceHistory";
import type {MetaMaskScanProgress} from "../integrations/metamask/useMetaMaskLoader";
import type {WalletSwitch} from "../integrations/metamask/useWalletSwitches";
import type {IntegrationSwitches} from "../integrations/useIntegrationSwitches";
import type {Keys} from "../integrations/integrationKeys";
import type {RefreshStore} from "../refresh/useRefreshTracker";

/** What was just done to the PIN, said in Settings (see SettingsNav.pinChanged). */
export type PinSaved = 'changed' | 'set' | false;

/** Manual refresh of the dashboard's data, and what is loading right now. */
export interface RefreshControls {
    /** what is loading or failed (the buttons subscribe to it) */
    store: RefreshStore;
    /** prices and every connected source */
    refreshAll: () => void;
    /** one source, by its dashboard key ("binance", "okx", "monobank", "metamask", "wallet:<id>",
     *  "ccxt:<exchange>", "address:<0x…>") */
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
    /** what to say, quietly, of an address that is read, but not all of it (see useChainAddressLoader.chainNoteOf,
     *  useMetaMaskLoader.noteOf) */
    addressNote?: (address: string) => string | null;
    /** the wallet's Bitcoin or Litecoin key an address is one of (its balance is counted there); undefined: none */
    keyOfAddress?: (address: string) => TrackedAddress | undefined;
    /** the token search of a source that shows nothing, while it runs: its first (an address just added), or
     *  one a click on refresh asked for */
    awaitedScanOf?: (sourceKey: string) => MetaMaskScanProgress | null;
    /** while an address waits for the list of tokens to search it by (see MetaMaskScanProgress.waiting): when
     *  CoinGecko is asked for it again, after it didn't give it (null: it is on its way) */
    tokenListRetryAt?: number | null;
    /** the refresh scopes a source's button shows, where it isn't simply its key: MetaMask's are those of
     *  the addresses it gives here (undefined: its key) */
    scopesOf?: (sourceKey: string) => string[] | undefined;
    /** the wallets in the browser that addresses may be counted under here (none given: MetaMask alone) */
    wallets?: BrowserWallet[];
}

/** The open wallet: its data, how it opens and locks, its backups. */
export interface WalletProps {
    anyAssetExist: boolean,
    userData: UserData,
    /** change the wallet, from its data as it is now (see useUserDataService) */
    changeUserData: (change: UserDataChange) => void,
    userDataHolder: UserDataHolder,
    isDemoMode: boolean,
    /** the demo page (/demo): its wallet is a demo one. Unlike isDemoMode, false on the start screen of
     *  a device without a wallet (whose empty placeholder also carries the demo flag). */
    demoPage: boolean,
    /** replace the stored wallet with a validated backup (`pin`: the one it was opened with) */
    importWallet: (imported: ImportedWallet, pin?: string) => Promise<void>,
    /** Restore a backup opened with its pass-phrase, opened on this device with a new passkey. */
    importWalletWithPasskey: (imported: ImportedWallet, pending?: PasskeyCandidate) => Promise<void>,
    /** A backup token of the wallet as it is stored now. */
    makeBackup: () => Promise<string>,
    /** the wallet couldn't be stored in this browser (storage full): it is only in this page */
    walletNotStored: boolean,
    /** the Terms of Use or the Privacy Policy changed since this wallet's user agreed to them or was told */
    termsChanged: boolean,
    /** the user has seen that: not told again */
    acknowledgeTerms: () => void,
    /** the site has a newer version, and a part of this one is no longer there: loads the newer one (it locks the wallet) */
    updateApp: (() => void) | null,
    /** Lock the wallet now (it has a PIN): open dialogs close, the PIN screen shows. */
    lockWallet: () => void,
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
    /** this browser can use passkeys */
    passkeysHere: boolean,
    /** a passkey in place of the PIN (call it right from a click): null when it doesn't open the wallet;
     *  `except`: passkeys not to ask for */
    verifyPasskey: (except?: string[]) => Promise<PinCheck | null>,
    /** make a passkey and add it to the wallet (call it right from a click), after its PIN was checked */
    addPasskey: (check: PinCheck, pending?: PasskeyCandidate) => Promise<void>,
    /** remove a passkey from the wallet */
    removePasskey: (cred: string) => Promise<void>,
}

/** The start screen, before there is a wallet: the terms agreed to, a new wallet made. */
export interface StartProps {
    termsAndPolicyAgreed: boolean,
    setTermsAndPolicyAgreed: Dispatch<SetStateAction<boolean>>,
    /** Create a new empty wallet locked with `pin` (replaces whatever is stored on this device). */
    createWallet: (pin: string) => Promise<void>,
    /** Create a new empty wallet that opens with a new passkey (call it right from a click). */
    createWalletWithPasskey: (pending?: PasskeyCandidate) => Promise<void>,
}

/** Prices and currencies: what the sums are counted with, and how far they are loaded. */
export interface MarketProps {
    priceService: PriceService,
    /** a price for this currency may still arrive */
    pricePending: (currency: string, kind: AssetKind) => boolean,
    prefetchPrice: (symbol: string) => void,
    /** every currency and coin, sorted (built on the first call) */
    currencyOptions: () => CurrencyChoice[],
    /** the stocks and funds there are, for Add asset */
    stocksOffered?: StocksOffered,
    /** the market-data screen may give way to the dashboard */
    loaded: boolean,
    /** the stocks and funds held (null: none): how many have a price, and whether the first ones of others may come any moment */
    heldStocks: { priced: number, coming: boolean } | null,
    /** not every price source has answered yet (for at most a minute after the dashboard opened) */
    syncing: boolean,
    /** some price source never answered: values may rest on prices saved on an earlier visit */
    pricesStale: boolean,
    coinGeckoPricesLoaded: boolean,
    coinGeckoCurrencies: { [index: string]: CoinGeckoCurrencyResponse } | null,
    coinGeckoCurrenciesLoaded: boolean,
    binancePrices: { [index: string]: string } | null,
    binancePricesLoaded: boolean,
    binanceCurrencies: { [index: string]: BinanceCurrencyResponse } | null,
    binanceCurrenciesLoaded: boolean,
    okxPrices: { [index: string]: string } | null,
    okxPricesLoaded: boolean,
    okxCurrencies: { [index: string]: OkxCurrencyResponse } | null,
    okxCurrenciesLoaded: boolean,
    monobankCurrencies: { [index: string]: FiatCurrency } | null,
    monobankRates: MonobankCurrencyResponse[] | null,
}

/** A wallet in the browser (MetaMask, Rabby…) as Settings shows it. */
export interface BrowserWalletView {
    wallet: BrowserWallet;
    /** it is in this browser (false: connected in the open wallet, on another device) */
    here: boolean;
    /** it is connected in the open wallet */
    on: boolean;
    /** the accounts counted under it on this visit, as the dashboard counts them: those it gives, or until it
     *  answers, those it gave last time */
    given: string[];
    switch: WalletSwitch;
}

/** Where the balances come from: the integrations, the wallets in the browser and the addresses, and their refresh. */
export interface SourcesProps {
    /** every holding the dashboard shows: manual plus connected integrations */
    allAssets: AssetDTO[],
    refresh: RefreshControls,
    /** the switches of the integrations with keys (a wallet's in the browser: browserWallets) */
    integrationSwitches: IntegrationSwitches,
    /** save the keys of an integration that is off, asking nobody; it is switched on apart from that */
    saveIntegrationKeys: (name: string, keys: Keys) => void,
    removeIntegrationKeys: (name: string) => void,
    /** the wallets in this browser, and those connected that aren't here: MetaMask first, then by name (Settings
     *  lists the connected ones first) */
    browserWallets: BrowserWalletView[],
    /** those in this browser have been looked for (false for a moment as the page opens) */
    walletsSearched: boolean,
    /** put an address on the wallet's list, or rename one on it; `name`: none, it is called by itself */
    saveAddress: (address: string, name: string | null) => void,
    /** take an address that no wallet in the browser gives off this wallet */
    removeMetaMaskAddress: (address: string) => void,
    /** search all the tokens of the EVM addresses now, not waiting for the day's rest to end */
    searchAllMetaMaskTokens: () => void,
}

/** How the dashboard shows them: the wallet's view settings and its balance history. */
export interface ViewProps {
    hideAmounts: boolean,
    toggleHideAmounts: () => void,
    /** the currency the dashboard's sums are shown in: the wallet's setting (UserSettings.totalCurrency),
     *  restored with its backups */
    totalCurrency: CurrencyPick,
    setTotalCurrency: (currency: CurrencyPick) => void,
    /** Allocation's chart: 'change', 'tree', 'pie' (the donut) or 'history'; the wallet's setting (UserSettings.chartView) */
    firstPageChartView: string,
    setFirstPageChartView: (view: string) => void,
    /** the period the change of the total is shown for (see totalChange): the wallet's setting */
    changePeriod: string,
    setChangePeriod: (period: string) => void,
    /** the period of Allocation's change view: the wallet's setting */
    allocationPeriod: string,
    setAllocationPeriod: (period: string) => void,
    /** what the History view draws ('total', 'type', 'currency', 'holding', see historySeries): the wallet's setting */
    historyKind: string,
    setHistoryKind: (kind: string) => void,
    /** the wallet's balance history on this device (a made-up one in the demo); null until it is read, empty
     *  where none is kept here or it can't be read */
    totalHistory: BalanceHistory | null,
    /** the history is the wallet's own, kept here and read: it grows while the wallet is open, so the History
     *  and Heatmap views are offered before it has enough for them, saying when it will (see viewWait) */
    historyGrows?: boolean,
    /** deletes the point of the history at `at` (from the History view); none in the demo, or where no history
     *  is kept here */
    deleteHistoryPoint?: (at: number) => Promise<void>,
}

/** All the app gives its screens (ColdWallet makes it). A screen takes only the part it reads: a group
 *  above, or `Pick<Props, ...>` of the fields. */
export default interface Props extends WalletProps, StartProps, MarketProps, SourcesProps, ViewProps {}
