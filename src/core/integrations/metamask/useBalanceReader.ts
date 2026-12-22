// integrations/metamask/useBalanceReader.ts — reading the balances asked (see balanceRequests) of the networks:
// tokens' and chains' own coins, a token's decimals once, and whether a coin the directory leaves out is the
// directory's coin of its symbol (see useMetaMaskLoader).
import {useRef} from "react";
import {getPublicClient, readContracts} from "@wagmi/core";
import {wagmiConfig} from '../../../wagmiConfig';
import {erc20Abi, formatUnits} from "viem";
import {AddressBalanceResult} from "./MetaMaskWallet";
import CoinGeckoCurrencyResponse from "../coingecko/CoinGeckoCurrencyResponse";
import {sameAsset} from "../coingecko/tokenIndex";
import coinGeckoApi from "../coingecko/apiClient";
import {coinGeckoFailed, coinGeckoTurn} from "../coingecko/gate";
import {isNetworkRefusal} from "./networkRefusal";
import {errorKind} from "../../utils/errorKind";
import type {BalanceRequest} from "./balanceRequests";

export const REDUCE_BATCH_SIZE_ERROR = "error, reduce batch size";

export default function useBalanceReader(coinGeckoCurrencies: { [symbol: string]: CoinGeckoCurrencyResponse } | null) {
    // ERC-20 decimals never change for a deployed contract, so resolve them once (lazily, only
    // for tokens the wallet actually holds) and reuse. Keyed chainId:contract (lowercased).
    const decimalsCache = useRef<Map<string, number>>(new Map());
    const decimalsKey = (chainId: number, token: string) => `${chainId}:${token.toLowerCase()}`;

    // Coins the directory leaves out that were found on the wallet: is each the same asset as the
    // directory's coin of its symbol ('same'), another coin that took the symbol ('other'), or can't
    // it be told because the directory's coin has no price ('unpriced')?
    // By the coin and the directory's coin it is judged against (that one can change: see coinChoice).
    const sameAssetVerdicts = useRef(new Map<string, 'same' | 'other' | 'unpriced'>());
    const verdictFor = (req: BalanceRequest) => {
        const mainId = coinGeckoCurrencies?.[req.symbol]?.id;
        return req.coinId && mainId ? sameAssetVerdicts.current.get(`${req.coinId}|${mainId}`) : undefined;
    };
    const judgeSameAsset = async (requests: BalanceRequest[]) => {
        const pairs: { coinId: string, mainId: string }[] = [];
        requests.forEach(({coinId, symbol}) => {
            const mainId = coinGeckoCurrencies?.[symbol]?.id;
            if (coinId && mainId && !sameAssetVerdicts.current.has(`${coinId}|${mainId}`)
                && !pairs.some(p => p.coinId === coinId && p.mainId === mainId)) pairs.push({coinId, mainId});
        });
        if (!pairs.length) return;
        // after the other requests to CoinGecko, not while it is asked to wait (see gate): asked next time
        if (!(await coinGeckoTurn())) return;
        const response = await coinGeckoApi.fetchUsdPricesById([...new Set(pairs.flatMap(p => [p.coinId, p.mainId]))]);
        if (!response.success || !response.result) {
            coinGeckoFailed();
            return; // asked again next time
        }
        const prices = response.result;
        pairs.forEach(p => {
            const verdict = sameAsset(prices, p.coinId, p.mainId);
            sameAssetVerdicts.current.set(`${p.coinId}|${p.mainId}`, verdict === undefined ? 'unpriced' : verdict ? 'same' : 'other');
        });
    };

    /** The balances, one for each request (null: not read), and which of the requests the network's nodes refused
     *  (`refused`: they are to be asked again; a contract's own error isn't one). */
    const fetchAllBalances = async (requests: BalanceRequest[]): Promise<{ results: Array<AddressBalanceResult | null>, refused: Set<number> }> => {
        const refused = new Set<number>();
        const tokenRequests = requests
            .map((req, index) => ({req, index}))
            .filter((r): r is { req: BalanceRequest & { token: `0x${string}` }, index: number } => !!r.req.token);

        // Phase A — balanceOf (raw bigint; detecting non-zero needs no decimals)
        const contracts = tokenRequests.map(({req}) => ({
            address: req.token,
            abi: erc20Abi,
            functionName: 'balanceOf',
            args: [req.address],
            chainId: req.chainId,
        }));

        let tokenResults;
        try {
            tokenResults = contracts.length ? await readContracts(wagmiConfig(), {contracts, allowFailure: true}) : [];
        } catch (e) {
            console.warn("Error fetching token balance:", errorKind(e))
            if (requests.length === 1) {
                return {results: [null], refused: new Set([0])};
            }
            throw new Error(REDUCE_BATCH_SIZE_ERROR);
        }

        tokenResults.forEach((res, idx) => {
            if (res.status !== 'success' && isNetworkRefusal(res.error)) refused.add(tokenRequests[idx].index);
        });
        // non-zero hits (a revert / down RPC / etc. stays null and is skipped)
        const hits = tokenResults
            .map((res, idx) => ({res, ...tokenRequests[idx]}))
            .filter(({res}) => res.status === 'success' && (res.result as bigint) > 0n)
            .map(({req, index, res}) => ({req, index, value: res.result as bigint}));
        await judgeSameAsset(hits.map(h => h.req));

        // Phase B — resolve decimals ONLY for the non-zero hits we haven't seen before
        const needDecimals = hits.filter(h => !decimalsCache.current.has(decimalsKey(h.req.chainId, h.req.token)));
        if (needDecimals.length) {
            let decResults: { status: string, result?: unknown, error?: unknown }[] = [];
            try {
                decResults = await readContracts(wagmiConfig(), {
                    contracts: needDecimals.map(h => ({
                        address: h.req.token, abi: erc20Abi, functionName: 'decimals', chainId: h.req.chainId,
                    })),
                    allowFailure: true,
                });
            } catch { needDecimals.forEach(h => refused.add(h.index)); }
            decResults.forEach((res, i) => {
                if (res && res.status !== 'success' && isNetworkRefusal(res.error)) refused.add(needDecimals[i].index);
                if (res && res.status === 'success') {
                    const h = needDecimals[i];
                    decimalsCache.current.set(decimalsKey(h.req.chainId, h.req.token), Number(res.result));
                }
            });
        }

        const nativePromises = (requests.map((req, index) => {
            if (req.token) return null;
            const client = getPublicClient(wagmiConfig(), {chainId: req.chainId});
            if (!client) return Promise.resolve({index, result: null});
            return client.getBalance({address: req.address})
                .then(result => ({index, result}))
                // chain RPC down / flaky → skip this native balance, never reject the batch
                .catch(() => { refused.add(index); return {index, result: null}; });
        }).filter(Boolean)) as Promise<{ index: number, result: bigint | null }>[];

        const nativeResults = await Promise.all(nativePromises);
        const results: Array<AddressBalanceResult | null> = new Array(requests.length).fill(null);

        hits.forEach(({req, index, value}) => {
            if (req.coinId || req.otherCoin) {
                const verdict = req.otherCoin ? 'other' : verdictFor(req);
                // not judged yet (retried next round), or nothing to compare its price with: not
                // counted when new, and a balance kept from before stays as it is
                if (verdict === undefined || verdict === 'unpriced') return;
                if (verdict === 'other') {
                    // another coin under a famous symbol: not counted as that coin, so not shown
                    results[index] = {
                        chainId: req.chainId, address: req.address, symbol: req.symbol,
                        decimals: 0, formatted: "0", value: "0", token: req.token,
                    };
                    return;
                }
            }
            const decimals = decimalsCache.current.get(decimalsKey(req.chainId, req.token));
            if (decimals === undefined) return; // decimals unresolved (rare) → skip; retried next round
            results[index] = {
                chainId: req.chainId,
                address: req.address,
                decimals,
                formatted: formatUnits(value, decimals),
                symbol: req.symbol,
                value: value.toString(),
                token: req.token,
            }
        });

        // confirmed-zero tokens (success but balance 0) → a "0" marker, distinct from null
        // (errored/skipped). Lets the sweep / refresh DROP a sold-out token without re-fetching
        // decimals, while never removing a token whose chain just errored.
        tokenResults.forEach((res, idx) => {
            const {req, index} = tokenRequests[idx];
            if (res.status === 'success' && (res.result as bigint) === 0n) {
                results[index] = {
                    chainId: req.chainId, address: req.address, symbol: req.symbol,
                    decimals: 0, formatted: "0", value: "0", token: req.token,
                }
            }
        });

        nativeResults.forEach(({index, result}) => {
            const req = requests[index];
            if (result !== null) {
                results[index] = {
                    chainId: req.chainId,
                    address: req.address,
                    decimals: 18,
                    formatted: formatUnits(result, 18),
                    symbol: req.symbol,
                    value: result.toString(),
                }
            }
        });

        return {results, refused};
    }

    return {fetchAllBalances, verdictFor};
}
