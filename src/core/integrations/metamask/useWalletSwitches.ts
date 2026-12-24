import {useEffect, useRef, useState} from "react";
import type {BrowserWallet} from "../../domain/AssetDTO";

/** What a wallet in the browser says when asked for its accounts: it gave some; it didn't (turned down, or none); or
 *  it has been asking since before (a request left open in it, also one from before the page was reloaded) and
 *  doesn't ask twice: what the user answers there comes as its accounts, by themselves. */
export type WalletAnswer = 'given' | 'refused' | 'asking';

/** The switch of a wallet in the browser, the same wherever it is shown. */
export interface WalletSwitch {
    /** it is waited for: it has to be opened and its accounts allowed */
    asking: boolean;
    /** it was turned down the last time */
    refused: boolean;
    /** on: it is on once it gives its accounts. Off: at once; while it is asking, that is called off. */
    turn(on: boolean): void;
    /** what was said of the last time has been seen */
    forgetRefusal(): void;
}

/** `wallet`: the open wallet of this app it is waited for in; null: it isn't */
type Wait = { wallet: string | null, refused: boolean };
const IDLE: Wait = {wallet: null, refused: false};

/**
 * Switches the wallets in the browser (MetaMask, Rabby…) on and off in the open wallet, each on its own. One is on only
 * with its accounts to read, so it waits for them, for as long as it takes: whatever is open or changed here
 * meanwhile, as long as it is the same wallet of this app, open. Called off, locked or with another wallet opened,
 * accounts allowed later don't switch it on.
 */
export default function useWalletSwitches({walletId, accounts, connect, save, sample = false}: {
    /** the open wallet's (a locked one has none of its own) */
    walletId: string | null,
    /** those each gives this site now, by its key */
    accounts: { [key: string]: string[] | undefined },
    connect: (key: string) => Promise<WalletAnswer>,
    /** save whether it is on, over the wallet as it is now */
    save: (wallet: BrowserWallet, on: boolean) => void,
    /** the demo's: there is nothing to connect */
    sample?: boolean,
}): (wallet: BrowserWallet) => WalletSwitch {
    const [waits, setWaits] = useState<{ [key: string]: Wait & { of: BrowserWallet } }>({});
    const change = (of: BrowserWallet, to: (was: Wait) => Wait) => setWaits((all) => {
        const was = all[of.key] ?? IDLE;
        const next = to(was);
        return next === was ? all : {...all, [of.key]: {...next, of}};
    });
    /** the requests made of each: the number of the last one, and how many are unanswered */
    const asked = useRef(new Map<string, { last: number, open: number }>());

    // said of the wallet it was asked in only
    const walletWas = useRef(walletId);
    useEffect(() => {
        if (walletWas.current === walletId) return;
        walletWas.current = walletId;
        setWaits((all) => Object.fromEntries(Object.entries(all).map(([key, w]) => [key, {...w, refused: false}])));
    }, [walletId]);

    const isGiven = (key: string) => !!accounts[key]?.length;
    const given = Object.keys(waits).filter(isGiven).join('\n');
    useEffect(() => {
        Object.values(waits).forEach((w) => {
            if (w.wallet === null) return;
            if (w.wallet !== walletId) { change(w.of, () => IDLE); return; }
            if (!isGiven(w.of.key)) return;
            change(w.of, () => IDLE);
            save(w.of, true);
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [waits, walletId, given]);

    const ask = async (wallet: BrowserWallet) => {
        const requests = asked.current.get(wallet.key) ?? {last: 0, open: 0};
        asked.current.set(wallet.key, requests);
        const turn = ++requests.last;
        requests.open++;
        const answer = await connect(wallet.key);
        requests.open--;
        if (answer !== 'refused') return;
        // turned down: said of what is waited for now, not of an earlier request while a later one is open
        if (turn !== requests.last && requests.open) return;
        change(wallet, (w) => (w.wallet === null ? w : {wallet: null, refused: true}));
    };

    return (wallet) => {
        const wait = waits[wallet.key] ?? IDLE;
        const asking = wait.wallet !== null && wait.wallet === walletId;
        return {
            asking,
            refused: wait.refused && !isGiven(wallet.key), // (allowed there since: it can be switched on)
            turn: (on) => {
                if (sample) { save(wallet, on); return; }
                change(wallet, () => ({wallet: on ? walletId : null, refused: false}));
                if (on && !isGiven(wallet.key)) void ask(wallet);
                if (!on && !asking) save(wallet, false); // (called off: it is off)
            },
            forgetRefusal: () => change(wallet, (w) => (w.refused ? {...w, refused: false} : w)),
        };
    };
}
