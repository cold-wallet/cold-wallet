// integrations/metamask/networkRefusal.ts — did the network's nodes refuse a read (too many requests, no
// connection, a server error), or did the token's contract answer it with an error? The first is asked again;
// the second is an answer: that contract has no balance to give. And how long a network that refused rests.
import {
    BaseError, ContractFunctionExecutionError, ExecutionRevertedError, HttpRequestError, RpcError, RpcRequestError,
    TimeoutError,
} from "viem";

/** The nodes didn't give the answer. Many tokens are read by one request (multicall's `aggregate3`): when that
 *  request itself fails, none of them was read, whatever the error says. */
export function isNetworkRefusal(error: unknown): boolean {
    if (!(error instanceof BaseError)) return false;
    if (error instanceof ContractFunctionExecutionError && error.functionName === 'aggregate3') return true;
    if (error.walk((e) => e instanceof ExecutionRevertedError) instanceof ExecutionRevertedError) return false;
    return !!error.walk((e) => e instanceof HttpRequestError || e instanceof TimeoutError
        || e instanceof RpcRequestError || e instanceof RpcError);
}

const FIRST_REST_MS = 10_000;
const LONGEST_REST_MS = 10 * 60_000;

/** The networks that refused lately, each resting before it is asked again: longer each time it refuses
 *  everything. */
export class RestingNetworks {
    private readonly rests = new Map<number, { until: number, times: number }>();

    isResting(chainId: number, now: number): boolean {
        const rest = this.rests.get(chainId);
        // (a rest further ahead than the longest: the clock was set back)
        return !!rest && now < rest.until && rest.until - now <= LONGEST_REST_MS;
    }

    /** `partly`: some of what was asked with it was answered, so it is only busy */
    refused(chainId: number, now: number, partly: boolean) {
        const times = partly ? 1 : (this.rests.get(chainId)?.times ?? 0) + 1;
        this.rests.set(chainId, {until: now + Math.min(FIRST_REST_MS * 2 ** (times - 1), LONGEST_REST_MS), times});
    }

    answered(chainId: number) {
        this.rests.delete(chainId);
    }

    /** how many times in a row it refused everything */
    timesRefused(chainId: number): number {
        return this.rests.get(chainId)?.times ?? 0;
    }
}
