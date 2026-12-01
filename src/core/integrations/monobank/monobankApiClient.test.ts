import axios from 'axios';
import monobankApiClient from './monobankApiClient';
import AssetDTO, { fiat } from '../../domain/AssetDTO';

const account = (over: Record<string, unknown>) => ({
  id: 'a1', sendId: '', currencyCode: 980, cashbackType: 'UAH', balance: 0, creditLimit: 0,
  maskedPan: ['444111******5540'], type: 'black', iban: '', ...over,
});

function answer(data: unknown) {
  vi.spyOn(axios, 'get').mockResolvedValue({ status: 200, data });
}

describe('Monobank accounts', () => {
  afterEach(() => vi.restoreAllMocks());

  it('a card spent into its credit line loads, with what is owed as a negative amount', async () => {
    // 90 ₴ of a 100 ₴ credit line left: 10 ₴ owed
    answer({ name: 'Client', accounts: [account({ balance: 9000, creditLimit: 10000 })], jars: [] });
    const r = await monobankApiClient.getUserInfo('token');
    expect(r.success).toBe(true);
    expect(r.result.accounts.map((a: AssetDTO) => [a.id, a.currency, a.amount]))
      .toEqual([['monobank_a1', 'UAH', '-10']]);
  });

  it('own money above the credit line counts as itself; a card with nothing of its own is left out', async () => {
    answer({
      name: 'Client',
      accounts: [account({ id: 'own', balance: 12550, creditLimit: 10000 }), account({ id: 'zero', balance: 10000, creditLimit: 10000 })],
      jars: [],
    });
    const r = await monobankApiClient.getUserInfo('token');
    expect(r.result.accounts.map((a: AssetDTO) => [a.id, a.amount])).toEqual([['monobank_own', '25.5']]);
  });

  it('an account that cannot be shown is left out, and the others still load', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // gold (959) has no minor units in the currency table: no asset can be made of it
    answer({ name: 'Client', accounts: [account({ id: 'gold', currencyCode: 959, balance: 100 }), account({ id: 'uah', balance: 500 })], jars: [] });
    const r = await monobankApiClient.getUserInfo('token');
    expect(r.success).toBe(true);
    expect(r.result.accounts.map((a: AssetDTO) => a.id)).toEqual(['monobank_uah']);
  });

  it('a client without jars loads too', async () => {
    answer({ name: 'Client', accounts: [account({ balance: 500 })] });
    const r = await monobankApiClient.getUserInfo('token');
    expect(r.success).toBe(true);
    expect(r.result.jars).toEqual([]);
  });
});

describe('a holding', () => {
  it('may be negative only for a bank account, and is never zero', () => {
    const make = (amount: string, bank: boolean) => () => new AssetDTO('id', 'UAH', amount, 'UAH card', 2, fiat, false, bank);
    expect(make('-10', true)).not.toThrow();
    expect(make('-10', false)).toThrow();
    expect(make('0', true)).toThrow();
    expect(make('0', false)).toThrow();
  });
});
