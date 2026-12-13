// Back (a phone's gesture, the browser's Back) in the real windows: it goes where their Back or close does,
// the one on top first (see useBackCloses).
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type Props from '../Props';
import SettingsDialog from './SettingsDialog';
import EditDialog from './EditDialog';
import PinDialog from '../pin/PinDialog';
import PassPhraseDialog from '../passphrase/PassPhraseDialog';
import UserData, { UserSettings } from '../../domain/UserData';
import { back, depth, settled, startOver } from '../../utils/backTestKit';

const idleStatus = {};
const idleStore = { current: () => idleStatus, subscribe: () => () => undefined };

afterEach(startOver);

function propsOf(base: Record<string, unknown>): Props {
  return new Proxy(base, {
    get: (t, k: string) => (k in t ? t[k] : /^(set|load|stateReset|toggle|revert|handle)/.test(k) ? vi.fn() : undefined),
    set: (t, k: string, v) => { t[k] = v; return true; },
  }) as unknown as Props;
}

function demoSettings(over: Record<string, unknown>) {
  return propsOf({
    demoPage: true,
    isDemoMode: true,
    integrationWindowNameSelected: null,
    importOrExportSettingRequested: null,
    pinCodeSettingsRequested: false,
    passPhraseSettingsRequested: false,
    userDataHolder: { pinCodeEncrypted: false, encryptedData: 'x', demo: true },
    userData: { id: 'd', assets: [], settings: {
      binanceIntegrationEnabled: true, binanceIntegrationApiKey: null, binanceIntegrationApiSecret: null,
      monobankIntegrationEnabled: false, metaMask: { enabled: true, accounts: {} },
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

describe('Back in the windows', () => {
  it('Settings opened straight onto an integration: Back closes "Not in the demo", then the integration, then Settings', async () => {
    const props = demoSettings({ integrationWindowNameSelected: 'binance' });
    render(<SettingsDialog props={props} />);
    await settled();
    fireEvent.click(screen.getByRole('button', { name: 'Connect your own' }));
    await settled();
    expect(depth()).toBe(3);
    await back();
    expect(screen.queryByRole('dialog', { name: 'Not in the demo' })).toBeNull();
    expect(props.setIntegrationWindowNameSelected).not.toHaveBeenCalled();
    await back();
    // the integration's Back: back to the list, nothing saved
    expect(props.setIntegrationWindowNameSelected).toHaveBeenCalledWith(null);
    expect(props.stateReset).not.toHaveBeenCalled();
  });

  it('a new holding\'s details: Back goes to the currencies (as Change), then closes', async () => {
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
    await settled();
    expect(depth()).toBe(2);
    await back();
    expect(props.setNewAssetCurrency).toHaveBeenCalledWith(null);
    expect(props.stateReset).not.toHaveBeenCalled();
    // (the currencies shown)
    (props as unknown as Record<string, unknown>).newAssetCurrency = null;
    rerender(<EditDialog props={{ ...props } as Props} />);
    await settled();
    await back();
    expect(props.stateReset).toHaveBeenCalledTimes(1);
  });

  it('a PIN step: Back goes where its Back does, but not while the PIN is checked', async () => {
    const onBack = vi.fn();
    const pinStep = (busy: boolean) => <PinDialog title="Set a PIN" step="Step 2 of 2" onBack={onBack} busy={busy}
                                             pin={null} setPin={() => undefined} onAccept={() => undefined} />;
    const { rerender } = render(pinStep(true));
    await settled();
    await back();
    expect(onBack).not.toHaveBeenCalled();
    expect(depth()).toBe(1);
    rerender(pinStep(false));
    await settled();
    await back();
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('a pass-phrase step: Back goes where its Back does; one with no Back of its own takes no entry', async () => {
    const onBack = vi.fn();
    const { rerender } = render(<PassPhraseDialog title="Enter pass-phrase" />);
    await settled();
    expect(depth()).toBe(0);
    rerender(<PassPhraseDialog title="Enter pass-phrase" onBack={onBack} />);
    await settled();
    expect(depth()).toBe(1);
    await back();
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
