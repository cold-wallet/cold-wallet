import type {BalanceHistory, HistoryBalance, HistoryPoint} from "../history/balanceHistory";

/** Where the wallet's balance history is kept on this device, encrypted with the wallet's own history
 *  key (`UserData.historyKey`). Each key has a history of its own: one wallet never reads, changes or
 *  replaces another one's. */
export interface HistoryStore {
    /** Keep a point (in place of one recorded moments ago, see withPoint). Rejects when it can't be kept.
     *  One at the device's time (`unsure`) thins nothing, as the device's clock may be ahead. */
    add(historyKey: string, point: HistoryPoint, balances: Map<string, HistoryBalance>): Promise<void>;

    /** Take away the point recorded at `at` (ms, as the point has it). Rejects when it can't be saved. */
    remove(historyKey: string, at: number): Promise<void>;

    /** Everything recorded with this key, oldest first. */
    read(historyKey: string): Promise<BalanceHistory>;
}
