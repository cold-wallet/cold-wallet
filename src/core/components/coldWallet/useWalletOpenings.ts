// components/coldWallet/useWalletOpenings.ts — what happens as a wallet opens, locks, or another takes its place:
// a new wallet created, a backup imported, the balances loaded anew, the "Add asset" window of a wallet just made.
import {type Dispatch, type SetStateAction, useEffect, useRef, useState} from 'react';
import UserData from '../../domain/UserData';
import type {ImportedWallet} from '../../services/storedWallet';
import type {PasskeyCandidate} from '../../services/passkey';
import type {RefreshTracker} from '../../refresh/useRefreshTracker';
import uuidGenerator from '../../utils/uuidGenerator';
import {TERMS_DATE} from '../../domain/termsDate';

export default function useWalletOpenings({
    locked, loggedIn, walletId, forgottenCount, balancesActive, demoPage, refreshTracker, setStartingOver,
    createStoredWallet, createStoredWalletWithPasskey, importStoredWallet, importStoredWalletWithPasskey,
    loadBalances, dropBalances,
}: {
    /** the wallet is locked (its PIN is asked for) */
    locked: boolean,
    loggedIn: boolean,
    /** the id of the wallet open */
    walletId: string | null,
    /** counts the wallets forgotten because their stored copy was cleared (see useUserDataService) */
    forgottenCount: number,
    /** the balances may load (see loadingUserDataAllowed) */
    balancesActive: boolean,
    /** the demo page */
    demoPage: boolean,
    refreshTracker: RefreshTracker,
    setStartingOver: Dispatch<SetStateAction<boolean>>,
    createStoredWallet: (data: UserData, pin: string) => Promise<void>,
    createStoredWalletWithPasskey: (data: UserData, pending?: PasskeyCandidate) => Promise<void>,
    importStoredWallet: (imported: ImportedWallet, pin?: string) => Promise<void>,
    importStoredWalletWithPasskey: (imported: ImportedWallet, pending?: PasskeyCandidate) => Promise<void>,
    /** fetches every integration's balances, with the settings of the wallet that is open */
    loadBalances: () => void,
    /** forgets every integration's balances: those of a wallet that another takes the place of */
    dropBalances: () => void,
}) {
    // The "Add asset" window opens by itself once, right after a new wallet is created; after that only when
    // asked for (the empty dashboard has its own "Add asset" button), so closing it always works.
    // the id of a wallet just created, whose first opening shows "Add asset"
    const addAssetAfterCreate = useRef<string | null>(null);
    // the wallet opened is that one: the dashboard opens with "Add asset" (until it says it did)
    const [addAssetFirst, setAddAssetFirst] = useState(false);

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
        dropBalances();
    }
    const createWallet = (pin: string) => createNewWallet((data) => createStoredWallet(data, pin));
    // (the passkey is asked for at once: nothing before it may wait, see createWalletWithPasskey)
    const createWalletWithPasskey = (pending?: PasskeyCandidate) => createNewWallet((data) => createStoredWalletWithPasskey(data, pending));

    // Exchange balances are fetched with the settings of the wallet that is open. After an unlock or
    // an import those settings change, so the next render (which has them) fetches once more.
    const [balancesReload, setBalancesReload] = useState(0);
    useEffect(() => {
        if (!balancesReload) return;
        loadBalances();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [balancesReload]);

    // An imported backup replaces the wallet: the previous one's cached balances go, and the
    // restored one's are fetched with its own settings. A demo backup restored in the demo keeps the
    // demo's sample balances: a backup holds none, and the samples are made once per demo.
    async function importWallet(imported: ImportedWallet, pin?: string) {
        await importStoredWallet(imported, pin);
        if (!demoPage) dropBalances();
        setBalancesReload((n) => n + 1);
    }
    async function importWalletWithPasskey(imported: ImportedWallet, pending?: PasskeyCandidate) {
        await importStoredWalletWithPasskey(imported, pending);
        dropBalances();
        setBalancesReload((n) => n + 1);
    }

    // Every lock (idle, the Lock button, a PIN changed in another tab) closes whatever was open:
    // settings, a backup token on screen, half-typed keys or amounts. Nothing typed survives it: what is
    // open is kept by the dashboard and the windows on it, which go as the lock screen comes.
    const wasLocked = useRef(locked);
    useEffect(() => {
        if (wasLocked.current === locked) return;
        wasLocked.current = locked;
        // nothing of the closed wallet keeps spinning, and its retries stop
        refreshTracker.reset();
        setStartingOver(false);
        if (locked) setAddAssetFirst(false);
        else setBalancesReload((n) => n + 1);
    }, [locked, refreshTracker, setStartingOver]);
    // A wallet forgotten because its stored copy was cleared: nothing of it stays on screen (an open
    // dialog, a half-filled form) for the next wallet to show (the start screen is a new one, see its key).
    const forgottenSeen = useRef(forgottenCount);
    useEffect(() => {
        if (forgottenSeen.current === forgottenCount) return;
        forgottenSeen.current = forgottenCount;
        refreshTracker.reset();
        setStartingOver(false);
        setAddAssetFirst(false);
    }, [forgottenCount, refreshTracker, setStartingOver]);
    // Balances wait for the doors to open and the saved ones to be read (see loadingUserDataAllowed):
    // load them as soon as that is allowed, for the wallet just opened (or imported) too.
    const wasBalancesActive = useRef(balancesActive);
    useEffect(() => {
        if (balancesActive && !wasBalancesActive.current && !locked) setBalancesReload((n) => n + 1);
        wasBalancesActive.current = balancesActive;
    }, [balancesActive]); // eslint-disable-line react-hooks/exhaustive-deps

    // Placed after the reset above, which a wallet replacing a locked one also triggers.
    useEffect(() => {
        const created = addAssetAfterCreate.current;
        if (!created || !loggedIn || locked) return;
        // whichever wallet opens next ends the wait: only the one just created gets the window
        addAssetAfterCreate.current = null;
        if (walletId === created) setAddAssetFirst(true);
    }, [loggedIn, locked, walletId]);

    return {
        createWallet, createWalletWithPasskey, importWallet, importWalletWithPasskey,
        /** changes each time the balances are fetched anew (see useBalanceHistory's `since`) */
        balancesReload,
        addAssetFirst,
        addAssetShown: () => setAddAssetFirst(false),
    };
}
