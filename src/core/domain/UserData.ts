import AssetDTO from "./AssetDTO";
import {MetaMaskAccount} from "../integrations/metamask/MetaMaskWallet";
import type {CurrencyPick} from "./currencyKind";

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
    // when it was connected (none: before this was kept), see BrowserWalletSettingsData
    since?: number,
    // Hide MetaMask holdings worth < $0.01 (dust / price-less scam tokens). Default ON: a missing
    // field is read as `true` (see `!== false` at the read sites), so existing users get it too.
    hideSmallAssets?: boolean,
}

/** A wallet in the browser other than MetaMask that is connected (see browserWallets). */
export interface BrowserWalletSettingsData {
    /** what it called itself then: shown until it announces itself again, or where it isn't */
    name: string,
    /** when it was connected: an address several wallets give is counted under the one connected first */
    since: number,
}

/** An address whose balances the wallet reads from public nodes (see walletAddresses). Kept with the
 *  wallet, in its backups. */
export interface TrackedAddress {
    /** the kind of address: an EVM one (Ethereum, Base, Arbitrum…), Tron's, TON's, Bitcoin's, Litecoin's (a key
     *  that may be either's is read on both, and is Bitcoin's here until its history is found on Litecoin alone:
     *  see readUtxo), Solana's */
    network: 'evm' | 'tron' | 'ton' | 'bitcoin' | 'litecoin' | 'solana';
    /** as it is kept (see chainAddresses.keptAddress): EVM in lower case, Tron and Solana as written, TON as UQ…; a
     *  Bitcoin or Litecoin one as written (bech32 in lower case), a key as its text (see utxoKeys) */
    address: string;
    /** what it is called, when it was given a name */
    name?: string;
    /** when it was added (0: before this was kept) */
    addedAt: number;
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

    /** The currency the dashboard's sums are shown in (see ui/money); none, or one this version can't
     *  show, is USD. Kept with the wallet, so a backup restored elsewhere shows them the same way. */
    totalCurrency?: CurrencyPick;

    /** How the dashboard shows the wallet, kept with it like the currency: Allocation's chart ('change',
     *  'tree', 'pie', the donut, or 'history'), the period of the change of the total and of the change view's
     *  ('24h', '7d'…, see totalChange), what the History view draws ('total', 'type', 'currency', 'holding',
     *  see historySeries). One this version doesn't know is the default; a period there is no history for
     *  yet is shown as the nearest there is (see shownChange). */
    chartView?: string;
    changePeriod?: string;
    allocationPeriod?: string;
    historyKind?: string;

    /** The wallets in the browser that are connected, besides MetaMask: by their key as a source ('wallet:io.rabby').
     *  One switched off isn't there. */
    browserWallets?: { [key: string]: BrowserWalletSettingsData };

    /** The wallet's addresses, one list: those a wallet in the browser gave and those added by hand. Each is counted
     *  once: under such a wallet where that is on and gives it on this device, else as an address of its own (see
     *  walletAddresses). Older wallets kept MetaMask's in `metaMask.accounts`: those are read as on this
     *  list, and moved onto it the first time it changes. */
    addresses?: TrackedAddress[];
}

/** The settings with these values; the same object when they are all so already (nothing to save then). */
export function withSettings(userData: UserData, values: Partial<UserSettings>): UserData {
    const settings = userData.settings ?? new UserSettings();
    const changed = (Object.keys(values) as (keyof UserSettings)[]).some((key) => settings[key] !== values[key]);
    return changed ? {...userData, settings: {...settings, ...values}} : userData;
}

/** A change of the wallet: from its data as it is at that moment to what it becomes. Never from a copy taken
 *  earlier: that would undo whatever was changed since. Returning the same object changes nothing. */
export type UserDataChange = (now: UserData) => UserData;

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

    /** The key this wallet's balance history is encrypted with (random, base64; see historyStore). Unlike
     *  the cache key it is part of the wallet's backups, so a restored wallet goes on with its history.
     *  Added the first time the wallet opens without one. */
    historyKey?: string;

    /** The date of the Terms of Use and the Privacy Policy this wallet's user agreed to, or was last told of
     *  (see termsDate). None, or an earlier one than those in force: the wallet is told of the change once. */
    terms?: string;

    /** Set on a demo wallet's data: a backup made in the demo says so inside what is encrypted too,
     *  so it can't pass for a real wallet's (see parseBackupToken). */
    demo?: true;
}
