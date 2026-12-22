// components/dialogs/settingsNav.ts — where Settings is: the view open in it and the security window over it. Kept by
// SettingsDialog while it is open, so it goes with it: Settings opens at its start each time (or where it was asked
// to open), and nothing of a view left half done is there the next time.
import type { Dispatch, SetStateAction } from 'react';
import type Props from '../Props';
import type { PinSaved } from '../Props';

/** The view Settings opens at: its start (null), a backup's Export or Import. */
export type SettingsStart = 'export' | 'import' | null;

export interface SettingsNav {
    /** the integration open in it ('addresses' and 'metamask' too), or none */
    integrationWindowNameSelected: string | null,
    setIntegrationWindowNameSelected: Dispatch<SetStateAction<string | null>>,
    /** a backup's Export or Import is open */
    importOrExportSettingRequested: string | null,
    setImportOrExportSettingRequested: Dispatch<SetStateAction<string | null>>,
    /** Change PIN (or Set a PIN) is open in place of it */
    pinCodeSettingsRequested: boolean,
    setPinCodeSettingsRequested: Dispatch<SetStateAction<boolean>>,
    /** the PIN was just saved: Settings says so ('changed': older backups keep the PIN they were made
     *  with; 'set': the first one, what it adds); false otherwise */
    pinChanged: PinSaved,
    setPinChanged: Dispatch<SetStateAction<PinSaved>>,
    /** Pass-phrase is open in place of it */
    passPhraseSettingsRequested: boolean,
    setPassPhraseSettingsRequested: Dispatch<SetStateAction<boolean>>,
    /** a pass-phrase was just set from Export: the export screen it returned to says so */
    passPhraseJustSet: boolean,
    setPassPhraseJustSet: Dispatch<SetStateAction<boolean>>,
    /** Passkeys is open in place of it */
    passkeySettingsRequested: boolean,
    setPasskeySettingsRequested: Dispatch<SetStateAction<boolean>>,
    /** close Settings, whatever is open in it */
    closeSettings: () => void,
}

/** What Settings and its views read of the app. */
export type SettingsAppProps = Pick<Props,
    // the wallet, and the ways it opens
    | 'userData' | 'changeUserData' | 'userDataHolder' | 'isDemoMode' | 'demoPage' | 'makeBackup'
    | 'importWallet' | 'importWalletWithPasskey'
    | 'vaultInfo' | 'verifyPin' | 'setWalletPin' | 'verifyPassPhrase' | 'setPassPhrase'
    | 'passkeysHere' | 'verifyPasskey' | 'addPasskey' | 'removePasskey'
    // the integrations, MetaMask and the addresses
    | 'integrationSwitches' | 'saveIntegrationKeys' | 'removeIntegrationKeys' | 'refresh' | 'allAssets'
    | 'metaMaskSettingsEnabled' | 'metaMaskHasProvider' | 'metaMaskSwitch' | 'metaMaskWallet' | 'metaMaskGiven'
    | 'saveAddress' | 'removeMetaMaskAddress' | 'searchAllMetaMaskTokens'
    // the addresses' sums
    | 'priceService' | 'pricePending' | 'totalCurrency' | 'hideAmounts'>;

/** What the views of Settings are given: the app's, and where Settings is. Each view takes the part it reads. */
export type SettingsProps = SettingsAppProps & SettingsNav;
