import axios from 'axios';
import { ChainReadError, chainTokens, readTon, readTron, tronDecimals, tronTotal } from './readChains';

const TRON = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const TON = 'UQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_p0p';
const USDT_TRON = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const USDT_TON_RAW = '0:b113a994b5024a16719f69139328eb759596c38a25f59028b146fecdc3621dfe';
const NOT_TON = 'EQAvlWFDxGF2lXm67y4yzC17wYKD9A0guwPkMs1gOsM__NOT';

const directory = {
  USDT: { id: 'tether', symbol: 'usdt', name: 'Tether', platforms: { tron: USDT_TRON, 'the-open-network': 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs', ethereum: '0xdac17f958d2ee523a2206206994597c13d831ec7' } },
  NOT: { id: 'notcoin', symbol: 'not', name: 'Notcoin', platforms: { 'the-open-network': NOT_TON } },
  // (the network's own coin is never one of its tokens)
  TON: { id: 'the-open-network', symbol: 'gram', name: 'Gram', platforms: { 'the-open-network': 'EQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9c' } },
  BTC: { id: 'bitcoin', symbol: 'btc', name: 'Bitcoin' },
};

const answer = (data: unknown) => Promise.resolve({ data });
const refused = (status: number) => Promise.reject(Object.assign(new Error(`status ${status}`), { response: { status } }));

afterEach(() => vi.restoreAllMocks());

describe('the tokens counted on a network', () => {
  it('are the directory\'s coins with a contract there, by the contract as its API gives it', () => {
    expect(chainTokens(directory, 'tron')).toEqual(new Map([[USDT_TRON, 'USDT']]));
    expect(chainTokens(directory, 'ton')).toEqual(new Map([
      [USDT_TON_RAW, 'USDT'],
      ['0:2f956143c461769579baef2e32cc2d7bc18283f40d20bb03e432cd603ac33ffc', 'NOT'],
    ]));
  });

  it('can\'t be told without the directory', () => {
    expect(chainTokens(null, 'tron')).toBeNull();
  });
});

describe('a Tron address', () => {
  it('holds its TRX staked and on its way back from staking too', () => {
    expect(tronTotal({
      balance: 1_000_000, frozenV2: [{ type: 'ENERGY', amount: 2_000_000 }, { amount: 3_000_000 }, {}],
      unfrozenV2: [{ unfreeze_amount: 4_000_000, unfreeze_expire_time: 1 }],
      delegated_frozenV2_balance_for_bandwidth: 5_000_000,
      account_resource: { delegated_frozenV2_balance_for_energy: 6_000_000 },
    })).toBe(21_000_000n);
    expect(tronTotal(undefined)).toBe(0n);
  });

  it('is read in one answer: its TRX, and only the tokens the directory names, with their decimals', async () => {
    const get = vi.spyOn(axios, 'get').mockImplementation(() => answer({
      success: true,
      data: [{ balance: 87_476_007_235, trc20: [{ [USDT_TRON]: '1500000' }, { TNGwX8XBALkEhFZe43Ghi8Fw29mDGzNAb1: '1000000' }, { [USDT_TRON]: '0' }] }],
    }));
    const decimalsOf = vi.fn(async () => 6);
    expect(await readTron(TRON, chainTokens(directory, 'tron'), decimalsOf)).toEqual([
      { network: 'tron', address: TRON, symbol: 'TRX', decimals: 6, value: '87476007235', formatted: '87476.007235' },
      { network: 'tron', address: TRON, symbol: 'USDT', decimals: 6, value: '1500000', formatted: '1.5', token: USDT_TRON },
    ]);
    expect(get).toHaveBeenCalledWith(`https://api.trongrid.io/v1/accounts/${TRON}`, expect.anything());
    expect(decimalsOf).toHaveBeenCalledTimes(1);
  });

  it('nothing was ever sent to holds nothing; without the directory only its TRX is told', async () => {
    vi.spyOn(axios, 'get').mockImplementation(() => answer({ success: true, data: [] }));
    expect(await readTron(TRON, null, async () => 6)).toEqual([
      { network: 'tron', address: TRON, symbol: 'TRX', decimals: 6, value: '0', formatted: '0' },
    ]);
  });

  it('asked too often says so (TronGrid asks to wait)', async () => {
    vi.spyOn(axios, 'get').mockImplementation(() => refused(429));
    await expect(readTron(TRON, null, async () => 6)).rejects.toMatchObject({ busy: true });
    vi.spyOn(axios, 'get').mockImplementation(() => refused(500));
    await expect(readTron(TRON, null, async () => 6)).rejects.toMatchObject({ busy: false });
  });

  it('token\'s decimals are asked of its contract, and only a number is taken', async () => {
    vi.spyOn(axios, 'post').mockImplementation(() => answer({ constant_result: ['0000000000000000000000000000000000000000000000000000000000000012'] }));
    expect(await tronDecimals(USDT_TRON, TRON)).toBe(18);
    vi.spyOn(axios, 'post').mockImplementation(() => answer({ constant_result: [] }));
    await expect(tronDecimals(USDT_TRON, TRON)).rejects.toBeInstanceOf(ChainReadError);
  });
});

describe('a TON address', () => {
  it('is read as its account and its jettons: those the directory names, by their master', async () => {
    const get = vi.spyOn(axios, 'get').mockImplementation((url: string) => answer(url.endsWith('/jettons') ? {
      balances: [
        { balance: '22045010', jetton: { address: USDT_TON_RAW, symbol: 'USD₮', decimals: 6 } },
        { balance: '1000000000000', jetton: { address: '0:268ba82d0afd667afd7c7e8bd2bbaf38fbbe1c23e94e1d6fb40b0bdd6cb3abf3', symbol: 'FLAG', decimals: 9 } },
        { balance: '0', jetton: { address: '0:2f956143c461769579baef2e32cc2d7bc18283f40d20bb03e432cd603ac33ffc', symbol: 'NOT', decimals: 9 } },
      ],
    } : { balance: 1_593_484_641_256_268, status: 'active' }));
    expect(await readTon(TON, chainTokens(directory, 'ton'))).toEqual([
      { network: 'ton', address: TON, symbol: 'TON', decimals: 9, value: '1593484641256268', formatted: '1593484.641256268' },
      { network: 'ton', address: TON, symbol: 'USDT', decimals: 6, value: '22045010', formatted: '22.04501', token: USDT_TON_RAW },
    ]);
    // (asked by its raw form, as the API gives it back)
    expect(get).toHaveBeenCalledWith(`https://tonapi.io/v2/accounts/${USDT_TON_RAW}`, expect.anything());
  });

  it('nothing was ever sent to holds nothing; without the directory its jettons aren\'t asked', async () => {
    vi.spyOn(axios, 'get').mockImplementation(() => refused(404));
    expect(await readTon(TON, null)).toEqual([{ network: 'ton', address: TON, symbol: 'TON', decimals: 9, value: '0', formatted: '0' }]);
    const get = vi.spyOn(axios, 'get').mockImplementation(() => answer({ balance: 5 }));
    await readTon(TON, null);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('a broken answer, or none, is a failure', async () => {
    vi.spyOn(axios, 'get').mockImplementation(() => answer({}));
    await expect(readTon(TON, null)).rejects.toBeInstanceOf(ChainReadError);
    vi.spyOn(axios, 'get').mockImplementation(() => refused(429));
    await expect(readTon(TON, null)).rejects.toMatchObject({ busy: true });
  });
});
