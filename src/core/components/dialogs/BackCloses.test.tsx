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
import { idleStore } from '../../refresh/refreshTestKit';

afterEach(startOver);

function propsOf(base: Record<string, unknown>): Props {
  return new Proxy(base, {
    get: (t, k: string) => (k in t ? t[k] : /^(set|load|toggle|revert|handle)/.test(k) ? vi.fn() : undefined),
    set: (t, k: string, v) => { t[k] = v; return true; },
  }) as unknown as Props;
}

function demoSettings(over: Record<string, unknown>) {
  return propsOf({
    demoPage: true,
    isDemoMode: true,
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
    ...over,
  });
}

/** a holding's details typed in a new one: `code` picked, its amount and name */
function newHolding(code: string, amount: string, name: string) {
  fireEvent.click(screen.getByText(code, { selector: '.asset-card__code' }));
  const field = (label: string) => screen.getByText(label, { selector: 'label' }).closest('.field')?.querySelector('input') as HTMLInputElement;
  fireEvent.change(field('Amount'), { target: { value: amount } });
  fireEvent.change(field('Name'), { target: { value: name } });
}

describe('Back in the windows', () => {
  it('Settings on an integration: Back closes "Not in the demo", then the integration, then Settings', async () => {
    const props = demoSettings({});
    const onClose = vi.fn();
    render(<SettingsDialog props={props} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Binance' }));
    await settled();
    fireEvent.click(screen.getByRole('button', { name: 'Connect your own' }));
    await settled();
    expect(depth()).toBe(3);
    await back();
    expect(screen.queryByRole('dialog', { name: 'Not in the demo' })).toBeNull();
    // (the integration still open)
    expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
    await back();
    // the integration's Back: back to the list, nothing saved
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Binance' })).toBeTruthy();
    expect(props.changeUserData).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(depth()).toBe(1);
    await back();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a new holding\'s details: Back goes to the currencies (as Change), then closes', async () => {
    const props = propsOf({
      binanceCurrencies: null,
      currencyOptions: () => [],
      userData: new UserData('u1', new UserSettings(), []),
    });
    const onClose = vi.fn();
    render(<EditDialog props={props} editing={null} onClose={onClose} onSettings={vi.fn()} />);
    newHolding('EUR', '10', 'Cash');
    await settled();
    expect(depth()).toBe(2);
    await back();
    // (the currencies shown)
    expect(screen.getByRole('dialog', { name: 'Add asset' })).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    await back();
    expect(onClose).toHaveBeenCalledTimes(1);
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
