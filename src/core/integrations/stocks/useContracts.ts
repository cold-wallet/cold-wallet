// integrations/stocks/useContracts.ts — what an exchange has contracts on: its list, asked for once it is needed, at most
// weekly; the one saved serves on while a new one can't be had.
import {useRef} from "react";
import StorageFactory from "../../domain/StorageFactory";
import type ApiResponse from "../../domain/ApiResponse";

export const LISTS_TTL_MS = 7 * 24 * 3_600_000;
export const isYoung = (at: number) => { const age = Date.now() - at; return age >= 0 && age < LISTS_TTL_MS; };
/** a new list that didn't come, while the old one serves: asked for again after this */
const RETRY_MS = 5 * 60_000;
/** fewer than this is a broken answer, not the list (Binance has some 220, Gate some 470) */
const CONTRACTS_MIN = 50;

/** @returns the list; null: there is none, and it couldn't be had */
export default function useContracts(storageFactory: StorageFactory, key: string, fetchContracts: () => Promise<ApiResponse<string[]>>) {
    const [contracts, setContracts] = storageFactory.createStorageNullable<string[]>(key);
    const [contractsAt, setContractsAt] = storageFactory.createStorage<number>(key + "At", () => 0);
    const failedAt = useRef(0);
    return async (): Promise<string[] | null> => {
        const have = contracts?.length ? contracts : null;
        const justFailed = Math.abs(Date.now() - failedAt.current) < RETRY_MS;
        if (have && (isYoung(contractsAt) || justFailed)) return have;
        const list = await fetchContracts();
        if (!list.success || !list.result || list.result.length < CONTRACTS_MIN) {
            failedAt.current = Date.now();
            return have;
        }
        setContracts(list.result);
        setContractsAt(Date.now());
        return list.result;
    };
}
