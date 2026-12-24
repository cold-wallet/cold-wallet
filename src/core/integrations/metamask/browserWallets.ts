// integrations/metamask/browserWallets.ts — the wallets in this browser: extensions (MetaMask, Rabby, Coinbase
// Wallet…), or the one whose own browser the page is open in. Each announces itself to the page (EIP-6963) with its
// name, its icon and a provider of its own; nothing is asked of any of them to find it. Which of them are connected is
// kept with the wallet's settings: MetaMask's in `metaMask`, the others' in `browserWallets`.
import {METAMASK_WALLET, type BrowserWallet} from "../../domain/AssetDTO";
import type {UserSettings} from "../../domain/UserData";
import {isBrowserWallet, METAMASK, WALLET_SOURCE} from "../../refresh/scopeKeys";

/** A wallet found in this browser. */
export interface FoundWallet {
    wallet: BrowserWallet;
    provider: EthereumProvider;
}

/** What MetaMask announces itself as: the extension, and its app's own browser. */
const METAMASK_IDS = ['io.metamask', 'io.metamask.mobile'];
/** A wallet's identifier: its site's name, reversed ("io.rabby"). */
const IDENTIFIER = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const MAX_IDENTIFIER = 100;
const MAX_NAME = 40;
/** An icon is a picture inside its address: one from a server would tell it of the visit. */
const ICON = /^data:image\/(png|svg\+xml|webp|jpeg|gif)[;,]/i;
const MAX_ICON = 200_000;

/** One that announces nothing, found the old way: as `window.ethereum`. */
export const UNNAMED_WALLET: BrowserWallet = {key: WALLET_SOURCE + 'browser', name: 'Browser wallet'};

/** A name as it is shown: one line, without characters that don't show (they could turn the text around). */
export const walletName = (name: unknown): string => typeof name === 'string'
    ? Array.from(name.replace(/\p{Cf}/gu, '').replace(/[\s\p{C}]+/gu, ' ').trim()).slice(0, MAX_NAME).join('').trim() : '';

/** The wallet that announces itself so; null: it isn't one that can be told from the others. */
export function announcedWallet(info: unknown): BrowserWallet | null {
    const {rdns, name, icon} = (info ?? {}) as { rdns?: unknown, name?: unknown, icon?: unknown };
    const id = typeof rdns === 'string' ? rdns.trim().toLowerCase() : '';
    if (METAMASK_IDS.includes(id)) return METAMASK_WALLET;
    if (id.length > MAX_IDENTIFIER || !IDENTIFIER.test(id)) return null;
    const wallet: BrowserWallet = {key: WALLET_SOURCE + id, name: walletName(name) || id};
    if (typeof icon === 'string' && icon.length <= MAX_ICON && ICON.test(icon.trim())) wallet.icon = icon.trim();
    return wallet;
}

/** how long the wallets are given to announce themselves before `window.ethereum` is taken for the only one */
const ANNOUNCE_MS = 200;
/** how long `window.ethereum` may take to come (an app's own browser may add it after the page has started) */
const LATE_MS = 3000;

const canBeAsked = (provider: unknown): provider is EthereumProvider =>
    !!provider && typeof (provider as EthereumProvider).request === 'function';

/**
 * Finds the wallets in this browser, asking nothing of them. `found` is told of all of them each time another one
 * comes; `searched`, once those that were to come have. What it returns stops the search.
 */
export function findBrowserWallets(found: (wallets: FoundWallet[]) => void, searched: () => void): () => void {
    let stopped = false;
    const announced = new Map<string, FoundWallet>();
    const onAnnounce = (event: Event) => {
        const {info, provider} = (event as CustomEvent<{ info?: unknown, provider?: unknown } | null>).detail ?? {};
        const wallet = announcedWallet(info);
        // (the same one announces itself again whenever a page asks)
        if (!wallet || !canBeAsked(provider) || announced.has(wallet.key)) return;
        announced.set(wallet.key, {wallet, provider});
        found([...announced.values()]);
    };
    window.addEventListener('eip6963:announceProvider', onAnnounce);
    window.dispatchEvent(new Event('eip6963:requestProvider'));

    // One that announces nothing (an old extension, some apps' own browsers). Not where another did: `window.ethereum`
    // is one of those then.
    let timer: ReturnType<typeof setTimeout>;
    const takeUnannounced = () => {
        const provider = window.ethereum;
        if (!announced.size && canBeAsked(provider)) found([{wallet: provider.isMetaMask ? METAMASK_WALLET : UNNAMED_WALLET, provider}]);
        searched();
    };
    const soon = () => { clearTimeout(timer); timer = setTimeout(takeUnannounced, ANNOUNCE_MS); };
    if (announced.size) queueMicrotask(() => { if (!stopped) searched(); });
    else if (window.ethereum) soon();
    else {
        window.addEventListener('ethereum#initialized', soon, {once: true});
        timer = setTimeout(takeUnannounced, LATE_MS);
    }
    return () => {
        stopped = true;
        clearTimeout(timer);
        window.removeEventListener('eip6963:announceProvider', onAnnounce);
        window.removeEventListener('ethereum#initialized', soon);
    };
}

/** The wallets connected in these settings, in the order they were: an address several of them give is counted
 *  under the first. (MetaMask connected before this was kept: before the others.) */
export function connectedWallets(settings: UserSettings | null | undefined): BrowserWallet[] {
    const others = settings?.browserWallets;
    const all: { wallet: BrowserWallet, since: number }[] = [];
    if (settings?.metaMask?.enabled) all.push({wallet: METAMASK_WALLET, since: +(settings.metaMask.since ?? 0) || 0});
    // (what isn't a wallet's, in an edited backup, is passed by)
    if (others && typeof others === 'object') Object.entries(others).forEach(([key, saved]) => {
        if (key === METAMASK || !isBrowserWallet(key) || !saved || typeof saved !== 'object') return;
        all.push({wallet: {key, name: walletName(saved.name) || key.slice(WALLET_SOURCE.length)}, since: +saved.since || 0});
    });
    return all.sort((a, b) => a.since - b.since).map((w) => w.wallet);
}

/** The settings with this wallet connected, or not. */
export function withWalletConnected(settings: UserSettings, wallet: BrowserWallet, on: boolean, now: number): UserSettings {
    if (wallet.key === METAMASK) return {...settings, metaMask: {...settings.metaMask, enabled: on, ...(on ? {since: now} : {})}};
    const {[wallet.key]: _was, ...others} = settings.browserWallets ?? {};
    void _was;
    return {...settings, browserWallets: on ? {...others, [wallet.key]: {name: wallet.name, since: now}} : others};
}
