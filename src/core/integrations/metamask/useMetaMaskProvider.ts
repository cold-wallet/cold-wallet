// integrations/metamask/useMetaMaskProvider.ts — MetaMask on this device: whether it is here, the accounts it gives
// this site (followed as they change, and those it gave last time), and asking it for them (see useMetaMaskLoader).
import {useEffect, useRef, useState} from "react";
import useLatest from "../../utils/useLatest";
import detectEthereumProvider from "@metamask/detect-provider";
import {MetaMaskWallet} from "./MetaMaskWallet";
import StorageFactory from "../../domain/StorageFactory";
import type {MetaMaskAnswer} from "./useMetaMaskSwitch";
import {errorKind} from "../../utils/errorKind";

/** MetaMask's answer to a request while the site's earlier one is still open in it (EIP-1474: resource
 *  unavailable) */
const ALREADY_ASKING = -32002;

export default function useMetaMaskProvider(
    storageFactory: StorageFactory,
    /** false in the demo: the MetaMask extension is never asked anything (not even which account is
     *  connected), and no site permission is given to it */
    providerAllowed: boolean,
) {
    const [hasProvider, setHasProvider] = useState<boolean>(false)
    const [wallet, setWallet] = useState({} as MetaMaskWallet)
    // The accounts MetaMask gave this site the last time it was asked, on this device (kept with the wallet's
    // balances here, not in its backups): until it answers on this visit, its addresses are counted under
    // it as they were, not shown as addresses of their own for a moment and then moved.
    const [lastGiven, setLastGiven] = storageFactory.createStorage<string[]>("metamaskGiven", () => [])
    const [answered, setAnswered] = useState(false)

    // (asked once, as it starts: see useLatest)
    const allowed = useLatest(providerAllowed)
    useEffect(() => {
        const refreshAccounts = (accounts: unknown) => {
            setAnswered(true)
            if (Array.isArray(accounts) && accounts.length > 0) {
                updateWallet(accounts)
            } else {
                // if length 0, user is disconnected (a balance still on its way for the last accounts stays out)
                walletAsked.current++
                setWallet({} as MetaMaskWallet)
            }
        }

        const refreshChain = (chainId: string) => {
            setWallet((wallet) => ({...wallet, chainId}))
        }

        // closed before MetaMask is found (React runs each effect twice in development): that run follows
        // and asks nothing, as its cleanup has nothing left to remove then
        let closed = false
        const getProvider = async () => {
            if (!allowed.current) return
            const provider = await detectEthereumProvider({silent: true})
            if (closed) return
            setHasProvider(Boolean(provider))
            const ethereum = window.ethereum
            if (!provider || !ethereum) return
            // followed first: whatever the first ask comes to, the accounts it gives later come in
            ethereum.on('accountsChanged', refreshAccounts)
            ethereum.on("chainChanged", refreshChain)
            // (one that fails, MetaMask busy with another request, is as none given)
            const accounts = await Promise.resolve()
                .then(() => ethereum.request({method: 'eth_accounts'}))
                .catch(() => [])
            if (!closed) refreshAccounts(accounts)
        }

        getProvider()
            .catch(e => console.warn('metamask: could not ask for its accounts:', errorKind(e)))
            // however it went (none on this device, none allowed here, a failure), MetaMask has had its say:
            // what it gave last time no longer stands in for it
            .finally(() => { if (!closed) setAnswered(true) })

        return () => {
            closed = true
            window.ethereum?.removeListener('accountsChanged', refreshAccounts)
            window.ethereum?.removeListener("chainChanged", refreshChain)
        }
    }, [allowed])

    // The accounts are what is read: taken at once. The balance and chain only come along, asked of the
    // network MetaMask is on, which may answer late or not at all (a custom one whose node is down).
    const walletAsked = useRef(0);
    const updateWallet = async (accounts: string[]) => {
        const asked = ++walletAsked.current;
        setWallet((wallet) => ({...wallet, accounts}))
        const ethereum = window.ethereum
        if (!ethereum) return // (asked only once MetaMask is found)
        const ask = (method: string, params?: unknown[]) =>
            ethereum.request<string>({method, params}).catch(() => undefined)
        const [rawBalance, chainId] = await Promise.all([ask("eth_getBalance", [accounts[0], "latest"]), ask("eth_chainId")])
        if (asked !== walletAsked.current) return // other accounts came meanwhile: theirs is the wallet
        const balance = rawBalance === undefined ? "" : formatBalance(rawBalance)
        const newWallet = {accounts, balance, chainId} as MetaMaskWallet;
        setWallet(newWallet)
    }

    /** Ask MetaMask for its accounts. Refused without MetaMask on this device (or in the demo) too. */
    const handleConnect = async (): Promise<MetaMaskAnswer> => {
        if (!providerAllowed || !window.ethereum) return 'refused'
        try {
            const accounts = await window.ethereum.request<string[] | null>({method: "eth_requestAccounts"})
            if (!accounts?.length) return 'refused'
            void updateWallet(accounts) // the accounts are set at once; the rest comes when it comes
            return 'given'
        } catch (err) {
            return (err as { code?: unknown } | null)?.code === ALREADY_ASKING ? 'asking' : 'refused'
        }
    }

    return {hasProvider, wallet, lastGiven, setLastGiven, answered, handleConnect};
}

export const formatBalance = (rawBalance: string) => {
    return String(parseInt(rawBalance) / 1000000000000000000)
}
