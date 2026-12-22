import { act, renderHook } from '@testing-library/react';
import axios from 'axios';
import useChainAddressLoader, { chainAssetId, TRONGRID_GAP_MS, withRead } from './useChainAddressLoader';
import { KEPT_ACCOUNTS } from './readSolana';
import { keyAddress, UtxoKey, utxoKeyOf } from './utxoKeys';
import useRefreshTracker from '../../refresh/useRefreshTracker';
import { stateOf } from '../../refresh/refreshState';
import { chainScope } from '../../refresh/scopeKeys';
import UserData, { TrackedAddress } from '../../domain/UserData';
import StorageRepositoryFactory from '../../../web/storage/StorageRepositoryFactory';
import InMemoryStorage from '../../../web/storage/InMemoryStorage';
import CoinGeckoCurrencyResponse from '../coingecko/CoinGeckoCurrencyResponse';
import { addressSourceKey } from '../metamask/walletAddresses';
import type { ChainBalance } from './readChains';

const TRON = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const USDT_TRON = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const TON = 'UQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_p0p';
const OTHER_TRON = 'TKHuVq1oKVruCGLvqVexFs6dawKv6fQgFs';
const THIRD_TRON = 'TMuA6YqfCeX8EhbfYEg5y7S4DqzSJireY9';
const directory = {
  USDT: { id: 'tether', symbol: 'usdt', name: 'Tether', platforms: { tron: USDT_TRON } },
} as unknown as { [symbol: string]: CoinGeckoCurrencyResponse };

const trx = (value: string, address = TRON): ChainBalance =>
  ({ network: 'tron', address, symbol: 'TRX', decimals: 6, value, formatted: String(Number(value) / 1e6) });
const usdt = (value: string): ChainBalance =>
  ({ network: 'tron', address: TRON, symbol: 'USDT', decimals: 6, value, formatted: String(Number(value) / 1e6), token: USDT_TRON });

describe('what is read of an address, put in place of what was kept', () => {
  it('is its coin and its tokens as they are now; an empty one goes', () => {
    expect(withRead([trx('1'), usdt('5')], { balances: [trx('2'), usdt('0')], missed: [] }, true)).toEqual([trx('2')]);
  });

  it('keeps the tokens kept when they couldn\'t be told (no coin directory)', () => {
    expect(withRead([trx('1'), usdt('5')], { balances: [trx('2')], missed: [] }, false)).toEqual([trx('2'), usdt('5')]);
  });

  it('keeps a token missed this time as it was', () => {
    expect(withRead([trx('1'), usdt('5')], { balances: [trx('2')], missed: [USDT_TRON] }, true)).toEqual([trx('2'), usdt('5')]);
    expect(withRead(undefined, { balances: [trx('2')], missed: [USDT_TRON] }, true)).toEqual([trx('2')]);
  });

});

function open(addresses: TrackedAddress[], { demo = false, coins = directory as typeof directory | null, onNetwork = vi.fn() } = {}) {
  const storage = new InMemoryStorage();
  const [repo, nullable] = StorageRepositoryFactory(storage);
  const user = new UserData('u1');
  user.settings.addresses = addresses;
  const hook = renderHook(({ list }) => {
    const tracker = useRefreshTracker();
    return { tracker, ...useChainAddressLoader(demo, !demo, null, list, { createStorage: repo, createStorageNullable: nullable }, user, tracker, onNetwork) };
  }, { initialProps: { list: coins } });
  return { ...hook, storage, user };
}

describe('a Tron address of the wallet\'s', () => {
  // (a tick of 2 s finds it due; TronGrid's requests TRONGRID_GAP_MS apart: read in under 4 s)
  const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  const decimalsAnswer = { data: { constant_result: ['6'.padStart(64, '0')] } };
  const busy = () => Promise.reject(Object.assign(new Error('x'), { response: { status: 429 } }));
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.spyOn(axios, 'get').mockImplementation(async () => ({
      data: { success: true, data: [{ balance: 2_500_000, trc20: [{ [USDT_TRON]: '1000000' }] }] },
    }));
    vi.spyOn(axios, 'post').mockImplementation(async () => decimalsAnswer);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('is read as the wallet opens: its holdings, named and on Tron, its source read', async () => {
    const { result } = open([{ network: 'tron', address: TRON, name: 'Main', addedAt: 1 }]);
    const key = addressSourceKey(TRON);
    expect(result.current.chainAwaitedOf(key)).toEqual({ done: 0, total: 0, reading: { network: 'Tron' } });
    await pass(4000);
    expect(result.current.chainAssets).toHaveLength(2);
    const [coin, token] = result.current.chainAssets;
    expect([coin.id, coin.currency, coin.amount, coin.address, coin.addressName, coin.chainId]).toEqual(
      [chainAssetId(trx('0')), 'TRX', '2.5', TRON, 'Main', 728126428]);
    expect([token.currency, token.amount]).toEqual(['USDT', '1']);
    expect(result.current.chainAddressRead(TRON)).toBe(true);
    expect(result.current.chainAwaitedOf(key)).toBeNull();
    expect(result.current.isChainSource(key)).toBe(true);
    expect(result.current.chainSources).toEqual([{ key, state: { ready: true, searched: true, tokens: [chainScope(TRON)], asRead: true } }]);
    expect(stateOf(result.current.tracker.current(), chainScope(TRON)).lastSuccessAt).toBeGreaterThan(0);
  });

  it('with others, is asked of TronGrid in turn: each request a moment after the one before', async () => {
    const at: number[] = [];
    vi.spyOn(axios, 'get').mockImplementation(async () => { at.push(Date.now()); return { data: { success: true, data: [{ balance: 1 }] } }; });
    const { result } = open([TRON, OTHER_TRON, THIRD_TRON].map((address) => ({ network: 'tron', address, addedAt: 1 } as TrackedAddress)));
    await pass(8000);
    expect(result.current.chainAssets).toHaveLength(3);
    expect(at.slice(1).map((t, i) => t - at[i]).every((gap) => gap >= TRONGRID_GAP_MS)).toBe(true);
  });

  it('that doesn\'t answer is tried again; its failure is quiet till asked for by hand', async () => {
    vi.spyOn(axios, 'get').mockImplementation(busy);
    const { result } = open([{ network: 'tron', address: TRON, addedAt: 1 }]);
    await pass(2500);
    expect(stateOf(result.current.tracker.current(), chainScope(TRON)).error).toMatchObject({ kind: 'retry', quiet: true });
    // (asked by hand, once TronGrid's pause is over)
    let asked: Promise<void> = Promise.resolve();
    act(() => { asked = result.current.refreshChains(addressSourceKey(TRON)); });
    await pass(7000);
    await act(() => asked);
    const error = stateOf(result.current.tracker.current(), chainScope(TRON)).error;
    expect(error).toMatchObject({ kind: 'retry', message: 'TronGrid has too many requests from your network just now' });
    expect(error?.quiet).toBeFalsy();
    // (never read: said where it would show, with when it is asked again)
    expect(result.current.chainAwaitedOf(addressSourceKey(TRON))).toEqual({ done: 0, total: 0, reading: {
      network: 'Tron', failed: 'TronGrid has too many requests from your network just now', retryAt: expect.any(Number) } });
  });

  it('read before the coin directory came is read again once it does, its tokens with it', async () => {
    const { result, rerender } = open([{ network: 'tron', address: TRON, addedAt: 1 }], { coins: null });
    await pass(2500);
    expect(result.current.chainAssets.map((a) => a.currency)).toEqual(['TRX']);
    // (what it holds isn't all known yet: no point of the history takes it as it is, nor is it said read)
    expect(result.current.chainSources[0].state.ready).toBe(false);
    expect(result.current.chainAddressRead(TRON)).toBe(false);
    rerender({ list: directory });
    await pass(4000);
    expect(result.current.chainAssets.map((a) => a.currency)).toEqual(['TRX', 'USDT']);
    expect(result.current.chainSources[0].state.ready).toBe(true);
    expect(result.current.chainAddressRead(TRON)).toBe(true);
  });

  it('read as the coin directory comes is read again at once, its tokens with it', async () => {
    const answer = { data: { success: true, data: [{ balance: 2_500_000, trc20: [{ [USDT_TRON]: '1000000' }] }] } };
    let release: (() => void) | undefined;
    const get = vi.spyOn(axios, 'get').mockImplementationOnce(() => new Promise((r) => { release = () => r(answer); }));
    const { result, rerender } = open([{ network: 'tron', address: TRON, addedAt: 1 }], { coins: null });
    await pass(2100);
    expect(get).toHaveBeenCalledTimes(1);
    rerender({ list: directory }); // (while its first answer is awaited)
    release?.();
    await pass(4000);
    expect(result.current.chainAssets.map((a) => a.currency)).toEqual(['TRX', 'USDT']);
    expect(result.current.chainSources[0].state.ready).toBe(true);
  });

  it('whose token\'s decimals don\'t come shows the rest, and is asked again: the token comes then', async () => {
    vi.spyOn(axios, 'post').mockImplementationOnce(busy);
    const { result } = open([{ network: 'tron', address: TRON, addedAt: 1 }]);
    await pass(4000);
    expect(result.current.chainAssets.map((a) => a.currency)).toEqual(['TRX']);
    expect(stateOf(result.current.tracker.current(), chainScope(TRON)).error).toMatchObject({ kind: 'retry', quiet: true });
    expect(result.current.chainSources[0].state.ready).toBe(false);
    expect(result.current.chainAddressRead(TRON)).toBe(false);
    await pass(20_000);
    expect(result.current.chainAssets.map((a) => a.currency)).toEqual(['TRX', 'USDT']);
    expect(stateOf(result.current.tracker.current(), chainScope(TRON)).error).toBeNull();
    expect(result.current.chainSources[0].state.ready).toBe(true);
  });

  it('while TronGrid asks to wait, doesn\'t wait for it token by token: those not asked are missed, asked with the retry', async () => {
    const TOKENS = ['TCFLL5dx5ZJdKnWuesXxi1VPwjLVmWZZy9', 'TSSMHYeV2uE9qYH95DqyoCuNCzEL1NvU3S', 'TUpMhErZL2fhh4sVNULAbNKLokS4GjC1F4'];
    vi.spyOn(axios, 'get').mockImplementation(async () => ({ data: { success: true, data: [{ balance: 1, trc20: TOKENS.map((c) => ({ [c]: '5' })) }] } }));
    const post = vi.spyOn(axios, 'post').mockImplementation(busy);
    const coins = Object.fromEntries(TOKENS.map((c, i) => ['T' + i, { id: 't' + i, symbol: 't' + i, name: 't', platforms: { tron: c } }])) as unknown as typeof directory;
    const { result } = open([{ network: 'tron', address: TRON, addedAt: 1 }], { coins });
    await pass(4000);
    expect(post).toHaveBeenCalledTimes(1);
    expect(stateOf(result.current.tracker.current(), chainScope(TRON)).error).toMatchObject({ kind: 'retry' });
  });

  it('whose token\'s contract says three times it has no decimals isn\'t waited for: it is left out', async () => {
    const post = vi.spyOn(axios, 'post').mockImplementation(async () => ({
      data: { result: { result: true, message: 'REVERT opcode executed' }, constant_result: [''] } }));
    const { result } = open([{ network: 'tron', address: TRON, addedAt: 1 }]);
    await pass(4000);
    expect(result.current.chainSources[0].state.ready).toBe(false);
    // (asked again after 15 s, 30 s; then not)
    await pass(120_000);
    expect(post).toHaveBeenCalledTimes(3);
    expect(result.current.chainAssets.map((a) => a.currency)).toEqual(['TRX']);
    expect(stateOf(result.current.tracker.current(), chainScope(TRON)).error).toBeNull();
    expect(result.current.chainSources[0].state.ready).toBe(true);
    expect(result.current.chainAddressRead(TRON)).toBe(true);
  });

  it('whose token\'s decimals don\'t come for a failed request is asked again, never given up on', async () => {
    const post = vi.spyOn(axios, 'post').mockImplementation(async () => ({ data: { result: { code: 'SERVER_BUSY' } } }));
    const { result } = open([{ network: 'tron', address: TRON, addedAt: 1 }]);
    await pass(4000 + 15_000 + 30_000 + 60_000 + 60_000 + 10_000);
    expect(post.mock.calls.length).toBeGreaterThan(3);
    expect(result.current.chainSources[0].state.ready).toBe(false);
  });

  it('taken off the wallet takes what was read with it', async () => {
    const { result } = open([{ network: 'tron', address: TRON, addedAt: 1 }]);
    await pass(4000);
    expect(result.current.chainAssets).toHaveLength(2);
    act(() => result.current.forgetChainAddress(TRON));
    expect(result.current.chainAddressRead(TRON)).toBe(false);
  });
});

describe('the demo\'s Tron and TON addresses', () => {
  afterEach(() => vi.restoreAllMocks());

  it('hold a sample, the same all session, and ask nothing', async () => {
    const get = vi.spyOn(axios, 'get');
    const { result, rerender } = open([{ network: 'tron', address: TRON, addedAt: 0 }, { network: 'ton', address: TON, addedAt: 0 }], { demo: true });
    const ids = result.current.chainAssets.map((a) => a.id);
    expect(ids).toContain(chainAssetId({ network: 'tron', symbol: 'TRX', address: TRON }));
    expect(ids).toContain(chainAssetId({ network: 'ton', symbol: 'TON', address: TON }));
    rerender({ list: directory });
    expect(result.current.chainAssets.map((a) => a.id)).toEqual(ids);
    await act(async () => { await result.current.refreshChains(); });
    expect(get).not.toHaveBeenCalled();
  });
});

describe('a Bitcoin or Litecoin address or key of the wallet\'s', () => {
  const ZPUB = 'zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs';
  const key = utxoKeyOf(ZPUB) as UtxoKey;
  const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  const stats = (sats: number) => ({ data: {
    chain_stats: { funded_txo_sum: sats, spent_txo_sum: 0, tx_count: sats ? 1 : 0 }, mempool_stats: { funded_txo_sum: 0, spent_txo_sum: 0, tx_count: 0 } } });
  /** the networks' servers: these addresses have a history (the rest none); Tron's account as ever */
  const answer = (history: { [address: string]: number }, asked: string[] = []) =>
    vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
      asked.push(url);
      if (url.includes('trongrid')) return { data: { success: true, data: [{ balance: 2_500_000 }] } };
      return stats(history[url.slice(url.lastIndexOf('/') + 1)] ?? 0);
    });
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('a key is read beside a Tron address: neither waits for the other', async () => {
    const asked: string[] = [];
    answer({ [keyAddress(key, 'bitcoin', 'p2wpkh', 0, 0)]: 5000 }, asked);
    const { result } = open([{ network: 'bitcoin', address: ZPUB, name: 'Ledger', addedAt: 1 }, { network: 'tron', address: TRON, addedAt: 1 }]);
    await pass(4000);
    // (the key's addresses 250 ms apart: 41 of them, not all asked yet)
    expect(result.current.chainAssets.map((a) => a.currency)).toEqual(['TRX']);
    await pass(12_000);
    expect(result.current.chainAssets.map((a) => [a.currency, a.amount, a.addressName])).toEqual([['BTC', '0.00005', 'Ledger'], ['TRX', '2.5', 'TR7NHq…Lj6t']]);
    expect(result.current.chainAddressRead(ZPUB)).toBe(true);
    expect(asked.filter((u) => u.includes('blockstream'))).toHaveLength(1 + 20 + 20);
  });

  it('a key whose history is on Litecoin is Litecoin\'s: its LTC, and the list is told', async () => {
    answer({ [keyAddress(key, 'litecoin', 'p2wpkh', 0, 0)]: 2_00000000 });
    const onNetwork = vi.fn();
    const { result } = open([{ network: 'bitcoin', address: ZPUB, addedAt: 1 }], { onNetwork });
    await pass(4000 + 20 * 250 + 41 * 600 + 2000);
    expect(result.current.chainAssets.map((a) => [a.currency, a.amount, a.chainId])).toEqual([['LTC', '2', -9332]]);
    expect(onNetwork).toHaveBeenCalledWith(ZPUB, 'litecoin');
  });

  it('a key with a history on both networks holds both coins; one whose server then fails keeps what it had', async () => {
    const btc = keyAddress(key, 'bitcoin', 'p2wpkh', 0, 0);
    const ltc = keyAddress(key, 'litecoin', 'p2wpkh', 0, 0);
    answer({ [btc]: 5000, [ltc]: 2_00000000 });
    const onNetwork = vi.fn();
    const { result } = open([{ network: 'bitcoin', address: ZPUB, name: 'Electrum', addedAt: 1 }], { onNetwork });
    await pass(4000 + 41 * 600 + 2000);
    expect(result.current.chainAssets.map((a) => [a.currency, a.amount, a.chainId, a.addressName]))
      .toEqual([['BTC', '0.00005', -8332, 'Electrum'], ['LTC', '2', -9332, 'Electrum']]);
    expect(onNetwork).not.toHaveBeenCalled();
    // (litecoinspace down: Bitcoin's read anew, Litecoin's kept, and asked again)
    vi.restoreAllMocks();
    vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
      if (url.includes('litecoinspace')) throw Object.assign(new Error('x'), { response: { status: 525 } });
      return stats(url.endsWith(btc) ? 7000 : 0);
    });
    // (read again when due, not by hand: Litecoin is asked all the same, the key having a history there)
    await pass(10 * 60_000 + 41 * 250 + 6 * 2000 + 5000);
    expect(result.current.chainAssets.map((a) => [a.currency, a.amount])).toEqual([['BTC', '0.00007'], ['LTC', '2']]);
    expect(stateOf(result.current.tracker.current(), chainScope(ZPUB)).error).not.toBeNull();
  });

  it('an address of the list that is one of a key\'s on it too is counted in the key, not twice', async () => {
    const one = keyAddress(key, 'bitcoin', 'p2wpkh', 0, 0);
    answer({ [one]: 5000 });
    const { result } = open([{ network: 'bitcoin', address: ZPUB, name: 'Ledger', addedAt: 1 }, { network: 'bitcoin', address: one, addedAt: 2 }]);
    await pass(20_000);
    expect(result.current.chainKeyOf(one)?.name).toBe('Ledger');
    expect(result.current.chainKeyOf(ZPUB)).toBeUndefined();
    expect(result.current.chainAssets.map((a) => [a.currency, a.address])).toEqual([['BTC', ZPUB]]);
  });

  it('a request the server failed (an error of its own, no answer in time) is asked again a moment after', async () => {
    const LTC = 'LVg2kJoFNg45Nbpy53h7Fe1wKyeXVRhMH9';
    let failed = 0;
    vi.spyOn(axios, 'get').mockImplementation(async () => {
      if (failed++ < 2) throw Object.assign(new Error('x'), failed === 1 ? { response: { status: 525 } } : {});
      return stats(3);
    });
    const { result } = open([{ network: 'litecoin', address: LTC, addedAt: 1 }]);
    await pass(8000);
    expect(result.current.chainAssets.map((a) => [a.currency, a.amount])).toEqual([['LTC', '0.00000003']]);
    expect(stateOf(result.current.tracker.current(), chainScope(LTC)).error).toBeNull();
  });

  it('a network\'s last server that asks to wait is asked again once it said, the read going on', async () => {
    const LTC = 'LVg2kJoFNg45Nbpy53h7Fe1wKyeXVRhMH9';
    let refused = 0;
    vi.spyOn(axios, 'get').mockImplementation(async () => {
      if (!refused++) throw Object.assign(new Error('x'), { response: { status: 429 } });
      return stats(7);
    });
    const { result } = open([{ network: 'litecoin', address: LTC, addedAt: 1 }]);
    await pass(4000);
    expect(result.current.chainAssets).toHaveLength(0);
    await pass(10_000);
    expect(result.current.chainAssets.map((a) => a.amount)).toEqual(['0.00000007']);
    expect(stateOf(result.current.tracker.current(), chainScope(LTC)).error).toBeNull();
  });

  it('Bitcoin\'s first server not answering: the next is asked at once, and first from then on', async () => {
    const BTC = 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh';
    const asked: string[] = [];
    vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
      asked.push(new URL(url).hostname);
      if (url.includes('blockstream')) throw Object.assign(new Error('x'), { response: { status: 503 } });
      return stats(7);
    });
    const { result } = open([{ network: 'bitcoin', address: BTC, addedAt: 1 }]);
    await pass(4000);
    expect(result.current.chainAssets.map((a) => a.amount)).toEqual(['0.00000007']);
    expect(asked).toEqual(['blockstream.info', 'mempool.space']);
    // (read again when due)
    await pass(10 * 60_000 + 3000);
    expect(asked.slice(2)).toEqual(['mempool.space']);
  });

  it('too many requests: the server that said so is named', async () => {
    const LTC = 'LVg2kJoFNg45Nbpy53h7Fe1wKyeXVRhMH9';
    vi.spyOn(axios, 'get').mockRejectedValue(Object.assign(new Error('x'), { response: { status: 429 } }));
    const { result } = open([{ network: 'litecoin', address: LTC, addedAt: 1 }]);
    await pass(40_000);
    expect(stateOf(result.current.tracker.current(), chainScope(LTC)).error?.message)
      .toBe('litecoinspace.org has too many requests from your network just now');
  });

  it('a read stopped while its request is asked again isn\'t asked on', async () => {
    const LTC = 'LVg2kJoFNg45Nbpy53h7Fe1wKyeXVRhMH9';
    const get = vi.spyOn(axios, 'get').mockRejectedValue(Object.assign(new Error('x'), { response: { status: 525 } }));
    const { result, rerender, user } = open([{ network: 'litecoin', address: LTC, addedAt: 1 }]);
    await pass(3000);
    const before = get.mock.calls.length;
    expect(before).toBeGreaterThan(0);
    // (taken off the list)
    user.settings.addresses = [];
    act(() => result.current.forgetChainAddress(LTC));
    rerender({ list: directory });
    await pass(20_000);
    expect(get.mock.calls.length).toBeLessThanOrEqual(before + 1);
  });
});

describe('a Solana address of the wallet\'s', () => {
  const SOL_ADDRESS = '7tkzFg8RHBmMw1ncRJZCCZAizgq4rwCftTKYLce8RU8t';
  const OTHER_SOL = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
  const USDC = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';
  const coins = { USDC: { id: 'usd-coin', symbol: 'usdc', name: 'USDC', platforms: { solana: USDC } } } as unknown as typeof directory;
  const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  const jupiterAnswer = (amount: string, usdc: string) => ({
    data: { amount, tokens: { [USDC]: [{ account: 'usdc-account', amount: usdc, decimals: 6, uiAmountString: String(Number(usdc) / 1e6) }] } },
  });
  const nodeAnswer = (body: { method: string }) => ({
    data: { result: body.method === 'getBalance' ? { value: 3_000_000_000 }
      : { value: [{ data: { parsed: { info: { owner: SOL_ADDRESS, mint: USDC, tokenAmount: { amount: '7000000', decimals: 6, uiAmountString: '7' } } } } }] } },
  });
  const refused = (status: number) => Promise.reject(Object.assign(new Error('x'), { response: { status } }));
  const symbols = (r: { current: { chainAssets: { currency: string }[] } }) => r.current.chainAssets.map(a => a.currency);
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('is read by Jupiter: its SOL and tokens, on Solana; the node isn\'t asked', async () => {
    vi.spyOn(axios, 'get').mockImplementation(async () => jupiterAnswer('1500000000', '2000000'));
    const post = vi.spyOn(axios, 'post');
    const { result, storage } = open([{ network: 'solana', address: SOL_ADDRESS, addedAt: 1 }], { coins });
    await pass(4000);
    expect(symbols(result)).toEqual(['SOL', 'USDC']);
    expect(result.current.chainAssets[0].amount).toBe('1.5');
    expect(result.current.chainAssets[0].chainId).toBe(-501);
    expect(result.current.chainAssets[1].name).toBe(`USDC Solana ${SOL_ADDRESS}`);
    expect(result.current.chainAddressRead(SOL_ADDRESS)).toBe(true);
    expect(post).not.toHaveBeenCalled();
    expect(JSON.parse(storage.getItem('chainAddressData') ?? '{}')[SOL_ADDRESS.toLowerCase()].accounts).toEqual({ 'usdc-account': USDC });
  });

  it('where Jupiter doesn\'t answer: the node reads its SOL and the tokens Jupiter gave before, and that is all of it', async () => {
    const get = vi.spyOn(axios, 'get').mockImplementation(async () => jupiterAnswer('1500000000', '2000000'));
    vi.spyOn(axios, 'post').mockImplementation(async (_url, body) => nodeAnswer(body as { method: string }));
    const { result } = open([{ network: 'solana', address: SOL_ADDRESS, addedAt: 1 }], { coins });
    await pass(4000);
    get.mockImplementation(() => refused(500));
    await pass(10 * 60_000 + 4000); // (read again in ten minutes)
    expect(result.current.chainAssets.map(a => [a.currency, a.amount])).toEqual([['SOL', '3'], ['USDC', '7']]);
    expect(result.current.chainAddressRead(SOL_ADDRESS)).toBe(true);
    expect(stateOf(result.current.tracker.current(), chainScope(SOL_ADDRESS)).error).toBeNull();
    expect(result.current.chainNoteOf(SOL_ADDRESS)).toBeNull();
  });

  it('that Jupiter never listed: its SOL by the node, not all of it, asked again quietly', async () => {
    vi.spyOn(axios, 'get').mockImplementation(() => refused(500));
    vi.spyOn(axios, 'post').mockImplementation(async (_url, body) => nodeAnswer(body as { method: string }));
    const { result } = open([{ network: 'solana', address: SOL_ADDRESS, addedAt: 1 }], { coins });
    await pass(4000);
    expect(symbols(result)).toEqual(['SOL']);
    expect(result.current.chainAddressRead(SOL_ADDRESS)).toBe(false);
    expect(stateOf(result.current.tracker.current(), chainScope(SOL_ADDRESS)).error).toMatchObject({ kind: 'retry', quiet: true });
  });

  it('whose tokens Jupiter hasn\'t given for a day: said quietly, those found before still read', async () => {
    const get = vi.spyOn(axios, 'get').mockImplementation(async () => jupiterAnswer('1500000000', '2000000'));
    vi.spyOn(axios, 'post').mockImplementation(async (_url, body) => nodeAnswer(body as { method: string }));
    const { result } = open([{ network: 'solana', address: SOL_ADDRESS, addedAt: 1 }], { coins });
    await pass(4000);
    get.mockImplementation(() => refused(500));
    vi.setSystemTime(Date.now() + 25 * 3_600_000);
    await act(async () => { await result.current.refreshChains(); });
    expect(result.current.chainNoteOf(SOL_ADDRESS)).toMatch(/^New tokens aren’t looked for: Jupiter, which lists them, hasn’t answered since /);
    expect(symbols(result)).toEqual(['SOL', 'USDC']);
  });

  it('listed by Jupiter before the coin directory came, then Jupiter fails: what the node reads isn\'t all of it', async () => {
    const get = vi.spyOn(axios, 'get').mockImplementation(async () => jupiterAnswer('1500000000', '2000000'));
    vi.spyOn(axios, 'post').mockImplementation(async (_url, body) => nodeAnswer(body as { method: string }));
    const { result, rerender } = open([{ network: 'solana', address: SOL_ADDRESS, addedAt: 1 }], { coins: null });
    await pass(4000);
    expect(symbols(result)).toEqual(['SOL']);
    get.mockImplementation(() => refused(429));
    rerender({ list: coins });
    await pass(4000);
    // (its USDC account was kept all the same: read by the node; but which tokens count wasn't told then)
    expect(symbols(result)).toEqual(['SOL', 'USDC']);
    expect(result.current.chainAddressRead(SOL_ADDRESS)).toBe(false);
    expect(stateOf(result.current.tracker.current(), chainScope(SOL_ADDRESS)).error).toMatchObject({ kind: 'retry', quiet: true });
  });

  it('a token it holds that is counted only after Jupiter listed it is read by the node all the same', async () => {
    const PUMP = 'pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn';
    const tokenAmount = (a: string) => (a === 'pump-account' ? { amount: '5000000', decimals: 6, uiAmountString: '5' }
      : { amount: '2000000', decimals: 6, uiAmountString: '2' });
    const get = vi.spyOn(axios, 'get').mockImplementation(async () => ({ data: { amount: '1000000000', tokens: {
      [USDC]: [{ account: 'usdc-account', ...tokenAmount('usdc-account') }],
      [PUMP]: [{ account: 'pump-account', ...tokenAmount('pump-account') }] } } }));
    vi.spyOn(axios, 'post').mockImplementation(async (_url, body) => {
      const b = body as { method: string; params: [string[]] };
      if (b.method === 'getBalance') return { data: { result: { value: 1_000_000_000 } } };
      return { data: { result: { value: b.params[0].map(a => ({ data: { parsed: { info: {
        owner: SOL_ADDRESS, mint: a === 'pump-account' ? PUMP : USDC, tokenAmount: tokenAmount(a) } } } })) } } };
    });
    const { result, rerender } = open([{ network: 'solana', address: SOL_ADDRESS, addedAt: 1 }], { coins });
    await pass(4000);
    expect(symbols(result)).toEqual(['SOL', 'USDC']);
    // (the directory made again: PUMP's coin is this mint's now)
    rerender({ list: { ...coins, PUMP: { id: 'pump-fun', symbol: 'pump', name: 'Pump', platforms: { solana: PUMP } } } as typeof coins });
    get.mockImplementation(() => refused(500));
    await pass(10 * 60_000 + 4000);
    expect(result.current.chainAssets.map(a => [a.currency, a.amount])).toEqual([['SOL', '1'], ['USDC', '2'], ['PUMP', '5']]);
    expect(result.current.chainAddressRead(SOL_ADDRESS)).toBe(true);
  });

  it('listed by Jupiter without the coin directory (as a visit begins): the accounts kept stay, the tokens counted with them', async () => {
    const spam = Object.fromEntries(Array.from({ length: KEPT_ACCOUNTS + 1 }, (_, i) =>
      [`spam${i}`, [{ account: `spam-acc${i}`, amount: '1', decimals: 0, uiAmountString: '1' }]]));
    const get = vi.spyOn(axios, 'get').mockImplementation(async () => ({ data: { amount: '1500000000', tokens: {
      ...spam, [USDC]: [{ account: 'usdc-account', amount: '2000000', decimals: 6, uiAmountString: '2' }] } } }));
    vi.spyOn(axios, 'post').mockImplementation(async (_url, body) => {
      const b = body as { method: string; params: [string[]] };
      if (b.method === 'getBalance') return { data: { result: { value: 1_500_000_000 } } };
      return { data: { result: { value: b.params[0].map(a => (a === 'usdc-account' ? { data: { parsed: { info: {
        owner: SOL_ADDRESS, mint: USDC, tokenAmount: { amount: '2000000', decimals: 6, uiAmountString: '2' } } } } } : null)) } } };
    });
    const { result, rerender, storage } = open([{ network: 'solana', address: SOL_ADDRESS, addedAt: 1 }], { coins });
    await pass(4000);
    rerender({ list: null });
    await pass(10 * 60_000 + 4000);
    const kept = JSON.parse(storage.getItem('chainAddressData') ?? '{}')[SOL_ADDRESS.toLowerCase()].accounts;
    expect(kept['usdc-account']).toBe(USDC);
    // (the directory here, Jupiter asks to wait: the node reads USDC still; not all of it, as before)
    get.mockImplementation(() => refused(429));
    rerender({ list: coins });
    await pass(4000);
    expect(symbols(result)).toEqual(['SOL', 'USDC']);
    expect(result.current.chainAddressRead(SOL_ADDRESS)).toBe(false);
  });

  it('one with more token accounts than are kept: what the node reads isn\'t all of it', async () => {
    const many = Object.fromEntries(Array.from({ length: KEPT_ACCOUNTS + 1 }, (_, i) =>
      [`mint${i}`, [{ account: `acc${i}`, amount: '1', decimals: 0, uiAmountString: '1' }]]));
    const get = vi.spyOn(axios, 'get').mockImplementation(async () => ({ data: { amount: '1500000000', tokens: many } }));
    vi.spyOn(axios, 'post').mockImplementation(async (_url, body) => nodeAnswer(body as { method: string }));
    const { result } = open([{ network: 'solana', address: SOL_ADDRESS, addedAt: 1 }], { coins });
    await pass(4000);
    expect(result.current.chainAddressRead(SOL_ADDRESS)).toBe(true);
    get.mockImplementation(() => refused(500));
    await pass(10 * 60_000 + 4000);
    expect(result.current.chainAddressRead(SOL_ADDRESS)).toBe(false);
  });

  it('while Jupiter asks to wait, the next address isn\'t held: the node reads it at once', async () => {
    const get = vi.spyOn(axios, 'get').mockImplementation(() => refused(429));
    const post = vi.spyOn(axios, 'post').mockImplementation(async (_url, body) => nodeAnswer(body as { method: string }));
    open([{ network: 'solana', address: SOL_ADDRESS, addedAt: 1 }, { network: 'solana', address: OTHER_SOL, addedAt: 2 }], { coins });
    await pass(4000);
    expect(get).toHaveBeenCalledTimes(1);
    expect(post.mock.calls.filter(([, b]) => (b as { method: string }).method === 'getBalance')).toHaveLength(2);
  });
});
