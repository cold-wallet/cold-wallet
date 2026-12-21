import { createPublicClient, custom, encodeAbiParameters, encodeFunctionResult, erc20Abi, http, HttpRequestError, InternalRpcError, multicall3Abi } from 'viem';
import { mainnet } from 'viem/chains';
import { isNetworkRefusal, RestingNetworks } from './networkRefusal';

const TOKEN = '0x00000000000000000000000000000000000000aa' as const;
const WALLET = '0x000000000000000000000000000000000000beef' as const;
const balances = (request: () => Promise<unknown>, count = 2) =>
  createPublicClient({ chain: mainnet, transport: custom({ request }, { retryCount: 0 }) }).multicall({
    allowFailure: true,
    contracts: Array.from({ length: count }, () => ({ address: TOKEN, abi: erc20Abi, functionName: 'balanceOf', args: [WALLET] } as const)),
  });

describe('a read the network refused', () => {
  it.each([
    ['too many requests', () => new HttpRequestError({ url: 'https://node.example', status: 429 })],
    // (viem gives this one as if a contract had reverted)
    ['an internal error of the node', () => new InternalRpcError(new Error('busy'))],
  ])('%s: none of the tokens of that request was read', async (_, error) => {
    const answers = await balances(async () => { throw error(); });
    expect(answers.map((a) => a.status)).toEqual(['failure', 'failure']);
    expect(answers.every((a) => isNetworkRefusal(a.error))).toBe(true);
  });

  it('a contract that reverts, or is not there, has answered', async () => {
    const answers = await balances(async () => encodeFunctionResult({
      abi: multicall3Abi, functionName: 'aggregate3',
      result: [{ success: false, returnData: '0x' }, { success: true, returnData: '0x' }, { success: true, returnData: encodeAbiParameters([{ type: 'uint256' }], [5n]) }],
    }), 3);
    expect(answers.map((a) => a.status)).toEqual(['failure', 'failure', 'success']);
    expect(answers.some((a) => isNetworkRefusal(a.error))).toBe(false);
  });

  it('a token read by itself, with the node out of reach', async () => {
    const client = createPublicClient({ chain: mainnet, transport: http('http://127.0.0.1:1', { retryCount: 0, fetchFn: async () => { throw new TypeError('Failed to fetch'); } }) });
    const error = await client.readContract({ address: TOKEN, abi: erc20Abi, functionName: 'balanceOf', args: [WALLET] }).catch((e: unknown) => e);
    expect(isNetworkRefusal(error)).toBe(true);
    expect(isNetworkRefusal(new Error('something else'))).toBe(false);
    expect(isNetworkRefusal(undefined)).toBe(false);
  });
});

describe('how long a network that refused rests', () => {
  const NOW = 1_800_000_000_000;
  /** how long it rests, in seconds */
  const rest = (n: RestingNetworks) => { let s = 0; while (n.isResting(1, NOW + s * 1000)) s++; return s; };

  it('longer each time, up to 10 minutes; one that answers partly is asked again soon; the others don\'t rest', () => {
    const networks = new RestingNetworks();
    expect(rest(networks)).toBe(0);
    const rests = Array.from({ length: 8 }, () => { networks.refused(1, NOW, false); return rest(networks); });
    expect(rests).toEqual([10, 20, 40, 80, 160, 320, 600, 600]);
    expect(networks.timesRefused(1)).toBe(8);
    expect(networks.isResting(56, NOW)).toBe(false);
    networks.refused(1, NOW, true);
    expect(rest(networks)).toBe(10);
    networks.answered(1);
    expect(rest(networks)).toBe(0);
    expect(networks.timesRefused(1)).toBe(0);
  });
});
