import {useEffect, useRef, useState} from "react";

/** What MetaMask says when asked for its accounts: it gave some; it didn't (turned down, or none); or it has
 *  been asking since before (a request left open in it, also one from before the page was reloaded) and
 *  doesn't ask twice: what the user answers there comes as its accounts, by themselves. */
export type MetaMaskAnswer = 'given' | 'refused' | 'asking';

/** MetaMask's switch in this wallet, the same wherever it is shown. */
export interface MetaMaskSwitch {
    /** it is waited for: MetaMask has to be opened and its accounts allowed */
    asking: boolean;
    /** it was turned down the last time */
    refused: boolean;
    /** on: it is on once MetaMask gives its accounts. Off: at once; while it is asking, that is called off. */
    turn(on: boolean): void;
    /** what was said of the last time has been seen */
    forgetRefusal(name?: string): void;
}

/**
 * Switches MetaMask on and off in the wallet. It is on only with MetaMask's accounts to read, so it waits for
 * them, for as long as it takes: whatever is open or changed here meanwhile, as long as it is the same
 * wallet, open. Called off, locked or with another wallet opened, accounts allowed later don't switch it on.
 */
export default function useMetaMaskSwitch({walletId, accounts, connect, save, sample = false}: {
    /** the open wallet's (a locked one has none of its own) */
    walletId: string | null,
    /** those MetaMask gives this site now */
    accounts: string[] | undefined,
    connect: () => Promise<MetaMaskAnswer>,
    /** save whether it is on, over the wallet as it is now */
    save: (on: boolean) => void,
    /** the demo's: there is nothing to connect */
    sample?: boolean,
}): MetaMaskSwitch {
    /** the wallet it is waited for in */
    const [waiting, setWaiting] = useState<{ wallet: string | null, refused: boolean }>({wallet: null, refused: false});
    /** the requests made: the number of the last one, and how many are unanswered */
    const asked = useRef({last: 0, open: 0});

    // said of the wallet it was asked in only
    const walletWas = useRef(walletId);
    useEffect(() => {
        if (walletWas.current === walletId) return;
        walletWas.current = walletId;
        setWaiting((w) => (w.refused ? {...w, refused: false} : w));
    }, [walletId]);

    const given = !!accounts?.length;
    useEffect(() => {
        if (waiting.wallet === null) return;
        if (waiting.wallet !== walletId) { setWaiting({wallet: null, refused: false}); return; }
        if (!given) return;
        setWaiting({wallet: null, refused: false});
        save(true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [waiting, walletId, given]);

    const ask = async () => {
        const turn = ++asked.current.last;
        asked.current.open++;
        const answer = await connect();
        asked.current.open--;
        if (answer !== 'refused') return;
        // turned down: said of what is waited for now, not of an earlier request while a later one is open
        if (turn !== asked.current.last && asked.current.open) return;
        setWaiting((w) => (w.wallet === null ? w : {wallet: null, refused: true}));
    };

    const asking = waiting.wallet !== null && waiting.wallet === walletId;
    return {
        asking,
        refused: waiting.refused && !given, // (allowed there since: it can be switched on)
        turn: (on) => {
            if (sample) { save(on); return; }
            setWaiting({wallet: on ? walletId : null, refused: false});
            if (on && !given) void ask();
            if (!on && !asking) save(false); // (called off: it is off)
        },
        forgetRefusal: () => setWaiting((w) => (w.refused ? {...w, refused: false} : w)),
    };
}
