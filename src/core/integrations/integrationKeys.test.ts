import UserData, { UserSettings } from '../domain/UserData';
import {
  anySwitchedOn, anythingSaved, ccxtFields, isSwitchedOn, keysSaved, ownFields, savedKeys, withKeys, withoutKeys, withSwitch,
} from './integrationKeys';

const wallet = (settings: Partial<UserSettings> = {}) => new UserData('w', Object.assign(new UserSettings(), settings));
const kraken = { enabled: false, apiKey: 'k', apiSecret: 's', password: null, additionalSetting: 'x' };
const KEYS = { key: 'k', secret: 's', pass: ' p ', sub: 'mine', token: 't', uid: '123456' };

describe.each(['binance', 'okx', 'monobank', 'kucoin'])('the keys of %s', (name) => {
  const ids = (ownFields(name) ?? ccxtFields(name, ['apiKey', 'secret', 'password']) ?? []).map((f) => f.id);
  const keys = Object.fromEntries(ids.map((id) => [id, KEYS[id]]));

  it('are saved without switching it on, read back as saved, and removed', () => {
    const saved = withKeys(wallet(), name, keys);
    expect(savedKeys(saved.settings, name)).toEqual(keys);
    expect([keysSaved(saved.settings, name), isSwitchedOn(saved.settings, name)]).toEqual([true, false]);
    expect(withKeys(saved, name, keys)).toBe(saved); // (nothing to save)
    const gone = withoutKeys(saved, name);
    expect([keysSaved(gone.settings, name), anythingSaved(gone.settings, name)]).toEqual([false, false]);
    expect(withoutKeys(gone, name)).toBe(gone);
  });

  it('do not change while it is on', () => {
    const on = withSwitch(withKeys(wallet(), name, keys), name, true);
    expect([isSwitchedOn(on.settings, name), anySwitchedOn(on.settings)]).toEqual([true, true]);
    expect(withKeys(on, name, {})).toBe(on);
    expect(withoutKeys(on, name)).toBe(on);
    const off = withSwitch(on, name, false);
    expect(savedKeys(off.settings, name)).toEqual(keys);
    expect(anySwitchedOn(off.settings)).toBe(false);
  });
});

it('changes one exchange and leaves the others', () => {
  const now = wallet({ integrations: { kraken, bybit: { ...kraken, enabled: true } }, binanceIntegrationApiKey: 'b' });
  const next = withKeys(now, 'kraken', { key: 'k2', secret: 's2' });
  expect(next.settings.integrations).toEqual({
    kraken: { ...kraken, apiKey: 'k2', apiSecret: 's2' }, bybit: { ...kraken, enabled: true },
  });
  expect(next.settings.binanceIntegrationApiKey).toBe('b');
  expect(Object.keys(withoutKeys(next, 'kraken').settings.integrations)).toEqual(['bybit']);
  expect(withSwitch(now, 'gone', true)).toBe(now);
});

it('asks of a ccxt exchange what it needs, and says when that cannot be given', () => {
  expect(ccxtFields('kraken')?.map((f) => f.label)).toEqual(['Kraken API key', 'Kraken API secret']);
  expect(ccxtFields('kucoin', ['password', 'secret', 'apiKey'])?.map((f) => [f.id, !!f.verbatim]))
    .toEqual([['key', false], ['secret', false], ['pass', true]]);
  expect(ccxtFields('onetrading', ['apiKey'])?.map((f) => f.id)).toEqual(['key']);
  expect(ccxtFields('hyperliquid', ['walletAddress', 'privateKey'])).toBeNull();
  // (Revolut X's private key is one the user makes, kept where a secret is, and asked first: it is made before the API
  // key is given; another's is a wallet's)
  expect(ccxtFields('revolutx', ['apiKey', 'privateKey'])?.map((f) => [f.id, f.label, f.secret]))
    .toEqual([['secret', 'Revolut X private key', true], ['key', 'Revolut X API key', true]]);
  expect(ccxtFields('dydx', ['apiKey', 'privateKey'])).toBeNull();
  // (Coinmate's client ID: the account's number, shown as typed, and asked first, as Coinmate shows it)
  expect(ccxtFields('coinmate', ['apiKey', 'secret', 'uid'])?.map((f) => [f.id, f.label, f.secret]))
    .toEqual([['uid', 'Coinmate client ID', false], ['key', 'Coinmate API key', true], ['secret', 'Coinmate API secret', true]]);
  expect(ccxtFields('ndax', ['apiKey', 'secret', 'uid', 'login', 'password'])).toBeNull();
  expect(ccxtFields('unknown', [])).toBeNull();
});

it("an exchange's client ID is kept where its additional setting is, and left as it is by keys saved without it", () => {
  const saved = withKeys(wallet(), 'coinmate', { uid: '123456', key: 'k', secret: 's' });
  expect(saved.settings.integrations?.coinmate?.additionalSetting).toBe('123456');
  expect(savedKeys(saved.settings, 'coinmate')).toEqual({ uid: '123456', key: 'k', secret: 's', pass: '' });
  expect(withKeys(saved, 'coinmate', { key: 'k2', secret: 's' }).settings.integrations?.coinmate?.additionalSetting).toBe('123456');
  const cleared = withKeys(saved, 'coinmate', { uid: '', key: 'k', secret: 's' });
  expect([cleared.settings.integrations?.coinmate?.additionalSetting, savedKeys(cleared.settings, 'coinmate').uid]).toEqual([null, undefined]);
  // (none: nothing of it among the keys of another)
  expect(savedKeys(withKeys(wallet(), 'kraken', { key: 'k', secret: 's' }).settings, 'kraken')).toEqual({ key: 'k', secret: 's', pass: '' });
});

it('OKX without its pass-phrase is not ready; without a sub-account it is', () => {
  expect(keysSaved(withKeys(wallet(), 'okx', { key: 'k', secret: 's' }).settings, 'okx')).toBe(false);
  expect(keysSaved(withKeys(wallet(), 'okx', { key: 'k', secret: 's', pass: 'p' }).settings, 'okx')).toBe(true);
});
