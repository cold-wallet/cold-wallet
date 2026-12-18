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

  it('holds its TRX staked the way before Stake 2.0 too, as long as it stays so', () => {
    // (as TronGrid gives an account that staked in 2021 and never unstaked)
    expect(tronTotal({
      balance: 87_476_007_235,
      frozen: [{ frozen_balance: 9_500_000_000, expire_time: 1619379054000 }],
      delegated_frozen_balance_for_bandwidth: 1_000_000,
      account_resource: { frozen_balance_for_energy: { frozen_balance: 50_853_000_000, expire_time: 1619379933000 },
        delegated_frozen_balance_for_energy: 2_000_000 },
    })).toBe(147_832_007_235n);
  });

  it('is read in one answer: its TRX, and only the tokens the directory names, with their decimals', async () => {
    const get = vi.spyOn(axios, 'get').mockImplementation(() => answer({
      success: true,
      data: [{ balance: 87_476_007_235, trc20: [{ [USDT_TRON]: '1500000' }, { TNGwX8XBALkEhFZe43Ghi8Fw29mDGzNAb1: '1000000' }, { [USDT_TRON]: '0' }] }],
    }));
    const decimalsOf = vi.fn(async () => 6);
    expect(await readTron(TRON, chainTokens(directory, 'tron'), decimalsOf)).toEqual({ balances: [
      { network: 'tron', address: TRON, symbol: 'TRX', decimals: 6, value: '87476007235', formatted: '87476.007235' },
      { network: 'tron', address: TRON, symbol: 'USDT', decimals: 6, value: '1500000', formatted: '1.5', token: USDT_TRON },
    ], missed: [] });
    expect(get).toHaveBeenCalledWith(`https://api.trongrid.io/v1/accounts/${TRON}`, expect.anything());
    expect(decimalsOf).toHaveBeenCalledTimes(1);
  });

  it('nothing was ever sent to holds nothing; without the directory only its TRX is told', async () => {
    vi.spyOn(axios, 'get').mockImplementation(() => answer({ success: true, data: [] }));
    expect(await readTron(TRON, null, async () => 6)).toEqual({ balances: [
      { network: 'tron', address: TRON, symbol: 'TRX', decimals: 6, value: '0', formatted: '0' },
    ], missed: [] });
  });

  it('whose token\'s decimals don\'t come is read all the same: that token is missed, with why', async () => {
    const JST = 'TCFLL5dx5ZJdKnWuesXxi1VPwjLVmWZZy9';
    vi.spyOn(axios, 'get').mockImplementation(() => answer({
      success: true, data: [{ balance: 1_000_000, trc20: [{ [USDT_TRON]: '1500000' }, { [JST]: '7000000' }] }],
    }));
    const tokens = new Map([[USDT_TRON, 'USDT'], [JST, 'JST']]);
    const busy = new ChainReadError(true, 'TronGrid didn’t answer (429)');
    const read = await readTron(TRON, tokens, async (contract) => { if (contract === USDT_TRON) throw busy; return 18; });
    expect(read.balances.map((b) => b.symbol)).toEqual(['TRX', 'JST']);
    expect(read.missed).toEqual([USDT_TRON]);
    expect(read.failure).toBe(busy);
  });

  it('whose token is given up on (its contract has no decimals) is read without it, nor is it missed', async () => {
    vi.spyOn(axios, 'get').mockImplementation(() => answer({ success: true, data: [{ balance: 1_000_000, trc20: [{ [USDT_TRON]: '1500000' }] }] }));
    const read = await readTron(TRON, new Map([[USDT_TRON, 'USDT']]), async () => null);
    expect(read).toEqual({ balances: [expect.objectContaining({ symbol: 'TRX' })], missed: [] });
  });

  it('is asked of TronGrid as it is told to (in turn with the other requests)', async () => {
    vi.spyOn(axios, 'get').mockImplementation(() => answer({ success: true, data: [] }));
    let asked = 0;
    await readTron(TRON, null, async () => 6, (ask) => { asked++; return ask(); });
    expect(asked).toBe(1);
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

  it('token\'s contract that has no decimals says so for good; a node\'s error or a failed request doesn\'t', async () => {
    const said = async (body: unknown) => {
      vi.spyOn(axios, 'post').mockImplementation(() => answer(body));
      return tronDecimals(USDT_TRON, TRON).catch((e: ChainReadError) => e.final);
    };
    // (as TronGrid answers: a contract without decimals() reverts; an address that is no contract)
    expect(await said({ result: { result: true, message: 'REVERT opcode executed' }, constant_result: [''] })).toBe(true);
    expect(await said({ result: { code: 'CONTRACT_VALIDATE_ERROR', message: 'Smart contract is not exist.' } })).toBe(true);
    expect(await said({ result: { code: 'SERVER_BUSY' } })).toBe(false);
    vi.spyOn(axios, 'post').mockImplementation(() => refused(500));
    await expect(tronDecimals(USDT_TRON, TRON)).rejects.toMatchObject({ busy: false, final: false });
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
    expect(await readTon(TON, chainTokens(directory, 'ton'))).toEqual({ balances: [
      { network: 'ton', address: TON, symbol: 'TON', decimals: 9, value: '1593484641256268', formatted: '1593484.641256268' },
      { network: 'ton', address: TON, symbol: 'USDT', decimals: 6, value: '22045010', formatted: '22.04501', token: USDT_TON_RAW },
    ], missed: [] });
    // (asked by its raw form, as the API gives it back)
    expect(get).toHaveBeenCalledWith(`https://tonapi.io/v2/accounts/${USDT_TON_RAW}`, expect.anything());
  });

  it('nothing was ever sent to holds nothing; without the directory its jettons aren\'t asked', async () => {
    // (as tonapi answers for one: "nonexist")
    vi.spyOn(axios, 'get').mockImplementation((url: string) => answer(url.endsWith('/jettons') ? { balances: [] }
      : { balance: 0, last_activity: 0, status: 'nonexist' }));
    expect((await readTon(TON, chainTokens(directory, 'ton'))).balances).toEqual([
      { network: 'ton', address: TON, symbol: 'TON', decimals: 9, value: '0', formatted: '0' }]);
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

  it('whose jettons don\'t come fails: its TON alone isn\'t taken for all it holds', async () => {
    for (const jettons of [() => refused(404), () => answer({ error: 'x' })]) {
      vi.spyOn(axios, 'get').mockImplementation((url: string) => (url.endsWith('/jettons') ? jettons() : answer({ balance: 5 })));
      await expect(readTon(TON, chainTokens(directory, 'ton'))).rejects.toBeInstanceOf(ChainReadError);
    }
  });
});
