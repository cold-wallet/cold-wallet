import type {BalanceHistory, HistoryBalance, HistoryPoint} from "../history/balanceHistory";

/** Where the wallet's balance history is kept on this device, encrypted with the wallet's own history
 *  key (`UserData.historyKey`). Each key has a history of its own: one wallet never reads, changes or
 *  replaces another one's. */
export interface HistoryStore {
    /** Keep a point (in place of one recorded moments ago, see withPoint). Rejects when it can't be kept.
     *  `sure`: its time is a server's (see historyClock); one that isn't thins nothing, as the device's clock
     *  may be ahead. */
    add(historyKey: string, point: HistoryPoint, balances: Map<string, HistoryBalance>, sure?: boolean): Promise<void>;

    /** Everything recorded with this key, oldest first. */
    read(historyKey: string): Promise<BalanceHistory>;
}
