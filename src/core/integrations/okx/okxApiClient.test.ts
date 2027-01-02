import axios from 'axios';
import { RestClient } from 'okx-api';
import { AssetType } from '../../domain/AssetDTO';
import okxApiClient, { okxAssetPart, okxRefused, summed } from './okxApiClient';
import { expectLogs } from '../../../testLogs';

expectLogs(/^not found precision for (TRY|PEN|RON|DOT)/);

describe("OKX's balances", () => {
  it('what is owed is an amount below zero, and the rest is there', async () => {
    const details = [{ ccy: 'BTC', eq: '0.5' }, { ccy: 'USDT', eq: '-100.25' }, { ccy: 'ETH', eq: '0' }];
    vi.spyOn(RestClient.prototype, 'getBalance').mockResolvedValue([{ details }] as never);
    const known = { BTC: { symbol: 'BTC', precision: 8 }, USDT: { symbol: 'USDT', precision: 8 } } as never;
    const assets = await okxApiClient.fetchSpotBalances({ apiKey: 'k', apiSecret: 's', apiPass: 'p' }, known);
    expect(assets.map((a) => [a.currency, a.amount])).toEqual([['BTC', '0.5'], ['USDT', '-100.25']]);
  });
});

describe("OKX's funding account and earn", () => {
  const credentials = { apiKey: 'k', apiSecret: 's', apiPass: 'p' };
  const known = { BTC: { symbol: 'BTC', precision: 8 }, USDT: { symbol: 'USDT', precision: 6 } } as never;
  afterEach(() => { vi.restoreAllMocks(); });

  it('funding: each coin above zero, as a holding of its own', async () => {
    vi.spyOn(RestClient.prototype, 'getBalances').mockResolvedValue([{ ccy: 'USDT', bal: '50.5', availBal: '50.5', frozenBal: '0' },
      { ccy: 'BTC', bal: '0', availBal: '0', frozenBal: '0' }] as never);
    const assets = await okxApiClient.fetchFundingBalances(credentials, known);
    expect(assets.map((a) => [a.id, a.currency, a.amount, a.name])).toEqual([['okx_funding_USDT', 'USDT', '50.5', 'USDT funding OKX']]);
    expect(okxAssetPart(assets[0].id)).toEqual({ part: 'funding', ccy: 'USDT' });
  });

  it('Simple Earn with its earnings, and on-chain earn: what its orders put in, a coin\'s orders added up, each a holding of its own', async () => {
    vi.spyOn(RestClient.prototype, 'getSavingBalance').mockResolvedValue([
      { ccy: 'USDT', amt: '11.0010737453457821', earnings: '0.0010737', loanAmt: '11.00106307', pendingAmt: '0.0000106745' }] as never);
    vi.spyOn(RestClient.prototype, 'getActiveStakingOrders').mockResolvedValue([
      { ordId: '1', ccy: 'USDT', state: '1', investData: [{ ccy: 'USDT', amt: '100' }], earningData: [{ ccy: 'USDT', earningType: '0', earnings: '0.5' }] },
      { ordId: '2', ccy: 'DOT', state: '9', investData: [{ ccy: 'DOT', amt: '2' }] },
      { ordId: '3', ccy: 'USDT', state: '1', investData: [{ ccy: 'USDT', amt: '50.5' }] }] as never);
    expect((await okxApiClient.fetchEarnBalances(credentials, known)).map((a) => [a.id, a.amount, a.name]))
      .toEqual([['okx_earn_USDT', '11.0010737453457821', 'USDT earn OKX']]);
    const onchain = await okxApiClient.fetchOnchainBalances(credentials, known);
    expect(onchain.map((a) => [a.id, a.amount, a.name]))
      .toEqual([['okx_onchain_USDT', '150.5', 'USDT on-chain earn OKX'], ['okx_onchain_DOT', '2', 'DOT on-chain earn OKX']]);
    expect(okxAssetPart(onchain[0].id)).toEqual({ part: 'onchain', ccy: 'USDT' });
    // (a speck is written out, nothing is left at zero)
    expect(summed('onchain', [{ ccy: 'BTC', amt: '0.00000005' }, { ccy: 'BTC', amt: '0.00000005' }, { ccy: 'ETH', amt: '0' }], known)
      .map((a) => a.amount)).toEqual(['0.0000001']);
  });

  it("OKX's \"too frequent\" and \"temporarily unavailable\" are tried again, not taken for a no", () => {
    expect(['50040', '50046', '50061', '51054', '58007', '50011'].map((code) => okxRefused({ code, msg: 'x' }))).toEqual(Array(6).fill(false));
    expect([okxRefused({ code: '50120', msg: 'x' }), okxRefused(new TypeError('Failed to fetch'))]).toEqual([true, false]);
  });

  it('an answer that is no list is an error: the balances shown stay', async () => {
    vi.spyOn(RestClient.prototype, 'getBalances').mockResolvedValue(undefined as never);
    await expect(okxApiClient.fetchFundingBalances(credentials, known)).rejects.toThrow('without the funding account');
    vi.spyOn(RestClient.prototype, 'getSavingBalance').mockResolvedValue({} as never);
    await expect(okxApiClient.fetchEarnBalances(credentials, known)).rejects.toThrow('without the Simple Earn');
    vi.spyOn(RestClient.prototype, 'getActiveStakingOrders').mockResolvedValue({} as never);
    await expect(okxApiClient.fetchOnchainBalances(credentials, known)).rejects.toThrow('without the on-chain earn');
  });
});

describe("OKX's market list", () => {
  const pair = (baseCcy: string, quoteCcy: string, lotSz = '0.0001', state = 'live') => ({ baseCcy, quoteCcy, lotSz, state });
  afterEach(() => { vi.restoreAllMocks(); });

  it('has the money coins are bought for too, and such money is money whatever its code', async () => {
    vi.spyOn(axios, 'get').mockResolvedValue({ data: { data: [pair('BTC', 'USDT'), pair('BTC', 'EUR'), pair('BTC', 'PEN'), pair('RON', 'USDT'), pair('NEW', 'CLP', '1', 'preopen')] } });
    const { result } = await okxApiClient.fetchCurrencies();
    expect(result).toEqual({
      BTC: { symbol: 'BTC', precision: 4 }, RON: { symbol: 'RON', precision: 4 },
      EUR: { symbol: 'EUR', precision: 2, pays: true }, PEN: { symbol: 'PEN', precision: 2, pays: true },
    });
    const details = ['PEN', 'RON', 'TRY'].map((ccy) => ({ ccy, eq: '5.5' }));
    vi.spyOn(RestClient.prototype, 'getBalance').mockResolvedValue([{ details }] as never);
    const types = async (known: unknown) => (await okxApiClient.fetchSpotBalances({ apiKey: 'k', apiSecret: 's', apiPass: 'p' }, known as never))
      .map((a) => (a.type === AssetType.fiat ? 'money' : 'coin'));
    expect(await types(result)).toEqual(['money', 'coin', 'money']);
    // (a list saved by an earlier version, or none)
    expect([await types({ BTC: { symbol: 'BTC', precision: 8 } }), await types(null)]).toEqual([['coin', 'coin', 'money'], ['coin', 'coin', 'money']]);
  });
});
