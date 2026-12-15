import axios from 'axios';
import monobankApiClient, { MONOBANK_UNREADABLE } from './monobankApiClient';
import AssetDTO, { fiat } from '../../domain/AssetDTO';

const account = (over: Record<string, unknown>) => ({
  id: 'a1', sendId: '', currencyCode: 980, cashbackType: 'UAH', balance: 0, creditLimit: 0,
  maskedPan: ['444111******5540'], type: 'black', iban: '', ...over,
});
const jar = (over: Record<string, unknown>) => ({
  id: 'j1', sendId: '', title: 'Trip', description: '', currencyCode: 980, balance: 0, goal: 0, ...over,
});

function answer(data: unknown) {
  vi.spyOn(axios, 'get').mockResolvedValue({ status: 200, data });
}

async function load(data: unknown) {
  answer(data);
  const r = await monobankApiClient.getUserInfo('token');
  if (!r.success || !r.result) throw new Error(`did not load: ${r.error}`);
  return r.result;
}

const amounts = (assets: AssetDTO[]) => assets.map((a) => [a.id, a.amount]);

afterEach(() => vi.restoreAllMocks());

describe('Monobank accounts', () => {
  it('a card spent into its credit line loads, with what is owed as a negative amount', async () => {
    // 90 ₴ of a 100 ₴ credit line left: 10 ₴ owed
    const r = await load({ name: 'Client', accounts: [account({ balance: 9000, creditLimit: 10000 })], jars: [] });
    expect(r.data.accounts.map((a) => [a.id, a.currency, a.amount])).toEqual([['monobank_a1', 'UAH', '-10']]);
    expect(r.unread).toEqual([]);
  });

  it('own money above the credit line counts as itself; a card with nothing of its own is left out', async () => {
    const r = await load({
      name: 'Client',
      accounts: [account({ id: 'own', balance: 12550, creditLimit: 10000 }), account({ id: 'zero', balance: 10000, creditLimit: 10000 })],
      jars: [],
    });
    expect(amounts(r.data.accounts)).toEqual([['monobank_own', '25.5']]);
    expect(r.unread).toEqual([]);
  });

  it('an account in a currency without minor units in the table (gold) loads with two decimals', async () => {
    const r = await load({ name: 'Client', accounts: [account({ id: 'gold', currencyCode: 959, balance: 150 })], jars: [] });
    expect(r.data.accounts.map((a) => [a.currency, a.amount, a.decimalScale])).toEqual([['XAU', '1.5', 2]]);
  });

  it('an account that cannot be read is reported as unread, the others still load, and the log names no card', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = await load({ name: 'Client', accounts: [account({ id: 'odd', balance: 'lots' }), account({ id: 'uah', balance: 500 })], jars: [] });
    expect(amounts(r.data.accounts)).toEqual([['monobank_uah', '5']]);
    expect(r.unread).toEqual([{ id: 'monobank_odd', name: 'Card 444111******5540' }]);
    expect(JSON.stringify(error.mock.calls)).not.toContain('5540');
  });
});

describe('Monobank jars', () => {
  it('a client without jars loads too', async () => {
    const r = await load({ name: 'Client', accounts: [account({ balance: 500 })] });
    expect(r.data.jars).toEqual([]);
  });

  it('an empty jar, or one below zero (a jar is never in credit), is no holding', async () => {
    const r = await load({ name: 'Client', accounts: [], jars: [jar({ id: 'empty' }), jar({ id: 'odd', balance: -100 }), jar({ id: 'trip', balance: 2500 })] });
    expect(amounts(r.data.jars)).toEqual([['monobank_jar_trip', '25']]);
  });

  it('a jar that cannot be read is reported as unread, and the others still load', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = await load({ name: 'Client', accounts: [], jars: [jar({ id: 'odd', balance: null }), jar({ id: 'trip', balance: 2500 })] });
    expect(amounts(r.data.jars)).toEqual([['monobank_jar_trip', '25']]);
    expect(r.unread).toEqual([{ id: 'monobank_jar_odd', name: 'Jar Trip' }]);
  });
});

describe('a Monobank answer that cannot be read', () => {
  it('fails as unreadable, and the log holds nothing of it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    for (const data of [
      { name: 'Client', accounts: { a1: account({}) }, jars: [] },
      { accounts: [account({ balance: 500 })], jars: [] },
      { name: 'Client', accounts: [], jars: 'none' },
    ]) {
      answer(data);
      const r = await monobankApiClient.getUserInfo('token');
      expect([r.success, r.code, r.error]).toEqual([false, 0, MONOBANK_UNREADABLE]);
    }
    expect(JSON.stringify([...warn.mock.calls, ...error.mock.calls])).not.toContain('5540');
  });

  it('a request that failed is no unreadable answer: its status stays', async () => {
    vi.spyOn(axios, 'get').mockRejectedValue(Object.assign(new axios.AxiosError('Too many'), { response: { status: 429, data: { errorDescription: 'Too many requests' } } }));
    const r = await monobankApiClient.getUserInfo('token');
    expect([r.success, r.code, r.error]).toEqual([false, 429, 'Too many requests']);
  });

  it.each([
    ['given up in time, as such', new axios.AxiosError('no answer in time', axios.AxiosError.ECONNABORTED), 'no answer in time'],
    ['failed on the way, in no words of its own', new axios.AxiosError('Network Error', axios.AxiosError.ERR_NETWORK), ''],
  ])('a request that got no answer is said %s', async (_what, error, said) => {
    vi.spyOn(axios, 'get').mockRejectedValue(error);
    for (const r of [await monobankApiClient.getUserInfo('token'), await monobankApiClient.fetchMonobankRatesAndCurrencies()]) {
      expect([r.success, r.code, r.error]).toEqual([false, 0, said]);
    }
  });
});

describe('a holding', () => {
  it('may be negative only at a bank or an exchange, and is never zero', () => {
    const make = (amount: string, ...source: boolean[]) => () => new AssetDTO('id', 'UAH', amount, 'UAH card', 2, fiat, ...source as []);
    const sources = [[true], [false, true], [false, false, true], [false, false, false, true]];
    sources.forEach((source) => {
      expect(make('-10', ...source)).not.toThrow();
      expect(make('0', ...source)).toThrow();
    });
    expect(make('-10')).toThrow();
    expect(make('0')).toThrow();
  });
});
