import axios from 'axios';
import { RestClient } from 'okx-api';
import { AssetType } from '../../domain/AssetDTO';
import okxApiClient, { earnAssets, okxAssetPart } from './okxApiClient';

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

  it('earn: Simple Earn with its earnings, and what on-chain earn orders put in, a coin\'s parts added up', async () => {
    vi.spyOn(RestClient.prototype, 'getSavingBalance').mockResolvedValue([
      { ccy: 'USDT', amt: '11.0010737453457821', earnings: '0.0010737', loanAmt: '11.00106307', pendingAmt: '0.0000106745' }] as never);
    vi.spyOn(RestClient.prototype, 'getActiveStakingOrders').mockResolvedValue([
      { ordId: '1', ccy: 'USDT', state: '1', investData: [{ ccy: 'USDT', amt: '100' }], earningData: [{ ccy: 'USDT', earningType: '0', earnings: '0.5' }] },
      { ordId: '2', ccy: 'DOT', state: '9', investData: [{ ccy: 'DOT', amt: '2' }] }] as never);
    const assets = await okxApiClient.fetchEarnBalances(credentials, known);
    expect(assets.map((a) => [a.id, a.amount])).toEqual([['okx_earn_USDT', '111.00107374534578'], ['okx_earn_DOT', '2']]);
    // (a speck is written out, nothing is left at zero)
    expect(earnAssets([{ ccy: 'BTC', amt: '0.0000001' }, { ccy: 'ETH', amt: '0' }], [], known).map((a) => a.amount)).toEqual(['0.0000001']);
  });

  it('one of the two OKX refuses holds nothing, the other is there; a failure for now, or both refused, fails it all', async () => {
    const refused = { code: '51000', msg: 'not offered' };
    const savings = vi.spyOn(RestClient.prototype, 'getSavingBalance').mockResolvedValue([{ ccy: 'USDT', amt: '500' }] as never);
    const orders = vi.spyOn(RestClient.prototype, 'getActiveStakingOrders').mockRejectedValue(refused);
    expect((await okxApiClient.fetchEarnBalances(credentials, known)).map((a) => [a.currency, a.amount])).toEqual([['USDT', '500']]);
    orders.mockRejectedValue({ code: '50011', msg: 'Too Many Requests' });
    await expect(okxApiClient.fetchEarnBalances(credentials, known)).rejects.toMatchObject({ code: '50011' });
    orders.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(okxApiClient.fetchEarnBalances(credentials, known)).rejects.toThrow('Failed to fetch');
    savings.mockRejectedValue(refused);
    orders.mockRejectedValue(refused);
    await expect(okxApiClient.fetchEarnBalances(credentials, known)).rejects.toBe(refused);
  });

  it('an answer that is no list is an error: the balances shown stay', async () => {
    vi.spyOn(RestClient.prototype, 'getBalances').mockResolvedValue(undefined as never);
    await expect(okxApiClient.fetchFundingBalances(credentials, known)).rejects.toThrow('without the funding account');
    vi.spyOn(RestClient.prototype, 'getSavingBalance').mockResolvedValue([] as never);
    vi.spyOn(RestClient.prototype, 'getActiveStakingOrders').mockResolvedValue({} as never);
    await expect(okxApiClient.fetchEarnBalances(credentials, known)).rejects.toThrow('without the on-chain earn');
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
