import React from 'react';
import { render, fireEvent, screen, waitFor } from '@testing-library/react';
import type Props from '../Props';
import PinCodeOnLogin from '../unauthorized/PinCodeOnLogin';
import PasskeySettings from './PasskeySettings';
import SettingsDialog from '../dialogs/SettingsDialog';
import ChangePin from '../pin/ChangePin';
import { PasskeyCancelledError, PasskeyExistsError, PasskeyNeedsUseError } from '../../services/passkey';
import { PasskeyNotSavedError, type UnlockOptions } from '../../services/UserDataService';
import { NewerFormatError } from '../../services/PinVault';
import { NEWER_VERSION_PIN_ERROR } from '../pin/PinDialog';
import type { V3Info } from '../../services/KeyVault';

function typePin(pin: string) {
  pin.split('').forEach((d) => fireEvent.keyDown(window, { key: d }));
  fireEvent.keyDown(window, { key: 'Enter' });
}
const status = () => screen.getAllByRole('status').map((s) => s.textContent).join(' ');
const CHECK = { pinKey: null, proof: { id: 'w', method: 'pin' } };
const PASSKEY_CHECK = { pinKey: null, proof: { id: 'w', method: 'passkey' } };
const INFO: V3Info = {
  id: 'w', phraseSetAt: 1, phraseKind: 'own', pin: 'pin-device',
  passkeys: [{ cred: 'c1', label: 'iPhone', at: Date.UTC(2026, 10, 30, 12) }], // noon: the same day in every time zone
};

describe('lock screen with a passkey', () => {
  const ALL: UnlockOptions = { methods: ['pin', 'passkey', 'passphrase'], deviceKeyMissing: false, phraseSetAt: 1, phraseKind: 'own' };
  function lock(over: Record<string, unknown> = {}) {
    const p = {
      unlock: vi.fn(async (pin: string) => pin === '2580'),
      startOver: vi.fn(),
      unlockOptions: ALL,
      checkPassPhrase: vi.fn(async () => null),
      unlockWithPassPhrase: vi.fn(async () => true),
      checkPasskey: vi.fn(async () => ({ proof: {}, pinWorksHere: true })),
      unlockWithPasskey: vi.fn(async () => true),
      ...over,
    };
    render(<PinCodeOnLogin props={p as never} />);
    return p;
  }

  it('offers the passkey beside the PIN, and opens the wallet with it', async () => {
    const p = lock();
    expect(screen.getByText('Forgot PIN? Use your pass-phrase')).toBeTruthy();
    fireEvent.click(screen.getByText('Unlock with a passkey'));
    await waitFor(() => expect(p.unlockWithPasskey).toHaveBeenCalledWith({ proof: {}, pinWorksHere: true }));
  });

  it('says why a passkey didn\'t open it, and keeps the PIN', async () => {
    lock({ checkPasskey: vi.fn(async () => { throw new PasskeyCancelledError(); }) });
    fireEvent.click(screen.getByText('Unlock with a passkey'));
    await waitFor(() => expect(status()).toMatch(/No passkey was given, or this device doesn't have the wallet's passkey \(it may have been removed from your password manager\)\. Try again, or use the PIN/));
    typePin('2580');
    await waitFor(() => expect(status()).not.toMatch(/No passkey/));
  });

  it('a passkey recovery changed meanwhile, then the pass-phrase: the new PIN screen speaks of the pass-phrase', async () => {
    const p = lock({
      unlockOptions: { methods: ['passkey', 'passphrase'], deviceKeyMissing: true, phraseSetAt: 1, phraseKind: 'own' },
      checkPasskey: vi.fn(async () => ({ proof: {}, pinWorksHere: false })),
      checkPassPhrase: vi.fn(async (phrase: string) => (phrase === 'right words' ? { proof: {} } : null)),
      unlockWithPassPhrase: vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true),
    });
    fireEvent.click(await screen.findByRole('button', { name: /Use passkey/ }));
    await screen.findByText(/The passkey was right/);
    typePin('7777');
    typePin('7777');
    await waitFor(() => expect(status()).toMatch(/changed in another tab/)); // back on the passkey card
    fireEvent.click(screen.getByText('Use your pass-phrase'));
    fireEvent.change(screen.getByLabelText('Pass-phrase'), { target: { value: 'right words' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText(/The pass-phrase was right/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('dialog', { name: 'Enter pass-phrase' })).toBeTruthy();
    expect(p.unlockWithPassPhrase).toHaveBeenCalledTimes(1);
  });

  it('a passkey error doesn\'t stay after a look at the pass-phrase', async () => {
    lock({ checkPasskey: vi.fn(async () => { throw new PasskeyCancelledError(); }) });
    fireEvent.click(screen.getByText('Unlock with a passkey'));
    await waitFor(() => expect(status()).toMatch(/No passkey was given/));
    fireEvent.click(screen.getByText('Forgot PIN? Use your pass-phrase'));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await screen.findByRole('dialog', { name: 'Enter PIN' });
    expect(status()).not.toMatch(/No passkey/);
  });

  it('a newer version that saved the wallet meanwhile is said so', async () => {
    lock({ unlockWithPasskey: vi.fn(async () => { throw new NewerFormatError(); }) });
    fireEvent.click(screen.getByText('Unlock with a passkey'));
    await waitFor(() => expect(status()).toContain(NEWER_VERSION_PIN_ERROR));
  });

  it('a passkey of another wallet', async () => {
    lock({ checkPasskey: vi.fn(async () => null) });
    fireEvent.click(screen.getByText('Unlock with a passkey'));
    await waitFor(() => expect(status()).toMatch(/doesn't open this wallet/));
  });

  it('where the PIN no longer works, offers the passkey first, then a PIN for this device', async () => {
    const check = { proof: { method: 'passkey' }, pinWorksHere: false };
    const p = lock({
      unlockOptions: { methods: ['passkey', 'passphrase'], deviceKeyMissing: true, phraseSetAt: 1, phraseKind: 'own' },
      checkPasskey: vi.fn(async () => check),
    });
    expect(await screen.findByRole('dialog', { name: 'Unlock with a passkey' })).toBeTruthy();
    expect(screen.getByText(/Use a passkey or your pass-phrase/)).toBeTruthy();
    expect(screen.getByText('Use your pass-phrase')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Use passkey/ }));
    await screen.findByText('PIN for this device');
    expect(screen.getByText(/The passkey was right/)).toBeTruthy();
    typePin('7777');
    typePin('7777');
    await waitFor(() => expect(p.unlockWithPassPhrase).toHaveBeenCalledWith(check, '7777'));
    expect(p.unlockWithPasskey).not.toHaveBeenCalled();
  });

  it('a passkey that turns out unusable here gives way to the pass-phrase', async () => {
    const p = {
      unlock: vi.fn(), startOver: vi.fn(),
      unlockOptions: { methods: ['passkey', 'passphrase'], deviceKeyMissing: true, phraseSetAt: 1, phraseKind: 'own' },
      checkPassPhrase: vi.fn(), unlockWithPassPhrase: vi.fn(), checkPasskey: vi.fn(), unlockWithPasskey: vi.fn(),
    };
    const view = render(<PinCodeOnLogin props={p as never} />);
    await screen.findByRole('dialog', { name: 'Unlock with a passkey' });
    view.rerender(<PinCodeOnLogin props={{ ...p, unlockOptions: { ...p.unlockOptions, methods: ['passphrase'] } } as never} />);
    await screen.findByRole('dialog', { name: 'Enter pass-phrase' });
  });

  it('"Forgot the pass-phrase too?" offers the passkey before the start screen', async () => {
    const p = lock();
    fireEvent.click(screen.getByText('Forgot PIN? Use your pass-phrase'));
    fireEvent.click(screen.getByText('Forgot the pass-phrase too?'));
    expect(screen.getByText(/A passkey of this wallet still opens it/)).toBeTruthy();
    expect(screen.getByText(/Without a passkey, its PIN or its pass-phrase/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Use a passkey/ }));
    expect(await screen.findByRole('dialog', { name: 'Unlock with a passkey' })).toBeTruthy();
    expect(screen.getByText(/Use a passkey of this wallet/)).toBeTruthy(); // the PIN still works here: not the device text
    fireEvent.click(screen.getByRole('button', { name: /Use passkey/ }));
    await waitFor(() => expect(p.unlockWithPasskey).toHaveBeenCalled());
    expect(p.startOver).not.toHaveBeenCalled();
  });

  it('the pass-phrase from the passkey card while the PIN still works: not the lost-key text', async () => {
    lock();
    fireEvent.click(screen.getByText('Forgot PIN? Use your pass-phrase'));
    fireEvent.click(screen.getByText('Forgot the pass-phrase too?'));
    fireEvent.click(screen.getByRole('button', { name: /Use a passkey/ }));
    fireEvent.click(await screen.findByText('Use your pass-phrase'));
    expect(await screen.findByText('Enter your pass-phrase, then choose a new PIN.')).toBeTruthy();
    expect(screen.queryByText(/no longer has the key/)).toBeNull();
  });

  it('no passkey link where the wallet has none (or this browser can\'t use them)', () => {
    lock({ unlockOptions: { methods: ['pin', 'passphrase'], deviceKeyMissing: false, phraseSetAt: 1, phraseKind: 'own' } });
    expect(screen.queryByText('Unlock with a passkey')).toBeNull();
  });
});

describe('Settings: passkeys', () => {
  function settings(over: Partial<Props> = {}) {
    const props = {
      passPhraseInfo: INFO,
      passkeysHere: true,
      verifyPin: vi.fn(async (pin: string) => (pin === '2580' ? CHECK : null)),
      verifyPasskey: vi.fn(async () => PASSKEY_CHECK),
      addPasskey: vi.fn(async () => undefined),
      removePasskey: vi.fn(async () => undefined),
      setPasskeySettingsRequested: vi.fn(),
      setPassPhraseSettingsRequested: vi.fn(),
      ...over,
    } as unknown as Props;
    render(<PasskeySettings props={props} />);
    return props;
  }

  it('lists the passkeys; adding one asks for the PIN, then makes it from a click', async () => {
    const props = settings();
    expect(screen.getByText('iPhone')).toBeTruthy();
    expect(screen.getByText('Added 30 Nov 2026')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add a passkey' }));
    typePin('1111');
    await waitFor(() => expect(status()).toMatch(/Wrong PIN/));
    typePin('2580');
    await screen.findByRole('button', { name: /Create passkey/ });
    expect(props.addPasskey).not.toHaveBeenCalled(); // not before the click
    fireEvent.click(screen.getByRole('button', { name: /Create passkey/ }));
    await screen.findByText('Passkey added');
    expect(props.addPasskey).toHaveBeenCalledWith(CHECK);
  });

  it('a passkey the wallet has stands in for the PIN', async () => {
    const props = settings();
    fireEvent.click(screen.getByRole('button', { name: 'Add a passkey' }));
    fireEvent.click(screen.getByText('Use a passkey instead'));
    fireEvent.click(await screen.findByRole('button', { name: /Create passkey/ }));
    await waitFor(() => expect(props.addPasskey).toHaveBeenCalledWith(PASSKEY_CHECK));
  });

  it('a browser that wants another click to use the new passkey: one more button, then it is added', async () => {
    const pending = { cred: 'new', salt: new Uint8Array(32) };
    const addPasskey = vi.fn()
      .mockRejectedValueOnce(new PasskeyNeedsUseError(pending))
      .mockResolvedValueOnce(undefined);
    settings({ addPasskey } as Partial<Props>);
    fireEvent.click(screen.getByRole('button', { name: 'Add a passkey' }));
    typePin('2580');
    fireEvent.click(await screen.findByRole('button', { name: /Create passkey/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Use the new passkey/ }));
    expect(status()).not.toMatch(/No passkey/);
    await screen.findByText('Passkey added');
    expect(addPasskey).toHaveBeenLastCalledWith(CHECK, pending);
  });

  it('a passkey that was let go (the wallet changed meanwhile) isn\'t offered again: the next try makes a new one', async () => {
    const pending = { cred: 'new', salt: new Uint8Array(32) };
    const addPasskey = vi.fn()
      .mockRejectedValueOnce(new PasskeyNeedsUseError(pending))
      .mockRejectedValueOnce(new PasskeyNotSavedError())
      .mockResolvedValueOnce(undefined);
    settings({ addPasskey } as Partial<Props>);
    fireEvent.click(screen.getByRole('button', { name: 'Add a passkey' }));
    typePin('2580');
    fireEvent.click(await screen.findByRole('button', { name: /Create passkey/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Use the new passkey/ }));
    await waitFor(() => expect(status()).toMatch(/wallet changed meanwhile/));
    fireEvent.click(await screen.findByRole('button', { name: /Create passkey/ }));
    await screen.findByText('Passkey added');
    expect(addPasskey).toHaveBeenLastCalledWith(CHECK);
  });

  it('says when this device already has a passkey for the wallet', async () => {
    settings({ addPasskey: vi.fn(async () => { throw new PasskeyExistsError(); }) } as Partial<Props>);
    fireEvent.click(screen.getByRole('button', { name: 'Add a passkey' }));
    typePin('2580');
    fireEvent.click(await screen.findByRole('button', { name: /Create passkey/ }));
    await waitFor(() => expect(status()).toMatch(/already has a passkey for this wallet/));
  });

  it('says when the wallet changed while the passkey was being added', async () => {
    settings({ addPasskey: vi.fn(async () => { throw new PasskeyNotSavedError(); }) } as Partial<Props>);
    fireEvent.click(screen.getByRole('button', { name: 'Add a passkey' }));
    typePin('2580');
    fireEvent.click(await screen.findByRole('button', { name: /Create passkey/ }));
    await waitFor(() => expect(status()).toMatch(/wallet changed meanwhile.*Nothing was added/));
    expect(status()).not.toMatch(/browser couldn't/);
  });

  it('says when the wallet itself was cleared while the passkey was being added', async () => {
    settings({ addPasskey: vi.fn(async () => { throw new PasskeyNotSavedError('forgotten'); }) } as Partial<Props>);
    fireEvent.click(screen.getByRole('button', { name: 'Add a passkey' }));
    typePin('2580');
    fireEvent.click(await screen.findByRole('button', { name: /Create passkey/ }));
    await waitFor(() => expect(status()).toMatch(/data for Cold Wallet was cleared meanwhile/));
    expect(status()).not.toMatch(/try again/);
  });

  it('a prompt closed while adding: no word of a passkey missing from this device', async () => {
    settings({ addPasskey: vi.fn(async () => { throw new PasskeyCancelledError(); }) } as Partial<Props>);
    fireEvent.click(screen.getByRole('button', { name: 'Add a passkey' }));
    typePin('2580');
    fireEvent.click(await screen.findByRole('button', { name: /Create passkey/ }));
    await waitFor(() => expect(status()).toMatch(/No passkey was given. Try again, or go back/));
    expect(status()).not.toMatch(/doesn't have/);
  });

  it('removes one after asking', async () => {
    const props = settings();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(screen.getByText(/will no longer unlock this wallet/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(props.removePasskey).toHaveBeenCalledWith('c1'));
    await screen.findByRole('dialog', { name: 'Passkeys' });
  });

  it('a wallet without a pass-phrase is sent to set one first', () => {
    const props = settings({ passPhraseInfo: null });
    expect(screen.getByText(/needs a pass-phrase first/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add a passkey' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Set a pass-phrase' }));
    expect(props.setPassPhraseSettingsRequested).toHaveBeenCalledWith(true);
  });

  it('a browser that can\'t use passkeys: says so, nothing to add', () => {
    settings({ passkeysHere: false, passPhraseInfo: { ...INFO, passkeys: [] } } as Partial<Props>);
    expect(screen.getByText(/This browser can’t use passkeys/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Add a passkey' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('Settings: the passkey entry', () => {
  function security(over: Record<string, unknown>) {
    const base: Record<string, unknown> = {
      integrationWindowNameSelected: null, importOrExportSettingRequested: null,
      pinCodeSettingsRequested: false, passPhraseSettingsRequested: false, passkeySettingsRequested: false,
      userDataHolder: { pinCodeEncrypted: true, encryptedData: 'cw3.x', demo: false },
      userData: { id: 'u', assets: [], settings: {} },
      enabledCcxtIntegrations: new Set(),
      passPhraseInfo: INFO, passkeysHere: true, isDemoMode: false, setPasskeySettingsRequested: vi.fn(),
      ...over,
    };
    const props = new Proxy(base, {
      get: (t, k: string) => (k in t ? t[k] : /^(set|load|stateReset|toggle|revert|handle)/.test(k) ? vi.fn() : undefined),
    }) as unknown as Props;
    render(<SettingsDialog props={props} />);
    return props;
  }
  const entry = () => screen.getByRole('button', { name: /Passkey \/ Face ID/ }) as HTMLButtonElement;

  it('opens the passkeys and counts them', () => {
    const props = security({});
    expect(entry().textContent).toMatch(/1 passkey/);
    fireEvent.click(entry());
    expect(props.setPasskeySettingsRequested).toHaveBeenCalledWith(true);
  });

  it('is off in the demo', () => {
    security({ isDemoMode: true, passPhraseInfo: null, userDataHolder: { pinCodeEncrypted: false, encryptedData: 'x', demo: true } });
    expect(entry().disabled).toBe(true);
    expect(entry().textContent).toMatch(/Not in the demo/);
  });
});

describe('Change PIN with a passkey', () => {
  it('a passkey in place of the current PIN', async () => {
    const props = {
      userDataHolder: { pinCodeEncrypted: true, encryptedData: 'cw3.x', demo: false },
      passPhraseInfo: INFO, passkeysHere: true,
      verifyPin: vi.fn(async () => null),
      verifyPasskey: vi.fn(async () => PASSKEY_CHECK),
      setWalletPin: vi.fn(async () => undefined),
      setPinCodeSettingsRequested: vi.fn(), setPinChanged: vi.fn(),
    } as unknown as Props;
    render(<ChangePin props={props} />);
    fireEvent.click(screen.getByText('Use a passkey instead'));
    await waitFor(() => expect(screen.getByText(/Step 2 of 3/)).toBeTruthy());
    typePin('4321');
    typePin('4321');
    await waitFor(() => expect(props.setWalletPin).toHaveBeenCalledWith('4321', PASSKEY_CHECK));
  });
});
