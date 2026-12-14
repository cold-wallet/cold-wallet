import { RestClient } from 'okx-api';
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
