// The keys of an integration in Settings: Save keeps them, the switch turns it on; they can be saved and changed
// again as often as needed while it is off, and don't change while it is on.
import React, { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type Props from '../Props';
import UserData, { UserSettings } from '../../domain/UserData';
import { savedKeys, withKeys, withoutKeys, withSwitch } from '../../integrations/integrationKeys';
import type { Refusal } from '../../integrations/connecting';
import { type RefreshStatus, begin, fail, succeed } from '../../refresh/refreshState';
import SettingsDialog from './SettingsDialog';
import { storeOf } from '../../refresh/refreshTestKit';

const { connector } = vi.hoisted(() => ({ connector: { getRequiredCredentials: vi.fn(), getExchangesAsync: vi.fn() } }));
vi.mock('../../integrations/ccxt/ccxtConnector', () => ({ default: connector }));

const exchange = (more = {}) => ({ enabled: false, apiKey: 'k', apiSecret: 's', password: null, additionalSetting: null, ...more });

let status: RefreshStatus = {};
function open(name: string, settings: Partial<UserSettings> = {}, asked: { connecting?: boolean; refused?: Refusal } = {}, listed = true) {
  let wallet = new UserData('w', Object.assign(new UserSettings(), settings));
  let set: { wallet: (w: UserData) => void; asked: (a: typeof asked) => void };
  const turn = vi.fn();
  const change = (next: UserData) => { wallet = next; set.wallet(next); };
  function App() {
    const [data, setData] = useState(wallet);
    const [now, setNow] = useState(asked);
    set = { wallet: setData, asked: setNow };
    const base: Record<string, unknown> = {
      userData: data, userDataHolder: { pinCodeEncrypted: false }, browserWallets: [], walletsSearched: true, refresh: { store: storeOf(() => status) }, allAssets: [],
      integrationSwitches: { connecting: () => !!now.connecting, refused: () => now.refused ?? null, turn, forgetRefusal: vi.fn() },
      saveIntegrationKeys: (n: string, keys: Record<string, string>) => change(withKeys(wallet, n, keys)),
      removeIntegrationKeys: (n: string) => change(withoutKeys(wallet, n)),
    };
    return <SettingsDialog props={new Proxy(base, { get: (t, k: string) => (k in t ? t[k] : /^set/.test(k) ? vi.fn() : undefined) }) as unknown as Props} onClose={vi.fn()} />;
  }
  render(<App />);
  // (its row in the list of integrations opens it, as a tap does)
  if (name && listed) fireEvent.click(document.querySelector(`.intg__name[data-view="${name}"]`) as HTMLElement);
  return {
    turn, saved: () => savedKeys(wallet.settings, name), wallet: () => wallet,
    answer: (a: typeof asked, on = false) => act(() => { set.asked(a); change(withSwitch(wallet, name, on)); }),
  };
}
/** An exchange with no keys saved yet, which has no row in the list: picked from the exchanges to add. */
async function add(name: string, settings: Partial<UserSettings> = {}) {
  connector.getExchangesAsync.mockResolvedValueOnce([name]);
  const t = open(name, settings, {}, false);
  fireEvent.click(screen.getByRole('button', { name: /^Add exchange/ }));
  await act(() => Promise.resolve());
  fireEvent.mouseDown(document.getElementById(`xpick-${name}`) as HTMLElement);
  return t;
}
const field = (label: string) => screen.getByPlaceholderText(label) as HTMLInputElement;
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const toggle = () => document.querySelector('.enable-row .switch') as HTMLButtonElement;
const note = () => document.querySelector('.enable-row small')?.textContent;
const save = () => screen.getByRole('button', { name: /^Saved?$/ }) as HTMLButtonElement;

beforeEach(() => {
  status = {};
  connector.getRequiredCredentials.mockReset().mockResolvedValue(['apiKey', 'secret']);
  connector.getExchangesAsync.mockReset().mockResolvedValue([]);
});

it('keys are saved while it is off, changed and saved again, and only then it can be turned on', () => {
  const t = open('binance');
  expect([save().disabled, toggle().disabled, note()]).toEqual([true, true, 'Save the keys to turn it on']);
  type('Binance API key', ' one ');
  expect(save().disabled).toBe(true); // (the secret is missing)
  type('Binance API secret', 'two');
  expect([save().disabled, toggle().disabled]).toEqual([false, true]);
  fireEvent.click(save());
  expect(t.saved()).toEqual({ key: 'one', secret: 'two' });
  expect([save().textContent, save().disabled, toggle().disabled, note()]).toEqual(['Saved', true, false, 'Keys saved. Turn it on to load balances.']);
  expect(document.activeElement).toBe(toggle());

  type('Binance API secret', 'three');
  expect([save().textContent, save().disabled, toggle().disabled, note()]).toEqual(['Save', false, true, 'Save the changes to turn it on']);
  // (back to what is saved: nothing to save)
  type('Binance API secret', 'two');
  expect([save().disabled, toggle().disabled, note()]).toEqual([true, false, 'Keys saved']);
  type('Binance API secret', 'three');
  fireEvent.click(save());
  expect(t.saved()).toEqual({ key: 'one', secret: 'three' });
  expect(t.turn).not.toHaveBeenCalled(); // (Save turns nothing on)
  fireEvent.click(toggle());
  expect(t.turn.mock.calls).toEqual([['binance', true]]);
});

it('while it is connecting and on, the keys are shown but not changed', () => {
  const t = open('monobank', { monobankIntegrationToken: 'tok' }, { connecting: true });
  const locked = () => {
    expect(field('Monobank API token').readOnly).toBe(true);
    expect(screen.queryByRole('button', { name: /^Save|^Remove/ })).toBeNull();
    expect(screen.getByText('Turn it off to change the token.')).toBeTruthy();
    fireEvent.click(toggle());
    expect(t.turn).toHaveBeenLastCalledWith('monobank', false);
  };
  expect(screen.getByText('Connecting…')).toBeTruthy();
  locked();
  t.answer({}, true);
  expect(screen.getByText('On')).toBeTruthy();
  locked();
  fireEvent.click(screen.getByRole('button', { name: 'Show Monobank API token' }));
  expect(field('Monobank API token').type).toBe('text');
  t.answer({}, false);
  expect(field('Monobank API token').readOnly).toBe(false);
  expect(field('Monobank API token').value).toBe('tok');
});

it('turned down, it says so at the switch, until the keys are changed', () => {
  const t = open('binance', { binanceIntegrationApiKey: 'k', binanceIntegrationApiSecret: 's' }, { refused: 'rejected' });
  expect(note()).toBe('Binance didn’t accept the keys. Check them and their permissions.');
  expect(toggle().disabled).toBe(false);
  type('Binance API key', 'k2');
  expect(note()).toBe('Save the changes to turn it on');
  expect(t.saved().key).toBe('k');
});

it('what is typed and not saved goes with the form', () => {
  const t = open('binance', { binanceIntegrationApiKey: 'k', binanceIntegrationApiSecret: 's' });
  type('Binance API key', 'k2');
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  fireEvent.click(screen.getByRole('button', { name: 'Binance' }));
  expect(field('Binance API key').value).toBe('•'); // (the saved one, hidden)
  expect(t.saved().key).toBe('k');
});

it('removing the keys is asked about; an exchange leaves the list with them', () => {
  const t = open('kraken', { integrations: { kraken: exchange(), bybit: exchange() } });
  const ask = () => { fireEvent.click(screen.getByRole('button', { name: 'Remove keys' })); return within(screen.getByRole('dialog', { name: 'Remove the Kraken keys?' })); };
  fireEvent.click(ask().getByRole('button', { name: 'Cancel' }));
  expect(t.saved().key).toBe('k');
  fireEvent.click(ask().getByRole('button', { name: 'Remove' }));
  expect(Object.keys(t.wallet().settings.integrations)).toEqual(['bybit']);
  expect(screen.queryByRole('button', { name: 'Kraken' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Bybit' })).toBeTruthy();
});

describe('the monobank token', () => {
  const touch = (on: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: on && q.includes('coarse') }));
  /** what is copied; none: the browser doesn't give it */
  const copied = (read: () => Promise<string>) => Object.assign(navigator, { clipboard: { readText: vi.fn(read) } });
  const TOKEN = 'Monobank API token';
  const link = () => screen.queryByRole('link', { name: 'Get a token' });
  const paste = () => screen.queryByRole('button', { name: 'Paste' }) as HTMLButtonElement;
  const tap = () => act(async () => { fireEvent.click(paste()); await Promise.resolve(); });
  const hint = () => document.querySelector('.cfg-fields .hint')?.textContent;
  const NOT_GIVEN = 'The browser didn’t give what was copied: paste it into the field.';
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); Object.assign(navigator, { clipboard: undefined }); });

  it('a computer has a button beside the field, to the page that gives it, and pastes with its keyboard', () => {
    touch(false);
    copied(async () => 'abc');
    open('monobank');
    expect([link()?.getAttribute('href'), link()?.getAttribute('target')]).toEqual(['https://api.monobank.ua/', '_blank']);
    expect(link()?.parentElement?.contains(field(TOKEN))).toBe(true);
    expect([paste(), hint()]).toEqual([null, 'Sign in on the page it opens, copy the token and paste it here.']);
  });

  it('a phone pastes it with a tap: it is saved, and turned on, only as one typed is', async () => {
    touch(true);
    copied(async () => ' abc\n');
    const t = open('monobank');
    expect(link()?.parentElement).toBe(paste().parentElement);
    expect(link()?.parentElement?.contains(field(TOKEN))).toBe(false);
    expect(hint()).toBe('Sign in on the page it opens and copy the token, then tap Paste.');
    await tap();
    expect([field(TOKEN).value, field(TOKEN).className, save().disabled, toggle().disabled]).toEqual(['abc', 'is-masked', false, true]);
    expect([t.saved().token, t.turn.mock.calls.length]).toEqual(['', 0]);
    fireEvent.click(save());
    expect([t.saved().token, toggle().disabled]).toEqual(['abc', false]);
  });

  it('one pasted over a saved one takes its place, not added to its dots', async () => {
    touch(true);
    copied(async () => 'new');
    const t = open('monobank', { monobankIntegrationToken: 'old' });
    await tap();
    fireEvent.click(save());
    expect(t.saved().token).toBe('new');
  });

  it.each<[string, () => Promise<string>]>([
    ['the browser refuses', async () => { throw new Error('no'); }],
    ['nothing is copied', async () => '  '],
  ])('where %s, it says so, and what is in the field stays', async (_, read) => {
    touch(true);
    copied(read);
    open('monobank');
    type(TOKEN, 'typed');
    await tap();
    expect([hint(), field(TOKEN).value, document.activeElement === field(TOKEN)]).toEqual([NOT_GIVEN, 'typed', true]);
    type(TOKEN, 'typed more');
    expect(hint()).not.toBe(NOT_GIVEN);
  });

  it('a phone whose browser gives nothing copied has no such button', () => {
    touch(true);
    open('monobank');
    expect([!!link(), paste(), hint()]).toEqual([true, null, 'Sign in on the page it opens, copy the token and paste it here.']);
  });

  it('while it is on, it has neither; what the browser gives only then is left out', async () => {
    touch(true);
    let give = (_: string) => {};
    copied(() => new Promise((r) => { give = r; }));
    const t = open('monobank', { monobankIntegrationToken: 'old' });
    await tap();
    t.answer({}, true);
    expect([link(), paste(), hint()]).toEqual([null, null, undefined]);
    await act(async () => { give('new'); await Promise.resolve(); });
    t.answer({}, false);
    expect([field(TOKEN).value, t.saved().token]).toEqual(['•••', 'old']);
  });

  it('others have a link to how it is done there, and no such buttons', () => {
    touch(true);
    copied(async () => 'abc');
    open('binance');
    expect([link(), paste(), !!screen.queryByRole('link', { name: 'How to create Binance API keys' })]).toEqual([null, null, true]);
  });
});

describe('Revolut X, signed for with a private key the user makes', () => {
  // (Node's own: `node:crypto` is the browser's stand-in here)
  const { generateKeyPairSync } = process.getBuiltinModule('node:crypto');
  const pair = () => generateKeyPairSync('ed25519', { privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  const publicShown = () => document.querySelector('#own-key-public')?.textContent ?? undefined;
  beforeEach(() => connector.getRequiredCredentials.mockResolvedValue(['apiKey', 'privateKey']));
  /** The form, once it knows what the exchange asks for (its fields are the same before). */
  const shown = async () => { await screen.findByPlaceholderText('Revolut X private key'); await act(() => Promise.resolve()); };

  it('makes one here, kept at once, and shows its public half to give the exchange', async () => {
    const t = await add('revolutx');
    await shown();
    const make = screen.getByRole('button', { name: 'Make a key pair here' });
    // (the private key is asked first: it is made before the exchange gives the API key)
    expect([...document.querySelectorAll('.cfg-fields input')].map((i) => (i as HTMLInputElement).placeholder))
      .toEqual(['Revolut X private key', 'Revolut X API key']);
    fireEvent.click(make);
    const { secret = '' } = t.saved();
    expect(secret).toMatch(/^-----BEGIN PRIVATE KEY-----\n[A-Za-z0-9+/=]{64}\n-----END PRIVATE KEY-----\n$/);
    expect(publicShown()).toMatch(/^-----BEGIN PUBLIC KEY-----\n[A-Za-z0-9+/=]{60}\n-----END PUBLIC KEY-----$/);
    expect(screen.queryByRole('button', { name: 'Make a key pair here' })).toBeNull();
    type('Revolut X API key', 'a'.repeat(64));
    fireEvent.click(save());
    expect(t.saved()).toEqual({ key: 'a'.repeat(64), secret, pass: '' });
    expect(toggle().disabled).toBe(false);
  });

  it('one made here is hidden, also where the one typed before it was shown', async () => {
    await add('revolutx');
    await shown();
    type('Revolut X private key', 'typed');
    fireEvent.click(screen.getByRole('button', { name: 'Show Revolut X private key' }));
    expect(field('Revolut X private key').value).toBe('typed');
    type('Revolut X private key', '');
    fireEvent.click(screen.getByRole('button', { name: 'Make a key pair here' }));
    expect(field('Revolut X private key').value).toMatch(/^•+$/);
  });

  it('takes one made elsewhere, and shows the public half the exchange has of it', async () => {
    const { privateKey, publicKey } = pair();
    await add('revolutx');
    await shown();
    type('Revolut X private key', privateKey.replace(/\n/g, ' '));
    type('Revolut X API key', 'a'.repeat(64));
    expect([publicShown(), save().disabled]).toEqual([publicKey.trim(), false]);
  });

  it('says what is wrong where it is the public half, or no key, and keeps it from being saved', async () => {
    await add('revolutx');
    await shown();
    type('Revolut X API key', 'a'.repeat(64));
    type('Revolut X private key', pair().publicKey);
    expect([screen.getByRole('alert').textContent, save().disabled, publicShown()])
      .toEqual(['This is the public key. The private one goes here.', true, undefined]);
    type('Revolut X private key', 'made-up-secret');
    expect([screen.getByRole('alert').textContent, save().disabled])
      .toEqual(['This isn’t an Ed25519 private key. Paste all of it, with its BEGIN and END lines.', true]);
  });

  it('replaces a saved one only once that is confirmed, and the API key given for it with it', async () => {
    const { privateKey } = pair();
    const t = open('revolutx', { integrations: { revolutx: exchange({ apiKey: 'a'.repeat(64), apiSecret: privateKey.trim() }) } });
    await shown();
    // (cleared, to paste or make another)
    type('Revolut X private key', '');
    fireEvent.click(screen.getByRole('button', { name: 'Make a key pair here' }));
    const asked = within(screen.getByRole('dialog', { name: 'Replace the Revolut X private key?' }));
    fireEvent.click(asked.getByRole('button', { name: 'Cancel' }));
    expect(t.saved()).toEqual({ key: 'a'.repeat(64), secret: privateKey.trim(), pass: '' });
    fireEvent.click(screen.getByRole('button', { name: 'Make a key pair here' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Replace the Revolut X private key?' })).getByRole('button', { name: 'Replace' }));
    const { key, secret = '' } = t.saved();
    expect([key, secret === privateKey.trim(), /^-----BEGIN PRIVATE KEY-----\n/.test(secret)]).toEqual(['', false, true]);
    expect([field('Revolut X API key').value, publicShown()?.startsWith('-----BEGIN PUBLIC KEY-----')]).toEqual(['', true]);
  });

  it('says "Copied" of the public key copied, for a moment, and not of one made after it', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    vi.useFakeTimers();
    try {
      await add('revolutx');
      await act(() => Promise.resolve());
      await act(() => Promise.resolve());
      fireEvent.click(screen.getByRole('button', { name: 'Make a key pair here' }));
      const copy = async () => { fireEvent.click(screen.getByRole('button', { name: /^Cop(y|ied)$/ })); await act(() => Promise.resolve()); };
      const said = () => screen.getByRole('button', { name: /^Cop(y|ied)$/ }).textContent;
      await copy();
      expect([writeText.mock.calls[0][0], said()]).toEqual([publicShown(), 'Copied']);
      act(() => { vi.advanceTimersByTime(1600); });
      expect(said()).toBe('Copy');
      // (copied, then another key made in its place: that one isn't)
      await copy();
      type('Revolut X private key', '');
      fireEvent.click(screen.getByRole('button', { name: 'Make a key pair here' }));
      fireEvent.click(within(screen.getByRole('dialog', { name: 'Replace the Revolut X private key?' })).getByRole('button', { name: 'Replace' }));
      expect(said()).toBe('Copy');
    } finally {
      vi.useRealTimers();
      Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('makes none while it is on', async () => {
    open('revolutx', { integrations: { revolutx: exchange({ enabled: true, apiSecret: '' }) } });
    await shown();
    expect(screen.queryByRole('button', { name: 'Make a key pair here' })).toBeNull();
  });
});

it('an exchange that has a pass-phrase asks for it, as typed', async () => {
  connector.getRequiredCredentials.mockResolvedValue(['apiKey', 'secret', 'password']);
  // (saved before there was a field for it)
  const t = open('kucoin', { integrations: { kucoin: exchange() } });
  await screen.findByPlaceholderText('KuCoin API pass-phrase');
  expect([toggle().disabled, note()]).toEqual([true, 'Fill in what is missing and save to turn it on']);
  type('KuCoin API pass-phrase', ' my phrase ');
  fireEvent.click(save());
  expect(t.saved()).toEqual({ key: 'k', secret: 's', pass: ' my phrase ' });
  expect(toggle().disabled).toBe(false);
});

it("Coinmate asks for its client ID too, first and in plain sight: it isn't a secret", async () => {
  connector.getRequiredCredentials.mockResolvedValue(['apiKey', 'secret', 'uid']);
  const t = await add('coinmate');
  await screen.findByPlaceholderText('Coinmate client ID');
  expect([...document.querySelectorAll('.cfg-fields input')].map((i) => (i as HTMLInputElement).placeholder))
    .toEqual(['Coinmate client ID', 'Coinmate API key', 'Coinmate API secret']);
  expect([field('Coinmate client ID').type, screen.queryByRole('button', { name: 'Show Coinmate client ID' })]).toEqual(['text', null]);
  type('Coinmate API key', 'k');
  type('Coinmate API secret', 's');
  expect(save().disabled).toBe(true);
  type('Coinmate client ID', ' 123456 ');
  fireEvent.click(save());
  expect(t.saved()).toEqual({ uid: '123456', key: 'k', secret: 's', pass: '' });
  expect(t.wallet().settings.integrations?.coinmate?.additionalSetting).toBe('123456');
});

it('one asked through our proxy says its keys must not be limited to an IP address, while they can be changed', async () => {
  const about = /Leave the keys without an IP limit/;
  open('kraken', { integrations: { kraken: exchange() } });
  await screen.findByText(about);
  cleanup();
  open('kraken', { integrations: { kraken: exchange({ enabled: true }) } });
  await screen.findByText(/requests go through our proxy on AWS/);
  expect(screen.queryByText(about)).toBeNull();
  cleanup();
  await add('bybit');
  await screen.findByText(/Use read-only keys/);
  expect(screen.queryByText(about)).toBeNull();
});

it('Coinone says why it cannot be connected yet, and takes no keys; those saved can be removed', async () => {
  const t = open('coinone', { integrations: { coinone: exchange() } });
  await screen.findByText(/Coinone gives keys only for fixed IP addresses/);
  expect([note(), toggle().disabled]).toEqual(['It can’t be connected yet', true]);
  expect(screen.queryByPlaceholderText(/coinone/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Remove keys' }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
  expect(t.wallet().settings.integrations).toEqual({});
});

it('keys of an exchange wait to be saved until it is known what it asks for', async () => {
  let answer: (r: string[]) => void = () => undefined;
  connector.getRequiredCredentials.mockReturnValue(new Promise((r) => { answer = r; }));
  await add('kraken');
  type('Kraken API key', 'k');
  type('Kraken API secret', 's');
  expect(save().disabled).toBe(true);
  await act(async () => answer(['apiKey', 'secret']));
  expect(save().disabled).toBe(false);
});

it('one that asks for what cannot be given says so, and takes no keys', async () => {
  connector.getRequiredCredentials.mockResolvedValue(['privateKey', 'walletAddress']);
  await add('hyperliquid');
  await screen.findByText(/can’t be connected here yet/);
  expect(screen.queryByPlaceholderText(/hyperliquid/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  expect(toggle().disabled).toBe(true);
});

it('the list has a switch where keys are saved, and says what is off and why', () => {
  const t = open('', { monobankIntegrationToken: 't', integrations: { kraken: exchange({ enabled: true }) } }, { refused: 'no-answer' });
  const row = (name: string) => screen.getByRole('button', { name }).closest('.intg') as HTMLElement;
  expect(row('OKX').querySelector('.switch')).toBeNull();
  expect(row('Monobank').textContent).toContain('No answer from Monobank. Try again in a while.');
  t.answer({});
  expect(row('Monobank').textContent).toContain('Token saved · off');
  expect(row('OKX').textContent).toContain('Not connected');
  fireEvent.click(row('Monobank').querySelector('.switch') as Element);
  expect(t.turn).toHaveBeenLastCalledWith('monobank', true);
  t.answer({ connecting: true });
  expect(row('Monobank').textContent).toContain('Connecting…');
  fireEvent.click(within(row('Monobank')).getByTitle('Cancel'));
  expect(t.turn).toHaveBeenLastCalledWith('monobank', false);
});

it('one ccxt no longer has says so, and its keys can only be removed', async () => {
  connector.getRequiredCredentials.mockResolvedValue(null);
  const t = open('oldex', { integrations: { oldex: exchange() } });
  expect(await screen.findByText('Oldex is no longer supported here.')).toBeTruthy();
  expect([toggle().disabled, screen.queryByRole('button', { name: /^Saved?$/ })]).toEqual([true, null]);
  fireEvent.click(screen.getByRole('button', { name: 'Remove keys' }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
  expect(t.wallet().settings.integrations).toEqual({});
});

describe('one that is on', () => {
  const state = () => document.querySelector('.enable-row b')?.textContent;
  const said = (name: string, settings: Partial<UserSettings>, now: RefreshStatus) => {
    status = now;
    open(name, settings);
    const all = [state(), note(), !!document.querySelector('.enable-row small.is-error')];
    cleanup();
    return all;
  };
  const binance = { binanceIntegrationEnabled: true, binanceIntegrationApiKey: 'k', binanceIntegrationApiSecret: 's' };
  const loaded = succeed(begin({}, ['binance/spot'], 1, false), 'binance/spot', 2);
  const updates = 'Balances update automatically';

  it('is "Connected" only while its balances come', () => {
    expect(said('binance', binance, {})).toEqual(['On', updates, false]);
    expect(said('binance', binance, loaded)).toEqual(['Connected', updates, false]);
    expect(said('binance', binance, fail(loaded, 'binance/spot', 3, 'x', 'fatal')))
      .toEqual(['On', 'Binance didn’t accept the keys. Check them and their permissions.', true]);
    expect(said('binance', binance, fail(loaded, 'binance/funding', 3, 'x', 'retry')))
      .toEqual(['On', 'Couldn’t update all balances. Trying again…', false]);
    // (a part this key or account doesn't have, and one that reads as loading)
    expect(said('binance', binance, fail(loaded, 'binance/futures', 3, 'x', 'unavailable'))).toEqual(['Connected', updates, false]);
    expect(said('binance', binance, fail(loaded, 'binance/funding', 3, 'x', 'retry', true))).toEqual(['Connected', updates, false]);
    // the reason, where it is known
    expect(said('binance', binance, fail(loaded, 'binance/spot', 3, 'x', 'retry', false, 'clock')))
      .toEqual(['On', 'Binance turned down the time of this device. Check its clock.', true]);
    const okx = { okxIntegrationEnabled: true, okxIntegrationApiKey: 'k', okxIntegrationApiSecret: 's', okxIntegrationPassPhrase: 'p', okxIntegrationSubAccountName: 'mine' };
    const spot = succeed(begin({}, ['okx/spot'], 1, false), 'okx/spot', 2);
    expect(said('okx', okx, fail(spot, 'okx/sub', 3, 'x', 'unavailable', false, 'no-sub')))
      .toEqual(['On', 'OKX didn’t give the sub-account’s balances. Check its name and the keys’ permissions.', true]);
    // another's trouble isn't its own; an exchange's is
    const kraken = { integrations: { kraken: exchange({ enabled: true }) } };
    expect(said('binance', binance, fail(loaded, 'ccxt:kraken', 3, 'x', 'fatal'))).toEqual(['Connected', updates, false]);
    expect(said('kraken', kraken, fail({}, 'ccxt:kraken', 3, 'x', 'fatal'))[2]).toBe(true);
  });

  it('closed to browsers, it is not told to fill in what is missing', async () => {
    connector.getRequiredCredentials.mockResolvedValue(['apiKey', 'secret', 'password']);
    status = fail({}, 'ccxt:kucoin', 3, 'x', 'fatal', true, 'closed');
    open('kucoin', { integrations: { kucoin: exchange({ enabled: true }) } });
    await screen.findByPlaceholderText('KuCoin API pass-phrase');
    expect(note()).toMatch(/^Ku[cC]oin doesn’t seem to allow connecting from a browser\.$/);
  });

  it('not answering in this country, it says so, and is not told to fill in what is missing', async () => {
    connector.getRequiredCredentials.mockResolvedValue(['apiKey', 'secret', 'password']);
    status = fail({}, 'ccxt:gemini', 3, 'x', 'fatal', true, 'country');
    open('gemini', { integrations: { gemini: exchange({ enabled: true }) } });
    await screen.findByPlaceholderText('Gemini API pass-phrase');
    expect(note()).toBe('Gemini doesn’t answer in the country this device is in.');
  });

  it('says so where keys are missing', async () => {
    expect(said('binance', { binanceIntegrationEnabled: true }, {})).toEqual(['On', 'The saved keys aren’t complete', true]);
    // (saved as on before there was a field for the pass-phrase)
    connector.getRequiredCredentials.mockResolvedValue(['apiKey', 'secret', 'password']);
    open('kucoin', { integrations: { kucoin: exchange({ enabled: true }) } });
    await screen.findByPlaceholderText('KuCoin API pass-phrase');
    expect([state(), note()]).toEqual(['On', 'The saved keys aren’t complete']);
  });
});

it('with an exchange gone from the list, the keyboard is where one is added', () => {
  open('kraken', { integrations: { kraken: exchange() } });
  const remove = screen.getByRole('button', { name: 'Remove keys' });
  remove.focus();
  fireEvent.click(remove);
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
  expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Add exchange/ }));
});

it('the list says what is wrong with one that is on, as its own settings do', () => {
  status = fail(succeed(begin({}, ['okx/spot'], 1, false), 'okx/spot', 2), 'binance/spot', 3, 'x', 'fatal');
  status = fail(status, 'ccxt:kraken', 3, 'x', 'fatal', true, 'closed');
  status = fail(status, 'monobank', 3, 'x', 'retry');
  open('', {
    binanceIntegrationEnabled: true, binanceIntegrationApiKey: 'k', binanceIntegrationApiSecret: 's',
    okxIntegrationEnabled: true, okxIntegrationApiKey: 'k', okxIntegrationApiSecret: 's', okxIntegrationPassPhrase: 'p',
    monobankIntegrationEnabled: true, monobankIntegrationToken: 't',
    integrations: { kraken: exchange({ enabled: true }), bybit: exchange({ enabled: true, apiKey: '', apiSecret: '' }) },
  });
  const line = (name: string) => {
    const at = screen.getByRole('button', { name }).closest('.intg')?.querySelector('.intg__status');
    return [at?.textContent, !!at?.classList.contains('live')];
  };
  expect(line('Binance')).toEqual(['Binance didn’t accept the keys. Check them and their permissions.', false]);
  expect(line('Kraken')).toEqual(['Kraken doesn’t seem to allow connecting from a browser.', false]);
  expect(line('Bybit')).toEqual(['The saved keys aren’t complete', false]);
  expect(line('OKX')).toEqual(['API key · read-only', true]);
  expect(line('Monobank')).toEqual(['Token', true]); // (it is asked again by itself)
});

it('an exchange with something not supported yet says what, and why where there is more to it; one with nothing of the kind says nothing', async () => {
  await add('gate');
  await screen.findByText(/Not supported yet: Fixed-term lending, Dual Investment/);
  cleanup();
  await add('bybit');
  await screen.findByText(/Use read-only keys/);
  expect(screen.queryByText(/Not supported yet/)).toBeNull();
});
