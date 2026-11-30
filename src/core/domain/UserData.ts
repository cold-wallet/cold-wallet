import AssetDTO from "./AssetDTO";
import {MetaMaskAccount} from "../integrations/metamask/MetaMaskWallet";

export interface Integrations {
    [p: string]: IntegrationSettingsData,
}

export interface IntegrationSettingsData {
    enabled: boolean,
    apiKey: string,
    apiSecret: string,
    password: string | null,
    additionalSetting: string | null,
}

export interface MetaMaskIntegrationSettingsData {
    enabled: boolean,
    accounts: MetaMaskAccount,
    // Hide MetaMask holdings worth < $0.01 (dust / price-less scam tokens). Default ON: a missing
    // field is read as `true` (see `!== false` at the read sites), so existing users get it too.
    hideSmallAssets?: boolean,
}

export class UserSettings {
    constructor(
        public monobankIntegrationEnabled: boolean = false,
        public monobankIntegrationToken: string | null = null,
        public binanceIntegrationEnabled: boolean = false,
        public binanceIntegrationApiKey: string | null = null,
        public binanceIntegrationApiSecret: string | null = null,
        public okxIntegrationEnabled: boolean = false,
        public okxIntegrationApiKey: string | null = null,
        public okxIntegrationApiSecret: string | null = null,
        public okxIntegrationPassPhrase: string | null = null,
        public okxIntegrationSubAccountName: string | null = null,
        public integrations: Integrations = {},
        public metaMask: MetaMaskIntegrationSettingsData = {
            enabled: false,
            accounts: {} as MetaMaskAccount,
            hideSmallAssets: true,
        } as MetaMaskIntegrationSettingsData,
    ) {
    }
}

export default class UserData {
    constructor(
        public id: string | null = null,
        public settings: UserSettings = new UserSettings(),
        public assets: AssetDTO[] = [],
        public lastOnline: number = 0,
    ) {
    }

    /** The key this device's copy of the wallet's exchange balances and addresses is encrypted with
     *  (random, base64; see walletCache). Added the first time the wallet opens without one. */
    cacheKey?: string;

    /** Set on a demo wallet's data: a backup made in the demo says so inside what is encrypted too,
     *  so it can't pass for a real wallet's (see parseBackupToken). */
    demo?: true;
}
