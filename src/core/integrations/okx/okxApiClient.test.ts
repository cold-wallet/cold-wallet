import axios from 'axios';
import { RestClient } from 'okx-api';
import { AssetType } from '../../domain/AssetDTO';
import okxApiClient from './okxApiClient';

describe("OKX's balances", () => {
  it('what is owed is an amount below zero, and the rest is there', async () => {
    const details = [{ ccy: 'BTC', eq: '0.5' }, { ccy: 'USDT', eq: '-100.25' }, { ccy: 'ETH', eq: '0' }];
    vi.spyOn(RestClient.prototype, 'getBalance').mockResolvedValue([{ details }] as never);
    const known = { BTC: { symbol: 'BTC', precision: 8 }, USDT: { symbol: 'USDT', precision: 8 } } as never;
    const assets = await okxApiClient.fetchSpotBalances({ apiKey: 'k', apiSecret: 's', apiPass: 'p' }, known);
    expect(assets.map((a) => [a.currency, a.amount])).toEqual([['BTC', '0.5'], ['USDT', '-100.25']]);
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
