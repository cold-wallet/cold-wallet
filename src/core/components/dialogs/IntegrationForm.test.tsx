// The keys of an integration in Settings: Save keeps them, the switch turns it on; they can be saved and changed
// again as often as needed while it is off, and don't change while it is on.
import React, { useState } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type Props from '../Props';
import UserData, { UserSettings } from '../../domain/UserData';
import { savedKeys, withKeys, withoutKeys, withSwitch } from '../../integrations/integrationKeys';
import type { Refusal } from '../../integrations/connecting';
import SettingsDialog from './SettingsDialog';

const { connector } = vi.hoisted(() => ({ connector: { getRequiredCredentials: vi.fn(), getExchangesAsync: vi.fn() } }));
vi.mock('../../integrations/ccxt/ccxtConnector', () => ({ default: connector }));

const exchange = (more = {}) => ({ enabled: false, apiKey: 'k', apiSecret: 's', password: null, additionalSetting: null, ...more });

function open(name: string, settings: Partial<UserSettings> = {}, asked: { connecting?: boolean; refused?: Refusal } = {}) {
  let wallet = new UserData('w', Object.assign(new UserSettings(), settings));
  let set: { wallet: (w: UserData) => void; view: (v: string | null) => void; asked: (a: typeof asked) => void };
  const turn = vi.fn();
  const change = (next: UserData) => { wallet = next; set.wallet(next); };
  function App() {
    const [data, setData] = useState(wallet);
    const [view, setView] = useState<string | null>(name);
    const [now, setNow] = useState(asked);
    set = { wallet: setData, view: setView, asked: setNow };
    const base: Record<string, unknown> = {
      integrationWindowNameSelected: view, setIntegrationWindowNameSelected: setView, userData: data,
      importOrExportSettingRequested: null, userDataHolder: { pinCodeEncrypted: false }, metaMaskSwitch: {}, refresh: {}, allAssets: [],
      integrationSwitches: { connecting: () => !!now.connecting, refused: () => now.refused ?? null, turn, forgetRefusal: vi.fn() },
      saveIntegrationKeys: (n: string, keys: Record<string, string>) => change(withKeys(wallet, n, keys)),
      removeIntegrationKeys: (n: string) => change(withoutKeys(wallet, n)),
    };
    return <SettingsDialog props={new Proxy(base, { get: (t, k: string) => (k in t ? t[k] : /^set/.test(k) ? vi.fn() : undefined) }) as unknown as Props} />;
  }
  render(<App />);
  return {
    turn, saved: () => savedKeys(wallet.settings, name), wallet: () => wallet,
    answer: (a: typeof asked, on = false) => act(() => { set.asked(a); change(withSwitch(wallet, name, on)); }),
  };
}
const field = (label: string) => screen.getByPlaceholderText(label) as HTMLInputElement;
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const toggle = () => document.querySelector('.enable-row .switch') as HTMLButtonElement;
const note = () => document.querySelector('.enable-row small')?.textContent;
const save = () => screen.getByRole('button', { name: /^Saved?$/ }) as HTMLButtonElement;

beforeEach(() => {
  connector.getRequiredCredentials.mockReset().mockResolvedValue(['apiKey', 'secret']);
  connector.getExchangesAsync.mockReset().mockResolvedValue([]);
});

it('keys are saved while it is off, changed and saved again, and only then it can be turned on', () => {
  const t = open('binance');
  expect([save().disabled, toggle().disabled, note()]).toEqual([true, true, 'Save the keys to turn it on']);
  type('binance API key', ' one ');
  expect(save().disabled).toBe(true); // (the secret is missing)
  type('binance API secret', 'two');
  expect([save().disabled, toggle().disabled]).toEqual([false, true]);
  fireEvent.click(save());
  expect(t.saved()).toEqual({ key: 'one', secret: 'two' });
  expect([save().textContent, save().disabled, toggle().disabled, note()]).toEqual(['Saved', true, false, 'Keys saved. Turn it on to load balances.']);
  expect(document.activeElement).toBe(toggle());

  type('binance API secret', 'three');
  expect([save().textContent, save().disabled, toggle().disabled, note()]).toEqual(['Save', false, true, 'Save the changes to turn it on']);
  // (back to what is saved: nothing to save)
  type('binance API secret', 'two');
  expect([save().disabled, toggle().disabled, note()]).toEqual([true, false, 'Keys saved']);
  type('binance API secret', 'three');
  fireEvent.click(save());
  expect(t.saved()).toEqual({ key: 'one', secret: 'three' });
  expect(t.turn).not.toHaveBeenCalled(); // (Save turns nothing on)
  fireEvent.click(toggle());
  expect(t.turn.mock.calls).toEqual([['binance', true]]);
});

it('while it is connecting and on, the keys are shown but not changed', () => {
  const t = open('monobank', { monobankIntegrationToken: 'tok' }, { connecting: true });
  const locked = () => {
    expect(field('monobank API token').readOnly).toBe(true);
    expect(screen.queryByRole('button', { name: /^Save|^Remove/ })).toBeNull();
    expect(screen.getByText('Turn it off to change the token.')).toBeTruthy();
    fireEvent.click(toggle());
    expect(t.turn).toHaveBeenLastCalledWith('monobank', false);
  };
  expect(screen.getByText('Connecting…')).toBeTruthy();
  locked();
  t.answer({}, true);
  expect(screen.getByText('Connected')).toBeTruthy();
  locked();
  fireEvent.click(screen.getByRole('button', { name: 'Show monobank API token' }));
  expect(field('monobank API token').type).toBe('text');
  t.answer({}, false);
  expect(field('monobank API token').readOnly).toBe(false);
  expect(field('monobank API token').value).toBe('tok');
});

it('turned down, it says so at the switch, until the keys are changed', () => {
  const t = open('binance', { binanceIntegrationApiKey: 'k', binanceIntegrationApiSecret: 's' }, { refused: 'rejected' });
  expect(note()).toBe('Binance didn’t accept the keys. Check them and their permissions.');
  expect(toggle().disabled).toBe(false);
  type('binance API key', 'k2');
  expect(note()).toBe('Save the changes to turn it on');
  expect(t.saved().key).toBe('k');
});

it('what is typed and not saved goes with the form', () => {
  const t = open('binance', { binanceIntegrationApiKey: 'k', binanceIntegrationApiSecret: 's' });
  type('binance API key', 'k2');
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  fireEvent.click(screen.getByRole('button', { name: 'Binance' }));
  expect(field('binance API key').value).toBe('k');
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

it('an exchange that has a pass-phrase asks for it, as typed', async () => {
  connector.getRequiredCredentials.mockResolvedValue(['apiKey', 'secret', 'password']);
  // (saved before there was a field for it)
  const t = open('kucoin', { integrations: { kucoin: exchange() } });
  await screen.findByPlaceholderText('kucoin API pass-phrase');
  expect([toggle().disabled, note()]).toEqual([true, 'Fill in what is missing and save to turn it on']);
  type('kucoin API pass-phrase', ' my phrase ');
  fireEvent.click(save());
  expect(t.saved()).toEqual({ key: 'k', secret: 's', pass: ' my phrase ' });
  expect(toggle().disabled).toBe(false);
});

it('keys of an exchange wait to be saved until it is known what it asks for', async () => {
  let answer: (r: string[]) => void = () => undefined;
  connector.getRequiredCredentials.mockReturnValue(new Promise((r) => { answer = r; }));
  open('kraken');
  type('kraken API key', 'k');
  type('kraken API secret', 's');
  expect(save().disabled).toBe(true);
  await act(async () => answer(['apiKey', 'secret']));
  expect(save().disabled).toBe(false);
});

it('one that asks for what cannot be given says so, and takes no keys', async () => {
  connector.getRequiredCredentials.mockResolvedValue(['privateKey', 'walletAddress']);
  open('hyperliquid');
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
