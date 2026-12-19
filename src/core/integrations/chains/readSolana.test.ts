import axios from 'axios';
import { addDecimals, ACCOUNTS_PER_REQUEST, KEPT_ACCOUNTS, plainDecimal, readJupiter, readNode } from './readSolana';
import { chainTokens, ChainReadError } from './readChains';

const ADDRESS = '7tkzFg8RHBmMw1ncRJZCCZAizgq4rwCftTKYLce8RU8t';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const WSOL = 'So11111111111111111111111111111111111111112';
const SHARE = 'XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp';
const SPAM = 'SpamSpamSpamSpamSpamSpamSpamSpamSpamSpamSpa1';
const directory = {
  USDC: { id: 'usd-coin', symbol: 'usdc', name: 'USDC', platforms: { solana: USDC, ethereum: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48' } },
  WSOL: { id: 'wrapped-solana', symbol: 'wsol', name: 'Wrapped SOL', platforms: { solana: WSOL } },
  AAPLX: { id: 'apple-xstock', symbol: 'aaplx', name: 'Apple xStock', platforms: { solana: SHARE } },
  SOL: { id: 'solana', symbol: 'sol', name: 'Solana' },
};
const tokens = chainTokens(directory, 'solana') as Map<string, string>;

const answer = (data: unknown) => Promise.resolve({ data });
const refused = (status: number) => Promise.reject(Object.assign(new Error(`status ${status}`), { response: { status } }));
const account = (acc: string, amount: string, decimals: number, ui?: string) =>
  ({ account: acc, amount, decimals, uiAmountString: ui ?? String(Number(amount) / 10 ** decimals), isFrozen: false });

afterEach(() => vi.restoreAllMocks());

describe('a decimal number', () => {
  it('is written as digits, however it came', () => {
    expect(plainDecimal('1e-9')).toBe('0.000000001');
    expect(plainDecimal('1.5E+3')).toBe('1500');
    expect(plainDecimal('0012.3400')).toBe('12.34');
    expect(plainDecimal('0')).toBe('0');
    expect(plainDecimal('-1')).toBeNull();
    expect(plainDecimal(undefined)).toBeNull();
  });

  it('is added up to the last digit', () => {
    expect(addDecimals(['0.1', '0.2'])).toBe('0.3');
    expect(addDecimals(['123456789012345678.000000001', '1'])).toBe('123456789012345679.000000001');
  });
});

describe('a Solana address, by Jupiter', () => {
  it('holds its SOL, and its tokens the directory names, each account of a token added up; WSOL a token of its own', async () => {
    const get = vi.spyOn(axios, 'get').mockImplementation(() => answer({
      amount: '1500000000', uiAmountString: '1.5',
      tokens: {
        [USDC]: [account('acc1', '2000000', 6), account('acc2', '500000', 6)],
        [WSOL]: [account('acc3', '1000000000', 9)],
        // (a share's "UI amount" is scaled: its sum, not its units over its decimals)
        [SHARE]: [account('acc4', '1000000000', 8, '10.75')],
        [SPAM]: [account('acc5', '999', 0)],
      },
    }));
    const read = await readJupiter(ADDRESS, tokens);
    expect(get.mock.calls[0][0]).toBe(`https://api.jup.ag/ultra/v1/holdings/${ADDRESS}`);
    expect(read.balances).toEqual([
      { network: 'solana', address: ADDRESS, symbol: 'SOL', decimals: 9, value: '1500000000', formatted: '1.5' },
      { network: 'solana', address: ADDRESS, symbol: 'USDC', token: USDC, decimals: 6, value: '2500000', formatted: '2.5' },
      { network: 'solana', address: ADDRESS, symbol: 'WSOL', token: WSOL, decimals: 9, value: '1000000000', formatted: '1' },
      { network: 'solana', address: ADDRESS, symbol: 'AAPLX', token: SHARE, decimals: 8, value: '1000000000', formatted: '10.75' },
    ]);
    // (the accounts of its tokens, for the node: of those not counted now too)
    expect(read.accounts).toEqual({ acc1: USDC, acc2: USDC, acc3: WSOL, acc4: SHARE, acc5: SPAM });
    expect(read.listed).toBe(true);
    expect(read.whole).toBe(true);
  });

  it('keeps the accounts of the tokens counted first, even empty, and of the others those that hold something, so many', async () => {
    const others = Object.fromEntries(Array.from({ length: KEPT_ACCOUNTS }, (_, i) => [`mint${i}`, [account(`other${i}`, '1', 0)]]));
    vi.spyOn(axios, 'get').mockImplementation(() => answer({ amount: '0', tokens: {
      ...others, [SPAM]: [account('empty', '0', 0)], [USDC]: [account('usdc-empty', '0', 6)] } }));
    const read = await readJupiter(ADDRESS, tokens);
    expect(Object.keys(read.accounts)).toHaveLength(KEPT_ACCOUNTS);
    expect(read.accounts['usdc-empty']).toBe(USDC);
    expect(read.accounts.empty).toBeUndefined();
    expect(read.whole).toBe(false);
  });

  it('without the directory: its SOL alone', async () => {
    vi.spyOn(axios, 'get').mockImplementation(() => answer({ amount: '1', tokens: { [USDC]: [account('acc1', '1', 6)] } }));
    const read = await readJupiter(ADDRESS, null);
    expect(read.balances.map(b => b.symbol)).toEqual(['SOL']);
    expect(read.accounts).toEqual({ acc1: USDC });
    expect(read.balances[0].formatted).toBe('0.000000001');
  });

  it('that asks to wait, or doesn\'t answer, or answers something else, fails as it did', async () => {
    vi.spyOn(axios, 'get').mockImplementationOnce(() => refused(429)).mockImplementationOnce(() => refused(500))
      .mockImplementationOnce(() => answer({ error: 'x' }));
    await expect(readJupiter(ADDRESS, tokens)).rejects.toMatchObject({ busy: true, source: 'Jupiter' });
    await expect(readJupiter(ADDRESS, tokens)).rejects.toMatchObject({ busy: false, message: 'Jupiter didn’t answer (500)' });
    await expect(readJupiter(ADDRESS, tokens)).rejects.toBeInstanceOf(ChainReadError);
  });
});

describe('a Solana address, by the node', () => {
  const parsed = (owner: string, mint: string, amount: string, decimals: number, ui: string) =>
    ({ data: { parsed: { type: 'account', info: { owner, mint, tokenAmount: { amount, decimals, uiAmountString: ui } } } } });

  it('holds its SOL and what the accounts given before hold now, a few accounts a request; one closed or not its own any more, none', async () => {
    const known: { [account: string]: string } = { gone: USDC, given: USDC, spam: SPAM };
    for (let i = 0; i < ACCOUNTS_PER_REQUEST; i++) known[`usdc${i}`] = USDC;
    const post = vi.spyOn(axios, 'post').mockImplementation((_url, body) => {
      const { method, params } = body as { method: string; params: [unknown] };
      if (method === 'getBalance') return answer({ result: { context: {}, value: 2_000_000_000 } });
      const list = params[0] as string[];
      return answer({ result: { value: list.map(a => (a === 'gone' ? null
        : parsed(a === 'given' ? 'someone-else' : ADDRESS, USDC, '1000000', 6, '1'))) } });
    });
    const read = await readNode(ADDRESS, tokens, known);
    expect(post.mock.calls.map(([url, body]) => [url, (body as { method: string }).method])).toEqual([
      ['https://solana-rpc.publicnode.com', 'getBalance'],
      ['https://solana-rpc.publicnode.com', 'getMultipleAccounts'], ['https://solana-rpc.publicnode.com', 'getMultipleAccounts'],
    ]);
    expect((post.mock.calls[1][1] as { params: [string[]] }).params[0]).toHaveLength(ACCOUNTS_PER_REQUEST);
    expect(read.balances).toEqual([
      { network: 'solana', address: ADDRESS, symbol: 'SOL', decimals: 9, value: '2000000000', formatted: '2' },
      { network: 'solana', address: ADDRESS, symbol: 'USDC', token: USDC, decimals: 6,
        value: String(ACCOUNTS_PER_REQUEST * 1_000_000), formatted: String(ACCOUNTS_PER_REQUEST) },
    ]);
    // (those still its own; of a token not counted now: not read, kept)
    expect(Object.keys(read.accounts)).toHaveLength(ACCOUNTS_PER_REQUEST + 1);
    expect(read.accounts.spam).toBe(SPAM);
    expect(read.accounts.gone).toBeUndefined();
    expect(read.listed).toBe(false);
  });

  it('that refuses, fails', async () => {
    vi.spyOn(axios, 'post').mockImplementation(() => answer({ error: { code: -32602, message: 'Request blocked' } }));
    await expect(readNode(ADDRESS, tokens, {})).rejects.toMatchObject({ message: 'publicnode said: Request blocked' });
  });
});
