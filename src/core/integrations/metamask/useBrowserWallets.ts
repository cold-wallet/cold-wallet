// integrations/metamask/useBrowserWallets.ts — the wallets in this browser (see browserWallets) and the addresses they
// give this site. A wallet is asked for them only once it is connected; then they are followed as they change. Those it
// gave last time are kept on this device (see useMetaMaskLoader).
import {useCallback, useEffect, useMemo, useRef, useState} from "react";
import useLatest from "../../utils/useLatest";
import type {BrowserWallet} from "../../domain/AssetDTO";
import StorageFactory from "../../domain/StorageFactory";
import type {WalletAnswer} from "./useWalletSwitches";
import {errorKind} from "../../utils/errorKind";
import {METAMASK} from "../../refresh/scopeKeys";
import {findBrowserWallets, type FoundWallet} from "./browserWallets";

/** A wallet's answer to a request while the site's earlier one is still open in it (EIP-1474: resource
 *  unavailable) */
const ALREADY_ASKING = -32002;

/** none given (one list, so that what is worked out of it isn't worked out again on every render) */
const NONE_GIVEN: string[] = [];

type Accounts = { [key: string]: string[] };
/** A wallet whose accounts are followed. */
interface Followed {
    provider: EthereumProvider;
    /** how many times it was heard from */
    heard: number;
    /** it says which accounts it gives */
    taken: (answer: unknown) => void;
    stop: () => void;
}
const accountsIn = (answer: unknown): string[] =>
    Array.isArray(answer) ? answer.filter((a): a is string => typeof a === 'string') : [];

export default function useBrowserWallets({storageFactory, allowed, connected, keep}: {
    storageFactory: StorageFactory,
    /** false in the demo: no wallet is looked for or asked anything, and no site permission is given to one */
    allowed: boolean,
    /** the wallets connected in the open wallet's settings */
    connected: BrowserWallet[],
    /** what they give may be kept on this device: the wallet is open (locked, its store keeps nothing) */
    keep: boolean,
}) {
    const [found, setFound] = useState<FoundWallet[]>([]);
    const [searched, setSearched] = useState(false);
    /** what each wallet gives now; none here: it hasn't answered on this visit, or wasn't asked */
    const [accounts, setAccounts] = useState<Accounts>({});
    // Those each gave the last time it was asked, on this device (kept with the balances here, not in the wallet's
    // backups): until it answers on this visit, its addresses are counted under it as they were, not shown as
    // addresses of their own for a moment and then moved. (MetaMask's have been kept by themselves since before there
    // were others.)
    const [metaMaskLast, setMetaMaskLast] = storageFactory.createStorage<unknown>("metamaskGiven", () => NONE_GIVEN);
    const [othersLast, setOthersLast] = storageFactory.createStorage<unknown>("walletsGiven", () => ({}));
    const lastOf = (key: string): string[] | null => {
        const last = key === METAMASK ? metaMaskLast : (othersLast as Accounts | null)?.[key];
        return Array.isArray(last) ? last : null;
    };

    // (asked once, as it starts: see useLatest)
    const search = useLatest(allowed);
    useEffect(() => {
        if (!search.current) { setSearched(true); return; }
        return findBrowserWallets(setFound, () => setSearched(true));
    }, [search]);

    const followed = useRef(new Map<string, Followed>());
    useEffect(() => {
        const all = followed.current;
        return () => { all.forEach((f) => f.stop()); all.clear(); };
    }, []);
    const follow = useCallback(({wallet: {key}, provider}: FoundWallet): Followed => {
        const before = followed.current.get(key);
        if (before?.provider === provider) return before;
        before?.stop();
        const taken = (answer: unknown) => {
            if (followed.current.get(key) !== it) return;
            it.heard++;
            setAccounts((now) => ({...now, [key]: accountsIn(answer)}));
        };
        const it: Followed = {
            provider, heard: 0, taken,
            stop: () => { followed.current.delete(key); try { provider.removeListener?.('accountsChanged', taken); } catch { /* gone */ } },
        };
        followed.current.set(key, it);
        try {
            provider.on?.('accountsChanged', taken);
        } catch (e) {
            console.warn('wallets: its changes can’t be followed:', errorKind(e));
        }
        return it;
    }, []);

    // The connected ones are asked, quietly: a wallet gives the accounts it was allowed to, or none.
    const on = connected.map((w) => w.key).join('\n');
    useEffect(() => {
        const keys = on.split('\n');
        found.filter((f) => keys.includes(f.wallet.key) && followed.current.get(f.wallet.key)?.provider !== f.provider).forEach((f) => {
            // followed first: whatever the first ask comes to, the accounts it gives later come in
            const it = follow(f);
            const {heard} = it;
            // (one that fails, the wallet busy with another request, is as none given)
            Promise.resolve().then(() => f.provider.request({method: 'eth_accounts'})).catch(() => [])
                .then((answer) => { if (it.heard === heard) it.taken(answer); });
        });
    }, [found, on, follow]);

    /** Ask a wallet for its accounts: it opens its own window. Refused by one that isn't here (or in the demo) too. */
    const connect = async (key: string): Promise<WalletAnswer> => {
        const here = found.find((f) => f.wallet.key === key);
        if (!allowed || !here) return 'refused';
        const it = follow(here);
        try {
            const given = accountsIn(await here.provider.request({method: 'eth_requestAccounts'}));
            if (!given.length) return 'refused';
            it.taken(given);
            return 'given';
        } catch (err) {
            return (err as { code?: unknown } | null)?.code === ALREADY_ASKING ? 'asking' : 'refused';
        }
    };

    /** the accounts counted under a wallet on this visit: those it gives, or until it answers, those it gave last
     *  time; none by one that isn't here */
    const givenBy = (key: string): string[] => {
        const isHere = found.some((f) => f.wallet.key === key);
        return (isHere ? accounts[key] : searched ? NONE_GIVEN : undefined) ?? lastOf(key) ?? NONE_GIVEN;
    };

    // what they answer is kept for next time
    const answers = connected.map(({key}) => ({key, given: givenBy(key)}))
        .filter(({key, given}) => given !== lastOf(key) && JSON.stringify(given) !== JSON.stringify(lastOf(key) ?? NONE_GIVEN));
    const news = JSON.stringify(answers);
    useEffect(() => {
        if (!keep || !answers.length) return;
        const others = answers.filter(({key, given}) => {
            if (key === METAMASK) setMetaMaskLast(given);
            return key !== METAMASK;
        });
        if (others.length) setOthersLast((was: unknown) => ({...(was as Accounts | null), ...Object.fromEntries(others.map((a) => [a.key, a.given]))}));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [news, keep]);

    const wallets = useMemo(() => found.map((f) => f.wallet), [found]);
    return {
        /** those found in this browser, connected or not */
        wallets,
        /** all that were to be found have been */
        searched,
        /** what each gives now, of those that have answered */
        accounts,
        givenBy,
        connect,
    };
}
