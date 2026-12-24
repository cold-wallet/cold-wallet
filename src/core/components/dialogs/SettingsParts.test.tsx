// Parts of Settings: the list of exchanges to add (its order, what it leaves out, the keyboard, leaving it), and
// Export (the warning for Safari on an iPhone, "Copied" going back to "Copy token").
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type Props from '../Props';
import SettingsDialog from './SettingsDialog';
import { exchangeTitle } from '../../integrations/ccxt/exchangeNames';
import { startOver } from '../../utils/backTestKit';
import { idleStore } from '../../refresh/refreshTestKit';

vi.mock('../../integrations/ccxt/ccxtConnector', () => ({
  default: { getExchangesAsync: () => Promise.resolve(['upbit', 'bitget', 'bitstamp']) },
}));

afterEach(async () => {
  vi.restoreAllMocks();
  await startOver();
});

function propsOf(base: Record<string, unknown>): Props {
  return new Proxy(base, {
    get: (t, k: string) => (k in t ? t[k] : /^(set|load|toggle|revert|handle)/.test(k) ? vi.fn() : undefined),
    set: (t, k: string, v) => { t[k] = v; return true; },
  }) as unknown as Props;
}

function settings(over: Record<string, unknown> = {}, integrations: Record<string, unknown> = {}) {
  return propsOf({
    userDataHolder: { pinCodeEncrypted: false, encryptedData: 'x' },
    userData: { id: 'd', assets: [], settings: {
      binanceIntegrationEnabled: false, binanceIntegrationApiKey: null, binanceIntegrationApiSecret: null,
      monobankIntegrationEnabled: false, metaMask: { enabled: false, accounts: {} }, integrations,
    } },
    browserWallets: [], walletsSearched: true,
    integrationSwitches: { connecting: () => false, refused: () => null, turn: vi.fn(), forgetRefusal: vi.fn() },
    refresh: { store: idleStore },
    changeUserData: vi.fn(),
    makeBackup: () => Promise.resolve('BACKUP-TOKEN'),
    ...over,
  });
}

describe('the list of exchanges to add', () => {
  async function openList(integrations: Record<string, unknown> = {}) {
    render(<SettingsDialog props={settings({}, integrations)} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Add exchange integration/ }));
    await act(async () => { /* the list comes */ });
    return screen.getByRole('combobox', { name: 'Search exchanges' });
  }
  const offered = () => screen.queryAllByRole('option').map((o) => o.textContent);

  it('puts the exchanges whose name starts with what is typed first', async () => {
    const search = await openList();
    fireEvent.change(search, { target: { value: 'bit' } });
    expect(offered()).toEqual(['bitget', 'bitstamp', 'upbit'].map(exchangeTitle));
  });

  it('leaves out an exchange the wallet has already', async () => {
    await openList({ bitget: { enabled: false, apiKey: 'k', apiSecret: 's' } });
    expect(offered()).toEqual(['upbit', 'bitstamp'].map(exchangeTitle));
  });

  it('the arrow keys stop at the last exchange', async () => {
    const search = await openList();
    for (let i = 0; i < 5; i++) fireEvent.keyDown(search, { key: 'ArrowDown' });
    const selected = screen.getAllByRole('option').map((o) => o.getAttribute('aria-selected'));
    expect(selected).toEqual(['false', 'false', 'true']);
  });

  it('closes once the keyboard leaves it, and stays open while it moves within it', async () => {
    const search = await openList();
    const list = search.closest('.xpick') as HTMLElement;
    fireEvent.blur(list, { relatedTarget: screen.getAllByRole('option')[0] });
    expect(screen.queryByRole('combobox', { name: 'Search exchanges' })).toBeTruthy();
    fireEvent.blur(list, { relatedTarget: document.body });
    expect(screen.queryByRole('combobox', { name: 'Search exchanges' })).toBeNull();
    expect(screen.getByRole('button', { name: /Add exchange integration/ })).toBeTruthy();
  });
});

describe('the order of the exchanges and banks', () => {
  const names = () => [...document.querySelectorAll('.intg-grid:not(.intg-grid--after):not(.intg-grid--even) .intg__name')].map((n) => n.textContent);
  /** Binance with keys (on, or off), and the ccxt exchanges given */
  const wallet = (binanceOn: boolean, integrations: Record<string, unknown>) => {
    const props = settings({}, integrations);
    Object.assign(props.userData.settings, { binanceIntegrationEnabled: binanceOn, binanceIntegrationApiKey: 'k', binanceIntegrationApiSecret: 's' });
    return props;
  };
  const whitebit = (enabled: boolean) => ({ whitebit: { enabled, apiKey: 'k', apiSecret: 's' } });

  it('those on come first, then those whose keys are saved, then the rest; more are added after all of them', () => {
    render(<SettingsDialog props={wallet(false, { ...whitebit(true), kraken: { enabled: true, apiKey: 'k', apiSecret: 's' } })} onClose={vi.fn()} />);
    expect(names()).toEqual(['WhiteBIT', 'Kraken', 'Binance', 'OKX', 'Monobank']);
    expect(document.querySelector('.intg-grid')?.lastElementChild?.className).toBe('addintg');
  });

  it('one switched on or off stays under the finger: the order changes once the list is opened again', () => {
    const { rerender } = render(<SettingsDialog props={wallet(false, whitebit(true))} onClose={vi.fn()} />);
    expect(names()).toEqual(['WhiteBIT', 'Binance', 'OKX', 'Monobank']);
    rerender(<SettingsDialog props={wallet(true, whitebit(false))} onClose={vi.fn()} />);
    expect(names()).toEqual(['WhiteBIT', 'Binance', 'OKX', 'Monobank']);
    fireEvent.click(screen.getByText('OKX', { selector: '.intg__name' }));
    fireEvent.click(document.querySelector('.backbtn') as HTMLElement);
    expect(names()).toEqual(['Binance', 'WhiteBIT', 'OKX', 'Monobank']);
  });
});

describe('Export', () => {
  const SAFARI_NOTE = /Safari may clear this site’s data/;

  it('warns Safari on an iPhone that it may clear the wallet, and no other browser', async () => {
    const shown = render(<SettingsDialog props={settings()} start="export" onClose={vi.fn()} />);
    await screen.findByText('BACKUP-TOKEN');
    expect(screen.queryByText(SAFARI_NOTE)).toBeNull();
    shown.unmount();
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1');
    render(<SettingsDialog props={settings()} start="export" onClose={vi.fn()} />);
    await screen.findByText('BACKUP-TOKEN');
    expect(screen.getByText(SAFARI_NOTE)).toBeTruthy();
  });

  it('says "Copied" once the token is copied, then offers to copy it again', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    try {
      render(<SettingsDialog props={settings()} start="export" onClose={vi.fn()} />);
      await screen.findByText('BACKUP-TOKEN');
      const button = () => document.querySelector('.data-actbar .ghostbtn') as HTMLElement;
      await act(async () => { fireEvent.click(button()); });
      expect(writeText).toHaveBeenCalledWith('BACKUP-TOKEN');
      expect(button().textContent).toBe('Copied');
      await waitFor(() => expect(button().textContent).not.toBe('Copied'), { timeout: 3000 });
    } finally {
      delete (navigator as { clipboard?: unknown }).clipboard;
    }
  });
});
