import {useEffect, useRef, useState} from "react";
import type {UserSettings} from "../domain/UserData";
import {ConnectAnswer, CONNECT_TIMEOUT_MS, Refusal} from "./connecting";
import {isSwitchedOn, Keys, sameKeys, savedKeys} from "./integrationKeys";
import {errorKind} from "../utils/errorKind";

/** The switches of the integrations with keys, the same wherever they are shown. */
export interface IntegrationSwitches {
    /** it is asked for its balances, to go on once they come */
    connecting(name: string): boolean;
    /** why it didn't go on the last time */
    refused(name: string): Refusal | null;
    /** On: once it answers with the keys saved. Off: at once; while it is asked, that is called off. */
    turn(name: string, on: boolean): void;
    /** what was said of the last time has been seen, or its keys changed; of all of them without a name */
    forgetRefusal(name?: string): void;
}

type Turns = Record<string, { turn: number } | { refused: Refusal }>;
const without = (turns: Turns, name: string): Turns => {
    if (!(name in turns)) return turns;
    const next = {...turns};
    delete next[name];
    return next;
};

/**
 * Switches the integrations on and off in the wallet (MetaMask has its own: useMetaMaskSwitch). "On" is saved only
 * with the first balances in hand, so one whose keys don't work is never on. It is waited for whatever is open or
 * changed here meanwhile, each on its own; called off, locked, with another wallet opened or with other keys, an
 * answer that comes later changes nothing.
 */
export default function useIntegrationSwitches({walletId, settings, connect, save, sample = false}: {
    /** the open wallet's (a locked one has none of its own) */
    walletId: string | null,
    settings: UserSettings,
    connect: (name: string, keys: Keys) => Promise<ConnectAnswer>,
    /** save whether it is on, over the wallet as it is now */
    save: (name: string, on: boolean) => void,
    /** the demo's: there is nothing to connect */
    sample?: boolean,
}): IntegrationSwitches {
    const [turns, setTurns] = useState<Turns>({});
    const last = useRef(0);
    /** what is waited for now: the number of each one's last turn */
    const awaited = useRef(new Map<string, number>());
    /** requests on their way, also those called off: pressed again with the same keys, the same one is waited for
     *  (some answer only once a minute) */
    const asked = useRef(new Map<string, { keys: Keys, wallet: string | null, answer: Promise<ConnectAnswer> }>());
    const now = useRef({walletId, settings, connect, save});
    now.current = {walletId, settings, connect, save};

    const walletWas = useRef(walletId);
    useEffect(() => {
        if (walletWas.current === walletId) return;
        walletWas.current = walletId;
        awaited.current.clear();
        asked.current.clear();
        setTurns({});
    }, [walletId]);
    useEffect(() => () => { awaited.current.clear(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const ask = (name: string, keys: Keys, wallet: string | null): Promise<ConnectAnswer> => {
        const before = asked.current.get(name);
        if (before && before.wallet === wallet && sameKeys(before.keys, keys)) return before.answer;
        let timer: ReturnType<typeof setTimeout>;
        const answer = Promise.race<ConnectAnswer>([
            now.current.connect(name, keys).catch((e: unknown): ConnectAnswer => {
                console.warn(`could not connect ${name}:`, errorKind(e));
                return {refused: 'failed'};
            }),
            new Promise((late) => { timer = setTimeout(() => late({refused: 'no-answer'}), CONNECT_TIMEOUT_MS); }),
        ]).finally(() => {
            clearTimeout(timer);
            if (asked.current.get(name)?.answer === answer) asked.current.delete(name);
        });
        asked.current.set(name, {keys, wallet, answer});
        return answer;
    };

    const switchOn = async (name: string) => {
        const turn = ++last.current;
        const wallet = now.current.walletId;
        const keys = savedKeys(now.current.settings, name);
        awaited.current.set(name, turn);
        setTurns((t) => ({...t, [name]: {turn}}));
        const answer = await ask(name, keys, wallet);
        if (awaited.current.get(name) !== turn || now.current.walletId !== wallet) return;
        awaited.current.delete(name);
        // (a backup of this same wallet restored meanwhile may have brought other keys)
        if (!sameKeys(savedKeys(now.current.settings, name), keys)) { setTurns((t) => without(t, name)); return; }
        if ('refused' in answer) { setTurns((t) => ({...t, [name]: answer})); return; }
        answer.take();
        now.current.save(name, true);
        setTurns((t) => without(t, name));
    };

    const of = (name: string) => (Object.prototype.hasOwnProperty.call(turns, name) ? turns[name] : undefined);
    return {
        connecting: (name) => { const t = of(name); return !!t && 'turn' in t; },
        refused: (name) => { const t = of(name); return t && 'refused' in t ? t.refused : null; },
        turn: (name, on) => {
            if (sample) { save(name, on); return; }
            if (on) {
                if (!awaited.current.has(name) && !isSwitchedOn(now.current.settings, name)) void switchOn(name);
                return;
            }
            const calledOff = awaited.current.delete(name);
            setTurns((t) => without(t, name));
            if (!calledOff) save(name, false); // (called off: it is off)
        },
        forgetRefusal: (name) => setTurns((t) => {
            const left = Object.fromEntries(Object.entries(t)
                .filter(([n, was]) => 'turn' in was || (name !== undefined && n !== name)));
            return Object.keys(left).length === Object.keys(t).length ? t : left;
        }),
    };
}
