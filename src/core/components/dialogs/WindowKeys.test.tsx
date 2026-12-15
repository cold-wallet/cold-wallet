// Escape and Tab in the real windows: Escape goes where Back does (their Back or close, the one on top first),
// and Tab goes round what is in the window, never out to the page under it (see useBackCloses).
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type Props from '../Props';
import SettingsDialog from './SettingsDialog';
import EditDialog from './EditDialog';
import ConfirmDelete from './ConfirmDelete';
import PinDialog from '../pin/PinDialog';
import PassPhraseDialog from '../passphrase/PassPhraseDialog';
import BackupImportDialog from '../settings/ImportData/BackupImportDialog';
import UserData, { UserSettings } from '../../domain/UserData';
import { startOver } from '../../utils/backTestKit';
import { idleStore } from '../../refresh/refreshTestKit';

vi.mock('../../integrations/ccxt/ccxtConnector', () => ({
  default: { getExchangesAsync: () => Promise.resolve(['bybit', 'kraken']) },
}));

afterEach(startOver);

function propsOf(base: Record<string, unknown>): Props {
  return new Proxy(base, {
    get: (t, k: string) => (k in t ? t[k] : /^(set|load|stateReset|toggle|revert|handle)/.test(k) ? vi.fn() : undefined),
    set: (t, k: string, v) => { t[k] = v; return true; },
  }) as unknown as Props;
}

function settings(over: Record<string, unknown> = {}) {
  return propsOf({
    integrationWindowNameSelected: null,
    importOrExportSettingRequested: null,
    pinCodeSettingsRequested: false,
    passPhraseSettingsRequested: false,
    userDataHolder: { pinCodeEncrypted: false, encryptedData: 'x' },
    userData: { id: 'd', assets: [], settings: {
      binanceIntegrationEnabled: false, binanceIntegrationApiKey: null, binanceIntegrationApiSecret: null,
      monobankIntegrationEnabled: false, metaMask: { enabled: false, accounts: {} },
    } },
    metaMaskSettingsEnabled: false,
    metaMaskSwitch: { asking: false, refused: false },
    integrationSwitches: { connecting: () => false, refused: () => null, turn: vi.fn(), forgetRefusal: vi.fn() },
    refresh: { store: idleStore },
    changeUserData: vi.fn(),
    stateReset: vi.fn(),
    setIntegrationWindowNameSelected: vi.fn(),
    ...over,
  });
}

const press = (key: string, shiftKey = false) => fireEvent.keyDown(document.activeElement ?? window, { key, shiftKey });

/** Escape where Back would go: from a field it leaves the field first, the keyboard on the window, nothing closed */
function escape() {
  const at = document.activeElement;
  if (at instanceof HTMLInputElement || at instanceof HTMLTextAreaElement) {
    press('Escape');
    expect(document.activeElement).toBe(at.closest('[tabindex="-1"]'));
  }
  press('Escape');
}

/** Tab, then Shift+Tab, as many times as there are things to go to and more: the focus never leaves `box`,
 *  and comes round to where it started */
function tabStaysIn(box: HTMLElement) {
  const outside = document.createElement('button');
  outside.textContent = 'on the page under it';
  document.body.prepend(outside);
  try {
    const n = box.querySelectorAll('button, input, textarea, select, a[href], [tabindex]:not([tabindex="-1"])').length;
    for (const shift of [false, true]) {
      const seen = new Set<Element | null>();
      for (let i = 0; i < n + 2; i++) {
        press('Tab', shift);
        expect(box.contains(document.activeElement)).toBe(true);
        seen.add(document.activeElement);
      }
      // (round all there is: one alone stays where it is)
      if (n > 1) expect(seen.size).toBeGreaterThan(1);
    }
    // (from the page under it, a tap having moved the focus there: back into it)
    outside.focus();
    press('Tab');
    expect(box.contains(document.activeElement)).toBe(true);
  } finally {
    outside.remove();
  }
}

describe('Escape and Tab in the windows', () => {
  it('Settings: the keyboard goes into it, Tab stays in it, Escape closes it and gives the keyboard back', () => {
    const opener = document.body.appendChild(document.createElement('button'));
    opener.focus();
    const props = settings();
    render(<SettingsDialog props={props} />);
    // (a window, named, for a screen reader)
    const box = screen.getByRole('dialog', { name: 'Settings' });
    expect(box.contains(document.activeElement)).toBe(true);
    tabStaysIn(box);
    escape();
    expect(props.stateReset).toHaveBeenCalledTimes(1);
    opener.remove();
  });

  it('Settings on an integration, Escape in its field: the field left, then back to the list, the keyboard on its row', () => {
    const props = settings({ integrationWindowNameSelected: 'binance' });
    const { rerender } = render(<SettingsDialog props={props} />);
    const field = document.querySelector<HTMLInputElement>('.dialog input:not([type="checkbox"])') as HTMLInputElement;
    field.focus();
    escape();
    expect(props.setIntegrationWindowNameSelected).toHaveBeenCalledWith(null);
    (props as unknown as Record<string, unknown>).integrationWindowNameSelected = null;
    rerender(<SettingsDialog props={{ ...props } as Props} />);
    expect((document.activeElement as HTMLElement).dataset.view).toBe('binance');
  });

  it('Settings on an integration: Escape goes back to the list, not out of Settings', () => {
    const props = settings({ integrationWindowNameSelected: 'binance' });
    render(<SettingsDialog props={props} />);
    tabStaysIn(document.querySelector('.dialog') as HTMLElement);
    escape();
    expect(props.setIntegrationWindowNameSelected).toHaveBeenCalledWith(null);
    expect(props.stateReset).not.toHaveBeenCalled();
  });

  it('Settings\' list of exchanges: Escape closes the list, then Settings', async () => {
    const props = settings();
    render(<SettingsDialog props={props} />);
    fireEvent.click(screen.getByRole('button', { name: /Add exchange integration/ }));
    await act(async () => undefined);
    expect(screen.getByRole('combobox', { name: 'Search exchanges' })).toBeTruthy();
    // (its search is its own: Escape there closes the list)
    press('Escape');
    expect(screen.queryByRole('combobox', { name: 'Search exchanges' })).toBeNull();
    expect(props.stateReset).not.toHaveBeenCalled();
    escape();
    expect(props.stateReset).toHaveBeenCalledTimes(1);
  });

  it('a holding\'s window: Escape goes where Back does, from its details to the currencies, then closes', () => {
    const props = propsOf({
      assetToEdit: null,
      newAssetCurrency: { code: 'EUR', kind: 'fiat' },
      newAssetName: 'Cash',
      newAssetAmount: '10',
      isNewAssetAmountInvalid: false,
      isNewAssetNameInvalid: false,
      binanceCurrencies: null,
      currencyOptions: () => [],
      userData: new UserData('u1', new UserSettings(), []),
      setNewAssetCurrency: vi.fn(),
      stateReset: vi.fn(),
    });
    const { rerender } = render(<EditDialog props={props} />);
    tabStaysIn(screen.getByRole('dialog', { name: 'New asset' }));
    escape();
    expect(props.setNewAssetCurrency).toHaveBeenCalledWith(null);
    expect(props.stateReset).not.toHaveBeenCalled();
    (props as unknown as Record<string, unknown>).newAssetCurrency = null;
    rerender(<EditDialog props={{ ...props } as Props} />);
    escape();
    expect(props.stateReset).toHaveBeenCalledTimes(1);
  });

  it('"Delete asset?": Tab goes round Cancel and Delete, Escape cancels', () => {
    const props = propsOf({
      assetToDelete: { id: 'a1', currency: 'EUR', amount: '10', normalizedName: 'Cash', type: 'fiat' },
      priceService: { usdOf: () => 1.1 },
      pricePending: () => false,
      hideAmounts: true,
      changeUserData: vi.fn(),
      stateReset: vi.fn(),
    });
    render(<ConfirmDelete props={props} />);
    const box = screen.getByRole('alertdialog', { name: 'Delete asset?' });
    expect(document.activeElement).toBe(box);
    press('Tab');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
    press('Tab');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Delete' }));
    press('Tab');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
    escape();
    expect(props.stateReset).toHaveBeenCalledTimes(1);
    expect(props.changeUserData).not.toHaveBeenCalled();
  });

  it('importing a backup: Tab stays in it, Escape cancels', () => {
    const onCancel = vi.fn();
    render(<BackupImportDialog props={propsOf({})} title="Import a backup" intro="Paste it" submitLabel="Import"
                               onCancel={onCancel} onImported={() => undefined} />);
    // (its field takes the keyboard as it opens: kept)
    expect(document.activeElement?.tagName).toBe('TEXTAREA');
    tabStaysIn(screen.getByRole('dialog', { name: 'Import a backup' }));
    escape();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('a PIN step: Escape goes where its Back does, but not while the PIN is checked; Tab stays on its keypad', () => {
    const onBack = vi.fn();
    const pinStep = (busy: boolean) => <PinDialog title="Set a PIN" step="Step 2 of 2" onBack={onBack} busy={busy}
                                             pin={null} setPin={() => undefined} onAccept={() => undefined} />;
    const { rerender } = render(pinStep(true));
    escape();
    expect(onBack).not.toHaveBeenCalled();
    rerender(pinStep(false));
    tabStaysIn(screen.getByRole('dialog'));
    escape();
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('a pass-phrase step: Escape goes where its Back does', () => {
    const onBack = vi.fn();
    render(<PassPhraseDialog title="Enter pass-phrase" onBack={onBack} />);
    tabStaysIn(screen.getByRole('dialog'));
    escape();
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
