import React from 'react';
import { render, fireEvent, screen, waitFor, act, cleanup } from '@testing-library/react';
import type Props from '../Props';
import type { SettingsProps } from '../dialogs/settingsNav';
import PinCodeOnLogin from '../unauthorized/PinCodeOnLogin';
import PasskeySettings from './PasskeySettings';
import SettingsDialog from '../dialogs/SettingsDialog';
import ChangePin from '../pin/ChangePin';
import { PasskeyCancelledError, PasskeyExistsError, PasskeyNeedsUseError, PasskeyPrfUnsupportedError, PasskeyUnavailableError } from '../../services/passkey';
import { PasskeyNotSavedError, type UnlockOptions } from '../../services/storedWallet';
import { NewerFormatError } from '../../services/PinVault';
import { NEWER_VERSION_PIN_ERROR } from '../pin/PinDialog';
import { DeviceKeyMissingError } from '../../services/KeyVault';
import ConfirmWallet from './ConfirmWallet';
import { installFakePasskeys, type FakePasskeys } from '../../services/fakePasskeys';
import type { V3Info } from '../../services/KeyVault';
import { idleStore } from '../../refresh/refreshTestKit';

/** A wallet that opens with one passkey only: no PIN, no pass-phrase. */
const PASSKEY_ONLY: V3Info = { id: 'w', hasPassPhrase: false, phraseSetAt: null, phraseKind: null, pin: null, passkeys: [{ cred: 'c1', label: 'iPhone', at: 1 }] };

function typePin(pin: string) {
  pin.split('').forEach((d) => fireEvent.keyDown(window, { key: d }));
  fireEvent.keyDown(window, { key: 'Enter' });
}
/** what a browser rejects with when it fails in a way of its own (Chrome on Android, for one) */
const browserError = (name: string) => new PasskeyUnavailableError(Object.assign(new Error('x'), { name }));
const status = () => screen.getAllByRole('status').map((s) => s.textContent).join(' ');
const CHECK = { pinKey: null, proof: { id: 'w', method: 'pin' } };
const PASSKEY_CHECK = { pinKey: null, proof: { id: 'w', method: 'passkey' } };
const INFO: V3Info = {
  id: 'w', hasPassPhrase: true, phraseSetAt: 1, phraseKind: 'own', pin: 'pin-device',
  passkeys: [{ cred: 'c1', label: 'iPhone', at: Date.UTC(2026, 10, 30, 12) }], // noon: the same day in every time zone
};

describe('lock screen with a passkey', () => {
  const ALL: UnlockOptions = { methods: ['passkey', 'pin', 'passphrase'], deviceKeyMissing: false, hasPin: true, phraseSetAt: 1, phraseKind: 'own' };
  const OK = { proof: {}, newPinNeeded: false };
  function lock(over: Record<string, unknown> = {}) {
    const p = {
      unlock: vi.fn(async (pin: string) => pin === '2580'),
      startOver: vi.fn(),
      unlockOptions: ALL,
      checkPassPhrase: vi.fn(async (phrase: string) => (phrase === 'right words' ? { proof: {} } : null)),
      unlockWithPassPhrase: vi.fn(async () => true),
      checkPasskey: vi.fn(async () => OK),
      unlockWithPasskey: vi.fn(async () => true),
      unlockWithNewPasskey: undefined as undefined | ReturnType<typeof vi.fn>,
      ...over,
    };
    render(<PinCodeOnLogin props={p as never} />);
    return p;
  }
  const usePasskey = () => fireEvent.click(screen.getByRole('button', { name: /Use passkey/ }));
  const enterPhrase = (phrase = 'right words') => {
    fireEvent.change(screen.getByLabelText('Pass-phrase'), { target: { value: phrase } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  };

  describe('what a reload would take away (for an update)', () => {
    const onState = vi.fn();
    const states = (over: Record<string, unknown>) => {
      onState.mockClear();
      lock({ onState, ...over });
      return () => onState.mock.calls[onState.mock.calls.length - 1][0];
    };

    it('nothing on the passkey it opens on; the PIN chosen instead is another step, left as it is until a digit', () => {
      const last = states({});
      expect(last()).toBe('pristine');
      fireEvent.click(screen.getByText('Use the PIN instead'));
      expect(last()).toBe('left');
      fireEvent.click(screen.getByRole('button', { name: '2' }));
      expect(last()).toBe('busy');
    });

    it('a new PIN after the pass-phrase was right: never taken away', async () => {
      const last = states({});
      fireEvent.click(screen.getByText(/Use your pass-phrase/));
      enterPhrase();
      await screen.findByText(/The pass-phrase was right/);
      expect(last()).toBe('busy');
    });

    it.each([
      ['a wallet without a PIN whose passkey this browser cannot use', { methods: ['passphrase'], hasPin: false }],
      ['a PIN this browser has lost the key of', { methods: ['passphrase'], deviceKeyMissing: true }],
    ])('nothing on the pass-phrase it opened on by itself (%s), until something is typed', async (_, o) => {
      const last = states({ unlockOptions: { ...ALL, ...o }, checkPasskey: undefined });
      await waitFor(() => expect(screen.getByLabelText('Pass-phrase')).toBeTruthy());
      expect(last()).toBe('pristine');
      fireEvent.change(screen.getByLabelText('Pass-phrase'), { target: { value: 'r' } });
      expect(last()).toBe('busy');
      fireEvent.change(screen.getByLabelText('Pass-phrase'), { target: { value: '' } });
      expect(last()).toBe('pristine');
    });

    it('a pass-phrase left as it was tried is "left"; edited again, "busy"', async () => {
      const last = states({ unlockOptions: { ...ALL, methods: ['passphrase'], hasPin: false }, checkPasskey: undefined, checkPassPhrase: vi.fn(async () => null) });
      await waitFor(() => expect(screen.getByLabelText('Pass-phrase')).toBeTruthy());
      enterPhrase('typo words');
      await waitFor(() => expect(last()).toBe('left'));
      fireEvent.change(screen.getByLabelText('Pass-phrase'), { target: { value: 'typo word' } });
      expect(last()).toBe('busy');
    });

    it('data saved by a newer version wants a reload only once the pass-phrase typed is gone', async () => {
      const last = states({ unlockOptions: { ...ALL, methods: ['passphrase'], hasPin: false }, checkPasskey: undefined,
        checkPassPhrase: vi.fn(async () => { throw new NewerFormatError(); }) });
      await waitFor(() => expect(screen.getByLabelText('Pass-phrase')).toBeTruthy());
      enterPhrase('my long pass phrase');
      await waitFor(() => expect(screen.getByText(/saved by a newer version/)).toBeTruthy());
      expect(last()).toBe('left'); // not erased under their eyes
      expect(onState).toHaveBeenLastCalledWith('left', true); // reloaded later, the page after says why
      expect((screen.getByLabelText('Pass-phrase') as HTMLInputElement).value).toBe('my long pass phrase');
    });

    it('a pass-phrase typed in the line is still there behind the words', async () => {
      const last = states({ unlockOptions: { ...ALL, methods: ['passphrase'], hasPin: false, phraseKind: 'generated' }, checkPasskey: undefined });
      fireEvent.click(await screen.findByText('Type it as one line instead'));
      fireEvent.change(screen.getByLabelText('Pass-phrase'), { target: { value: 'lurk' } });
      fireEvent.click(screen.getByText('Enter it word by word'));
      expect(last()).toBe('busy');
      fireEvent.click(screen.getByText('Type it as one line instead'));
      expect((screen.getByLabelText('Pass-phrase') as HTMLInputElement).value).toBe('lurk');
    });

    it('after a reload into the version that saved the wallet: says the app was updated, and asks for nothing by itself where the page before had', async () => {
      const focused = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
      const open = () => ({ worthAsking: vi.fn(async () => true), claim: vi.fn(() => true), asked: vi.fn(() => false), cancelled: vi.fn() });
      try {
        // the same page opened as it starts: asked for by itself
        const opened = lock({ passkeyOnOpen: open() });
        await waitFor(() => expect(opened.checkPasskey).toHaveBeenCalledTimes(1));
        cleanup();
        const p = lock({ lockReason: 'updated', passkeyOnOpen: { ...open(), worthAsking: vi.fn(async () => false) } });
        expect(screen.getByText(/^Cold Wallet was updated\. Use a passkey of this wallet/)).toBeTruthy();
        await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
        expect(p.checkPasskey).not.toHaveBeenCalled();
      } finally {
        focused.mockRestore();
      }
    });

    it('the pass-phrase opened by a click: never taken away, even with nothing typed', () => {
      const last = states({});
      fireEvent.click(screen.getByText(/Use your pass-phrase/));
      expect(last()).toBe('busy');
    });

    it('"Forgot PIN?" over the PIN chosen instead: never taken away; back on the passkey it opened on, nothing is', () => {
      const last = states({ unlockOptions: { ...ALL, methods: ['passkey', 'pin'] } });
      fireEvent.click(screen.getByText('Use the PIN instead'));
      expect(last()).toBe('left');
      fireEvent.click(screen.getByText('Forgot PIN?'));
      expect(last()).toBe('busy');
      fireEvent.click(screen.getByRole('button', { name: /Use a passkey/ }));
      expect(screen.getByText('Unlock with a passkey')).toBeTruthy();
      expect(last()).toBe('pristine');
    });

    it('a passkey that opens data saved by a newer version: a reload is wanted', async () => {
      const last = states({ unlockWithPasskey: vi.fn(async () => { throw new NewerFormatError(); }) });
      usePasskey();
      await waitFor(() => expect(last()).toBe('newer'));
    });

    it('...said as the update on its way, not an error, while it is', async () => {
      const p = lock({ unlockWithPasskey: vi.fn(async () => { throw new NewerFormatError(); }), updating: true });
      usePasskey();
      await waitFor(() => expect(status()).toMatch(/Updating Cold Wallet…/));
      expect(document.querySelector('.is-error')).toBeNull();
      expect(p.unlockWithPasskey).toHaveBeenCalledTimes(1);
    });
  });

  describe('asked for as the app opens', () => {
    let focused: { mockReturnValue: (v: boolean) => unknown; mockRestore: () => void };
    beforeEach(() => { focused = vi.spyOn(document, 'hasFocus').mockReturnValue(true); });
    afterEach(() => focused.mockRestore());
    // worth asking for (or not); asked for once per page load
    const onOpen = (worth: boolean) => {
      let claimed = false;
      return { worthAsking: vi.fn(async () => worth), claim: vi.fn(() => !claimed && (claimed = true)), asked: vi.fn(() => claimed), cancelled: vi.fn() };
    };

    it('shown again on the same page load (back from the start screen): not asked again', async () => {
      const open = onOpen(true);
      const p = lock({ passkeyOnOpen: open });
      await waitFor(() => expect(p.checkPasskey).toHaveBeenCalledTimes(1));
      cleanup();
      const again = lock({ passkeyOnOpen: open });
      await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
      expect(open.worthAsking).toHaveBeenCalledTimes(2);
      expect(again.checkPasskey).not.toHaveBeenCalled();
    });

    it('an answer the screen dropped (gone meanwhile, or React re-running it) doesn\'t use it up', async () => {
      const open = onOpen(true);
      lock({ passkeyOnOpen: open });
      cleanup(); // before the answer came
      await act(async () => { await Promise.resolve(); });
      expect(open.claim).not.toHaveBeenCalled();
      const p = lock({ passkeyOnOpen: open });
      await waitFor(() => expect(p.checkPasskey).toHaveBeenCalledTimes(1));
    });

    it('on a device that confirms a passkey by itself: at once, once; the wallet opens with it', async () => {
      const p = lock({ passkeyOnOpen: onOpen(true) });
      await waitFor(() => expect(p.checkPasskey).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(p.unlockWithPasskey).toHaveBeenCalledWith(OK));
    });

    it('cancelled (or refused without a click): nothing said, the button waits, nothing asked again', async () => {
      const open = onOpen(true);
      const p = lock({ passkeyOnOpen: open, checkPasskey: vi.fn(async () => { throw new PasskeyCancelledError(); }) });
      await waitFor(() => expect(p.checkPasskey).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(screen.getByRole('button', { name: /Use passkey/ }).hasAttribute('disabled')).toBe(false));
      await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
      expect(status()).not.toMatch(/No passkey was given/);
      expect(open.cancelled).toHaveBeenCalledTimes(1); // not by itself next time (it may be gone from here)
      expect(p.checkPasskey).toHaveBeenCalledTimes(1);
      usePasskey(); // from the button it says so, as always
      await waitFor(() => expect(p.checkPasskey).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(status()).toMatch(/No passkey was given/));
      expect(open.cancelled).toHaveBeenCalledTimes(1);
    });

    it('failed for another reason: says so, as from the button', async () => {
      const open = onOpen(true);
      const p = lock({ passkeyOnOpen: open, checkPasskey: vi.fn(async () => { throw new PasskeyPrfUnsupportedError(); }) });
      await waitFor(() => expect(p.checkPasskey).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(status()).not.toBe(''));
      expect(open.cancelled).not.toHaveBeenCalled();
    });

    it('not where the device can\'t confirm one by itself (a QR code or a security key would come up)', async () => {
      const p = lock({ passkeyOnOpen: onOpen(false) });
      await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
      expect(p.checkPasskey).not.toHaveBeenCalled();
    });

    it('...also updated just as it opened: the page before had not asked yet', async () => {
      const p = lock({ lockReason: 'updated', passkeyOnOpen: onOpen(true) });
      await waitFor(() => expect(p.checkPasskey).toHaveBeenCalledTimes(1));
    });

    it('not while the site is asked for a newer version; once it has answered, at once', async () => {
      const open = onOpen(true);
      const p = { unlock: vi.fn(), startOver: vi.fn(), unlockOptions: ALL, checkPassPhrase: vi.fn(), unlockWithPassPhrase: vi.fn(),
        checkPasskey: vi.fn(async () => OK), unlockWithPasskey: vi.fn(async () => true), passkeyOnOpen: open };
      const view = render(<PinCodeOnLogin props={{ ...p, covered: true } as never} />);
      await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
      expect(p.checkPasskey).not.toHaveBeenCalled();
      expect(open.claim).not.toHaveBeenCalled();
      view.rerender(<PinCodeOnLogin props={{ ...p, covered: false } as never} />);
      await waitFor(() => expect(p.checkPasskey).toHaveBeenCalledTimes(1));
    });

    it('not after it locked by itself, with Lock, or from another tab', async () => {
      for (const lockReason of ['idle', 'manual', 'opened', 'elsewhere'] as const) {
        const p = lock({ lockReason, passkeyOnOpen: onOpen(true) });
        await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
        expect(p.checkPasskey).not.toHaveBeenCalled();
        cleanup();
      }
    });

    it('a tab opened in the background: once it is shown', async () => {
      focused.mockReturnValue(false);
      const p = lock({ passkeyOnOpen: onOpen(true) });
      await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
      expect(p.checkPasskey).not.toHaveBeenCalled();
      focused.mockReturnValue(true);
      act(() => { window.dispatchEvent(new Event('focus')); });
      await waitFor(() => expect(p.checkPasskey).toHaveBeenCalledTimes(1));
    });

    it('a tab hidden at first: once it is shown (visibilitychange)', async () => {
      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      try {
        const open = onOpen(true);
        const p = lock({ passkeyOnOpen: open });
        await act(async () => { await (open.worthAsking as ReturnType<typeof vi.fn>).mock.results[0]?.value; });
        expect(p.checkPasskey).not.toHaveBeenCalled();
        visibility.mockReturnValue('visible');
        act(() => { document.dispatchEvent(new Event('visibilitychange')); });
        await waitFor(() => expect(p.checkPasskey).toHaveBeenCalledTimes(1));
      } finally {
        visibility.mockRestore();
      }
    });

    it('not on the PIN screen (a wallet whose passkey can\'t be used here)', async () => {
      const p = lock({ unlockOptions: { ...ALL, methods: ['pin', 'passphrase'] }, passkeyOnOpen: onOpen(true) });
      await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
      expect(p.checkPasskey).not.toHaveBeenCalled();
    });
  });

  it('opens on the passkey; the PIN and the pass-phrase are links', async () => {
    const p = lock();
    expect(screen.getByRole('dialog', { name: 'Unlock with a passkey' })).toBeTruthy();
    expect(screen.getByText('Use the PIN instead')).toBeTruthy();
    expect(screen.getByText('Forgot PIN? Use your pass-phrase')).toBeTruthy();
    expect(p.checkPasskey).not.toHaveBeenCalled(); // only from a click
    usePasskey();
    await waitFor(() => expect(p.unlockWithPasskey).toHaveBeenCalledWith(OK));
  });

  it('the PIN, a link away: it unlocks, and "Unlock with a passkey" goes back and asks at once', async () => {
    const p = lock();
    fireEvent.click(screen.getByText('Use the PIN instead'));
    await screen.findByRole('dialog', { name: 'Enter PIN' });
    expect(screen.queryByText('Forgot PIN?')).toBeNull(); // the pass-phrase replaces a forgotten PIN
    fireEvent.click(screen.getByText('Unlock with a passkey'));
    await screen.findByRole('dialog', { name: 'Unlock with a passkey' });
    await waitFor(() => expect(p.unlockWithPasskey).toHaveBeenCalled());
  });

  it('says why a passkey didn\'t open it; the PIN still opens it', async () => {
    const p = lock({ checkPasskey: vi.fn(async () => { throw new PasskeyCancelledError(); }) });
    usePasskey();
    await waitFor(() => expect(status()).toMatch(/No passkey was given, or it isn't on this device\. Try again, or use the PIN/));
    fireEvent.click(screen.getByText('Use the PIN instead'));
    await screen.findByRole('dialog', { name: 'Enter PIN' });
    expect(status()).not.toMatch(/No passkey/);
    typePin('2580');
    await waitFor(() => expect(p.unlock).toHaveBeenCalledWith('2580'));
  });

  it('a browser that failed in a way of its own: says so, with the name the browser gave it', async () => {
    lock({ checkPasskey: vi.fn(async () => { throw browserError('NotReadableError'); }) });
    usePasskey();
    await waitFor(() => expect(status()).toMatch(/This browser couldn't use a passkey\. Nothing was changed\. Try again, or use the PIN\. \(NotReadableError\)/));
    cleanup();
    lock({ checkPasskey: vi.fn(async () => { throw new PasskeyUnavailableError(); }) });
    usePasskey();
    await waitFor(() => expect(status()).toMatch(/Try again, or use the PIN\.$/));
  });

  it('a failure after the passkey worked (e.g. this browser\'s storage): no name, it isn\'t the passkey\'s', async () => {
    lock({ unlockWithPasskey: vi.fn(async () => { throw Object.assign(new Error('x'), { name: 'QuotaExceededError' }); }) });
    usePasskey();
    await waitFor(() => expect(status()).toMatch(/This browser couldn't use a passkey\. Nothing was changed\. Try again, or use the PIN\.$/));
  });

  it('the name of the last failure only: a try after it that is cancelled doesn\'t keep it', async () => {
    const checkPasskey = vi.fn()
      .mockImplementationOnce(async () => { throw browserError('NotReadableError'); })
      .mockImplementationOnce(async () => { throw new PasskeyCancelledError(); })
      .mockImplementationOnce(async () => { throw new PasskeyUnavailableError(); });
    lock({ checkPasskey });
    usePasskey();
    await waitFor(() => expect(status()).toMatch(/\(NotReadableError\)/));
    usePasskey();
    await waitFor(() => expect(status()).toMatch(/No passkey was given/));
    usePasskey();
    await waitFor(() => expect(status()).toMatch(/This browser couldn't use a passkey/));
    expect(status()).not.toMatch(/NotReadableError/);
  });

  it('a name that isn\'t a plain short one is left out', async () => {
    lock({ checkPasskey: vi.fn(async () => { throw browserError('<b>Bad</b>'); }) });
    usePasskey();
    await waitFor(() => expect(status()).toMatch(/Try again, or use the PIN\.$/));
    cleanup();
    lock({ checkPasskey: vi.fn(async () => { throw browserError('A'.repeat(31)); }) });
    usePasskey();
    await waitFor(() => expect(status()).toMatch(/Try again, or use the PIN\.$/));
  });

  it('a passkey recovery changed meanwhile, then the pass-phrase: the new PIN screen speaks of the pass-phrase', async () => {
    const p = lock({
      unlockOptions: { methods: ['passkey', 'passphrase'], deviceKeyMissing: true, hasPin: true, phraseSetAt: 1, phraseKind: 'own' },
      checkPasskey: vi.fn(async () => ({ proof: {}, newPinNeeded: true })),
      unlockWithPassPhrase: vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true),
    });
    fireEvent.click(await screen.findByRole('button', { name: /Use passkey/ }));
    await screen.findByText(/The passkey was right/);
    typePin('7777');
    typePin('7777');
    await waitFor(() => expect(status()).toMatch(/changed in another tab/)); // back on the passkey card
    fireEvent.click(screen.getByText('Use your pass-phrase'));
    enterPhrase();
    expect(await screen.findByText(/The pass-phrase was right/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('dialog', { name: 'Enter pass-phrase' })).toBeTruthy();
    expect(p.unlockWithPassPhrase).toHaveBeenCalledTimes(1);
  });

  it('a passkey error doesn\'t stay after a look at the pass-phrase', async () => {
    lock({ checkPasskey: vi.fn(async () => { throw new PasskeyCancelledError(); }) });
    usePasskey();
    await waitFor(() => expect(status()).toMatch(/No passkey was given/));
    fireEvent.click(screen.getByText('Forgot PIN? Use your pass-phrase'));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await screen.findByRole('dialog', { name: 'Unlock with a passkey' });
    expect(status()).not.toMatch(/No passkey/);
  });

  it('a newer version that saved the wallet meanwhile is said so', async () => {
    lock({ unlockWithPasskey: vi.fn(async () => { throw new NewerFormatError(); }) });
    usePasskey();
    await waitFor(() => expect(status()).toContain(NEWER_VERSION_PIN_ERROR));
  });

  it('a passkey of another wallet', async () => {
    lock({ checkPasskey: vi.fn(async () => null) });
    usePasskey();
    await waitFor(() => expect(status()).toMatch(/doesn't open this wallet/));
  });

  it('where the PIN no longer works, the passkey opens it, then a PIN for this device', async () => {
    const check = { proof: { method: 'passkey' }, newPinNeeded: true };
    const p = lock({
      unlockOptions: { methods: ['passkey', 'passphrase'], deviceKeyMissing: true, hasPin: true, phraseSetAt: 1, phraseKind: 'own' },
      checkPasskey: vi.fn(async () => check),
    });
    expect(await screen.findByRole('dialog', { name: 'Unlock with a passkey' })).toBeTruthy();
    expect(screen.getByText(/Use a passkey or your pass-phrase/)).toBeTruthy();
    expect(screen.queryByText('Use the PIN instead')).toBeNull();
    expect(screen.getByText('Use your pass-phrase')).toBeTruthy();
    usePasskey();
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

  it('a passkey that turns out unusable here gives way to the PIN, where it works', async () => {
    const p = lock();
    const view = render(<PinCodeOnLogin props={{ ...p, unlockOptions: ALL } as never} />);
    view.rerender(<PinCodeOnLogin props={{ ...p, unlockOptions: { ...ALL, methods: ['pin', 'passphrase'] } } as never} />);
    expect((await screen.findAllByRole('dialog', { name: 'Enter PIN' })).length).toBeGreaterThan(0);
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
    usePasskey();
    await waitFor(() => expect(p.unlockWithPasskey).toHaveBeenCalled());
    expect(p.startOver).not.toHaveBeenCalled();
  });

  it('the pass-phrase from the passkey card while the PIN still works: not the lost-key text', async () => {
    lock();
    fireEvent.click(screen.getByText('Forgot PIN? Use your pass-phrase'));
    expect(await screen.findByText('Enter your pass-phrase, then choose a new PIN.')).toBeTruthy();
    expect(screen.queryByText(/no longer has the key/)).toBeNull();
  });

  it('no passkey where the wallet has none (or this browser can\'t use them): the PIN', () => {
    lock({ unlockOptions: { methods: ['pin', 'passphrase'], deviceKeyMissing: false, hasPin: true, phraseSetAt: 1, phraseKind: 'own' } });
    expect(screen.getByRole('dialog', { name: 'Enter PIN' })).toBeTruthy();
    expect(screen.queryByText('Unlock with a passkey')).toBeNull();
  });

  it('a wallet with a passkey and a PIN but no pass-phrase: "Forgot PIN?" stays on the PIN screen', async () => {
    lock({ unlockOptions: { methods: ['passkey', 'pin'], deviceKeyMissing: false, hasPin: true, phraseSetAt: null, phraseKind: null } });
    expect(screen.queryByText(/pass-phrase/)).toBeNull();
    fireEvent.click(screen.getByText('Use the PIN instead'));
    fireEvent.click(await screen.findByText('Forgot PIN?'));
    expect(screen.getByRole('alertdialog', { name: 'Forgot the PIN?' })).toBeTruthy();
    expect(screen.getByText(/Without a passkey or its PIN/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Use a passkey/ })).toBeTruthy();
  });

  it('a wallet with only a passkey: nothing else to offer but the start screen', async () => {
    const p = lock({ unlockOptions: { methods: ['passkey'], deviceKeyMissing: false, hasPin: false, phraseSetAt: null, phraseKind: null } });
    expect(screen.queryByText('Use the PIN instead')).toBeNull();
    expect(screen.queryByText(/pass-phrase/)).toBeNull();
    fireEvent.click(screen.getByText('Can’t use the passkey?'));
    expect(screen.getByRole('alertdialog', { name: 'Can’t use the passkey?' })).toBeTruthy();
    expect(screen.getByText(/Without a passkey, the wallet on this device can't be opened/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Use a passkey/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await screen.findByRole('dialog', { name: 'Unlock with a passkey' });
    fireEvent.click(screen.getByText('Can’t use the passkey?'));
    fireEvent.click(screen.getByRole('button', { name: 'Go to start screen' }));
    expect(p.startOver).toHaveBeenCalled();
  });

  it('a wallet with only a passkey, in a browser that can\'t use passkeys: says so, no keypad', () => {
    lock({ unlockOptions: { methods: [], deviceKeyMissing: false, hasPin: false, phraseSetAt: null, phraseKind: null } });
    expect(screen.getByText(/this browser can’t use passkeys/)).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Enter PIN' })).toBeNull();
  });

  it('no PIN, and its passkey can\'t be used here: the pass-phrase, then a way for this device', async () => {
    const p = lock({ unlockOptions: { methods: ['passphrase'], deviceKeyMissing: false, hasPin: false, phraseSetAt: 1, phraseKind: 'own' } });
    expect(await screen.findByText(/can't use the wallet's passkey/)).toBeTruthy();
    enterPhrase();
    await screen.findByText('PIN for this device');
    typePin('7777');
    typePin('7777');
    await waitFor(() => expect(p.unlockWithPassPhrase).toHaveBeenCalledWith({ proof: {} }, '7777'));
  });

  it('after the pass-phrase, a new passkey for this device in place of a PIN', async () => {
    const p = lock({
      unlockOptions: { methods: ['passphrase'], deviceKeyMissing: true, hasPin: true, phraseSetAt: 1, phraseKind: 'own' },
      unlockWithNewPasskey: vi.fn(async () => true),
    });
    expect(await screen.findByText(/choose a passkey or a PIN for this device/)).toBeTruthy();
    enterPhrase();
    await screen.findByRole('dialog', { name: 'Unlock on this device' });
    expect(p.unlockWithNewPasskey!).not.toHaveBeenCalled(); // only from a click
    fireEvent.click(screen.getByRole('button', { name: /Create passkey/ }));
    await waitFor(() => expect(p.unlockWithNewPasskey!).toHaveBeenCalledWith({ proof: {} }));
    expect(p.unlockWithPassPhrase).not.toHaveBeenCalled();
  });

  it('after the pass-phrase, a PIN instead of the passkey', async () => {
    const p = lock({
      unlockOptions: { methods: ['passphrase'], deviceKeyMissing: true, hasPin: true, phraseSetAt: 1, phraseKind: 'own' },
      unlockWithNewPasskey: vi.fn(async () => true),
    });
    enterPhrase();
    fireEvent.click(await screen.findByText('Use a PIN instead'));
    typePin('8888');
    typePin('8888');
    await waitFor(() => expect(p.unlockWithPassPhrase).toHaveBeenCalledWith({ proof: {} }, '8888'));
    expect(p.unlockWithNewPasskey!).not.toHaveBeenCalled();
  });

  it('the right PIN whose device key is gone, with nothing else here: says so, never "Wrong PIN"', async () => {
    lock({
      unlockOptions: { methods: ['pin'], deviceKeyMissing: false, hasPin: true, phraseSetAt: null, phraseKind: null },
      unlock: vi.fn(async () => { throw new DeviceKeyMissingError(); }),
    });
    typePin('2580');
    await waitFor(() => expect(status()).toMatch(/no longer has the key that lets your PIN open this wallet, and nothing else opens it here/));
    expect(status()).not.toMatch(/Wrong PIN/);
    expect(screen.getByText('Forgot PIN?')).toBeTruthy();
  });

  it('a PIN whose device key is gone (found on opening), with nothing else here: said at once, not "unlocks with a passkey"', () => {
    lock({ unlockOptions: { methods: [], deviceKeyMissing: true, hasPin: true, phraseSetAt: null, phraseKind: null } });
    expect(screen.queryByText(/this browser can’t use passkeys/)).toBeNull();
    expect(screen.getByText(/no longer has the key that lets your PIN open this wallet, and nothing else opens it here/)).toBeTruthy();
    expect(screen.getByText('Forgot PIN?')).toBeTruthy();
  });

  it('a PIN whose device key is gone, with a pass-phrase: the pass-phrase, never the passkey-only screen', async () => {
    const seen: string[] = [];
    const observer = new MutationObserver((records) => records.forEach((r) => r.addedNodes.forEach((n) => seen.push(n.textContent ?? ''))));
    observer.observe(document.body, { subtree: true, childList: true });
    lock({ unlockOptions: { methods: ['passphrase'], deviceKeyMissing: true, hasPin: true, phraseSetAt: 1, phraseKind: 'own' } });
    await screen.findByText(/Enter your pass-phrase, then choose/);
    observer.disconnect();
    expect(seen.some((t) => t.includes('this browser can’t use passkeys'))).toBe(false);
  });

  it('Back on the pass-phrase returns to the screen it came from', async () => {
    lock({ checkPasskey: vi.fn(async () => { throw new PasskeyCancelledError(); }) });
    fireEvent.click(screen.getByText('Use the PIN instead'));
    fireEvent.click(await screen.findByText('Forgot PIN? Use your pass-phrase'));
    fireEvent.click(await screen.findByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('dialog', { name: 'Enter PIN' })).toBeTruthy();
    fireEvent.click(screen.getByText('Unlock with a passkey'));
    await screen.findByRole('dialog', { name: 'Unlock with a passkey' });
    await waitFor(() => expect(status()).toMatch(/No passkey was given/));
    fireEvent.click(screen.getByText('Forgot PIN? Use your pass-phrase'));
    fireEvent.click(await screen.findByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('dialog', { name: 'Unlock with a passkey' })).toBeTruthy();
  });

  it('a new passkey after the pass-phrase, where this device already has the wallet\'s: says to unlock with it', async () => {
    lock({
      unlockWithNewPasskey: vi.fn(async () => { throw new PasskeyExistsError(); }),
    });
    fireEvent.click(screen.getByText('Forgot PIN? Use your pass-phrase'));
    enterPhrase();
    fireEvent.click(await screen.findByRole('button', { name: /Create passkey/ }));
    await waitFor(() => expect(status()).toMatch(/already has a passkey for this wallet. Go back and unlock with it, or use a PIN instead/));
  });

  it('a new passkey that no longer fits (changed in another tab): the pass-phrase is asked for again', async () => {
    lock({
      unlockOptions: { methods: ['passphrase'], deviceKeyMissing: true, hasPin: true, phraseSetAt: 1, phraseKind: 'own' },
      unlockWithNewPasskey: vi.fn(async () => false),
    });
    enterPhrase();
    fireEvent.click(await screen.findByRole('button', { name: /Create passkey/ }));
    await screen.findByRole('dialog', { name: 'Enter pass-phrase' });
    expect(status()).toMatch(/changed in another tab/);
  });
});

describe('Settings: passkeys', () => {
  function settings(over: Partial<SettingsProps> = {}) {
    const props = {
      vaultInfo: INFO,
      passkeysHere: true,
      userDataHolder: { pinCodeEncrypted: true, encryptedData: 'cw3.x', demo: false },
      verifyPin: vi.fn(async (pin: string) => (pin === '2580' ? CHECK : null)),
      verifyPasskey: vi.fn(async () => PASSKEY_CHECK),
      verifyPassPhrase: vi.fn(async () => null),
      addPasskey: vi.fn(async () => undefined),
      removePasskey: vi.fn(async () => undefined),
      setPasskeySettingsRequested: vi.fn(),
      setPassPhraseSettingsRequested: vi.fn(),
      closeSettings: vi.fn(),
      ...over,
    } as unknown as SettingsProps;
    const view = render(<PasskeySettings props={props} />);
    shown = (next) => view.rerender(<PasskeySettings props={{ ...props, ...next } as SettingsProps} />);
    return props;
  }
  /** the same screen with props changed (e.g. the wallet after a passkey was removed) */
  let shown: (next: Partial<SettingsProps>) => void = () => undefined;
  /** Add a passkey: the wallet confirmed with the passkey it has, up to the "Create passkey" button. */
  async function toCreate() {
    fireEvent.click(screen.getByRole('button', { name: 'Add a passkey' }));
    fireEvent.click(screen.getByRole('button', { name: /Use passkey/ }));
    return screen.findByRole('button', { name: /Create passkey/ });
  }

  /** "Passkey added", with this said under it */
  async function added(text?: string) {
    const dialog = await screen.findByRole('dialog', { name: 'Passkey added' });
    if (text) expect(dialog.querySelector('.pin-dialog__intro')!.textContent).toBe(text);
  }

  it('lists the passkeys; adding one is confirmed with a passkey first, then made from a click', async () => {
    const props = settings();
    expect(screen.getByText('iPhone')).toBeTruthy();
    expect(screen.getByText('Added 30 Nov 2026')).toBeTruthy();
    const create = await toCreate();
    expect(props.verifyPasskey).toHaveBeenCalledTimes(1);
    expect(props.addPasskey).not.toHaveBeenCalled(); // not before the click
    fireEvent.click(create);
    await added('The lock screen asks for a passkey first. The PIN and the pass-phrase keep working.');
    expect(props.addPasskey).toHaveBeenCalledWith(PASSKEY_CHECK);
    expect(props.closeSettings).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(props.closeSettings).toHaveBeenCalledTimes(1); // Settings closes
  });

  it('the PIN stands in for the passkey when confirming', async () => {
    const props = settings();
    fireEvent.click(screen.getByRole('button', { name: 'Add a passkey' }));
    fireEvent.click(screen.getByText('Use the PIN instead'));
    typePin('1111');
    await waitFor(() => expect(status()).toMatch(/Wrong PIN/));
    typePin('2580');
    fireEvent.click(await screen.findByRole('button', { name: /Create passkey/ }));
    await waitFor(() => expect(props.addPasskey).toHaveBeenCalledWith(CHECK));
  });

  it('a wallet with only a PIN (no pass-phrase) can have one: the PIN confirms it', async () => {
    const props = settings({ vaultInfo: null, userDataHolder: { pinCodeEncrypted: true, encryptedData: 'cw2.x', demo: false } } as Partial<Props>);
    expect(screen.queryByText(/needs a pass-phrase/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add a passkey' }));
    expect(screen.queryByText('Use a passkey instead')).toBeNull();
    typePin('2580');
    await screen.findByRole('button', { name: /Create passkey/ });
    expect(screen.getByText(/A pass-phrase \(Settings → Pass-phrase\) gets you back in/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Create passkey/ }));
    await added('The lock screen asks for a passkey first. The PIN keeps working.');
    expect(props.addPasskey).toHaveBeenCalledWith(CHECK);
  });

  it('a browser that wants another click to use the new passkey: one more button, then it is added', async () => {
    const pending = { cred: 'new', salt: new Uint8Array(32) };
    const addPasskey = vi.fn()
      .mockRejectedValueOnce(new PasskeyNeedsUseError(pending))
      .mockResolvedValueOnce(undefined);
    settings({ addPasskey } as Partial<Props>);
    fireEvent.click(await toCreate());
    fireEvent.click(await screen.findByRole('button', { name: /Use the new passkey/ }));
    expect(status()).not.toMatch(/No passkey/);
    await added();
    expect(addPasskey).toHaveBeenLastCalledWith(PASSKEY_CHECK, pending);
  });

  it('a passkey that was let go (the wallet changed meanwhile) isn\'t offered again: the next try makes a new one', async () => {
    const pending = { cred: 'new', salt: new Uint8Array(32) };
    const addPasskey = vi.fn()
      .mockRejectedValueOnce(new PasskeyNeedsUseError(pending))
      .mockRejectedValueOnce(new PasskeyNotSavedError())
      .mockResolvedValueOnce(undefined);
    settings({ addPasskey } as Partial<Props>);
    fireEvent.click(await toCreate());
    fireEvent.click(await screen.findByRole('button', { name: /Use the new passkey/ }));
    await waitFor(() => expect(status()).toMatch(/wallet changed meanwhile/));
    fireEvent.click(await screen.findByRole('button', { name: /Create passkey/ }));
    await added();
    expect(addPasskey).toHaveBeenLastCalledWith(PASSKEY_CHECK);
  });

  it('says when this device already has a passkey for the wallet', async () => {
    settings({ addPasskey: vi.fn(async () => { throw new PasskeyExistsError(); }) } as Partial<Props>);
    fireEvent.click(await toCreate());
    await waitFor(() => expect(status()).toMatch(/A passkey for this wallet is already in that password manager, so nothing was added\. To add another, choose a security key, a phone or another password manager in the prompt, where it offers one\./));
  });

  describe('where this device already keeps one of its passkeys', () => {
    let fake: FakePasskeys;
    beforeEach(() => {
      fake = installFakePasskeys();
      fake.storage.set('passkeysOnDevice', JSON.stringify(['c1'])); // noted when it was made or used here
    });
    afterEach(() => fake.uninstall());

    it('says which one, and that another is for somewhere else, before any step', () => {
      settings();
      const row = screen.getByText('iPhone').closest('li')!;
      expect(row.textContent).toMatch(/This device/);
      const add = screen.getByRole('button', { name: 'Add a passkey' });
      expect(add).toHaveAccessibleDescription(/This device already has a passkey for this wallet\. Another one is for somewhere else: a security key, a phone or another password manager, if your browser offers them\./);
      expect(add.className).not.toMatch(/btn--p/); // nor is it pushed
      expect(screen.getByRole('button', { name: 'Close' }).className).toMatch(/btn--p/);
    });

    it('the step that makes it says where to choose the other place', async () => {
      settings();
      fireEvent.click(screen.getByRole('button', { name: 'Add a passkey' }));
      fireEvent.click(screen.getByRole('button', { name: /Use passkey/ }));
      await screen.findByRole('button', { name: /Create passkey/ });
      expect(screen.getByText(/This device already has a passkey for this wallet\. In your browser’s prompt, choose a security key, a phone or another password manager, if it offers one\./)).toBeTruthy();
    });

    it('the first one, just added here: not a word of one this device already had', async () => {
      fake.storage.delete('passkeysOnDevice');
      const none = { ...INFO, passkeys: [] };
      settings({ vaultInfo: none, addPasskey: vi.fn(async () => {
        fake.storage.set('passkeysOnDevice', JSON.stringify(['c1']));
        shown({ vaultInfo: INFO }); // the wallet as saved
      }) } as Partial<Props>);
      fireEvent.click(screen.getByRole('button', { name: 'Add a passkey' }));
      typePin('2580');
      fireEvent.click(await screen.findByRole('button', { name: /Create passkey/ }));
      await added();
      expect(screen.queryByText(/already has a passkey/)).toBeNull();
      expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Done']);
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Done' }));
    });

    it('nothing of it for a passkey kept elsewhere, or where this browser can\'t use passkeys', () => {
      fake.storage.set('passkeysOnDevice', JSON.stringify(['someone-else']));
      settings();
      expect(screen.queryByText(/This device/)).toBeNull();
      expect(screen.getByRole('button', { name: 'Add a passkey' }).className).toMatch(/btn--p/);
      cleanup();
      fake.storage.set('passkeysOnDevice', JSON.stringify(['c1']));
      settings({ passkeysHere: false } as Partial<Props>);
      expect(screen.queryByText(/Another one is for somewhere else/)).toBeNull();
      expect((screen.getByRole('button', { name: 'Add a passkey' }) as HTMLButtonElement).disabled).toBe(true);
    });
  });

  it('says when the wallet changed while the passkey was being added', async () => {
    settings({ addPasskey: vi.fn(async () => { throw new PasskeyNotSavedError(); }) } as Partial<Props>);
    fireEvent.click(await toCreate());
    await waitFor(() => expect(status()).toMatch(/wallet changed meanwhile.*Nothing was added/));
    expect(status()).not.toMatch(/browser couldn't/);
  });

  it('says when the wallet itself was cleared while the passkey was being added', async () => {
    settings({ addPasskey: vi.fn(async () => { throw new PasskeyNotSavedError('forgotten'); }) } as Partial<Props>);
    fireEvent.click(await toCreate());
    await waitFor(() => expect(status()).toMatch(/data for Cold Wallet was cleared meanwhile/));
    expect(status()).not.toMatch(/try again/);
  });

  it('a browser that failed while adding (e.g. "More options" on Android): says so, with the name it gave', async () => {
    settings({ addPasskey: vi.fn(async () => { throw browserError('UnknownError'); }) } as Partial<Props>);
    fireEvent.click(await toCreate());
    await waitFor(() => expect(status()).toMatch(/This browser couldn't use a passkey\. Nothing was changed\. Try again, or go back and keep using the PIN\. \(UnknownError\)/));
  });

  it('a prompt closed while adding: no word of a passkey missing from this device', async () => {
    settings({ addPasskey: vi.fn(async () => { throw new PasskeyCancelledError(); }) } as Partial<Props>);
    fireEvent.click(await toCreate());
    await waitFor(() => expect(status()).toMatch(/No passkey was given. Try again, or go back/));
    expect(status()).not.toMatch(/isn't on this device/);
  });

  it('removes one after asking', async () => {
    const props = settings();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(screen.getByText(/will no longer unlock this wallet/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(props.removePasskey).toHaveBeenCalledWith('c1'));
    await screen.findByRole('dialog', { name: 'Passkeys' });
  });

  it('after a removal: says so, and nothing pushes to make a new one; the last one gone, says what unlocks it', async () => {
    const props = settings({ vaultInfo: { ...INFO, passkeys: [...INFO.passkeys, { cred: 'c2', label: 'YubiKey', at: 1 }] } } as Partial<Props>);
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(status()).toMatch(/“YubiKey” removed\. If your password manager still lists it, you can delete it there\./));
    shown({ vaultInfo: INFO }); // the wallet as saved
    expect(screen.getByRole('button', { name: 'Close' }).className).toMatch(/btn--p/);
    expect(screen.getByRole('button', { name: 'Add a passkey' }).className).not.toMatch(/btn--p/);
    expect(screen.getByText(/^Unlock with .+ instead of this wallet’s PIN\.$/)).toBeTruthy(); // one is left: the list as usual
    // the last one
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(status()).toMatch(/“iPhone” removed/));
    shown({ vaultInfo: { ...INFO, passkeys: [] } });
    expect(screen.getByText('This wallet has no passkeys now: it unlocks with the PIN or the pass-phrase.')).toBeTruthy();
    expect(screen.queryByText(/^Unlock with /)).toBeNull();
    // something else done here: as usual again
    fireEvent.click(screen.getByRole('button', { name: 'Add a passkey' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.queryByText(/removed\./)).toBeNull();
    expect(screen.getByRole('button', { name: 'Add a passkey' }).className).toMatch(/btn--p/);
    expect(props.removePasskey).toHaveBeenCalledTimes(2);
  });

  describe('passkeys alone left after a removal (no PIN, no pass-phrase)', () => {
    const TWO: V3Info = { ...PASSKEY_ONLY, passkeys: [...PASSKEY_ONLY.passkeys, { cred: 'c2', label: 'YubiKey', at: 2 }] };

    it('one that stays is asked for first (not the one going); then it is removed', async () => {
      const props = settings({ vaultInfo: TWO } as Partial<Props>);
      fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0]); // "iPhone"
      expect(screen.getByText('Then only “YubiKey” unlocks this wallet, so Remove asks for it first: it must still work.')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
      await waitFor(() => expect(props.removePasskey).toHaveBeenCalledWith('c1'));
      expect(props.verifyPasskey).toHaveBeenCalledWith(['c1']);
      await waitFor(() => expect(status()).toMatch(/“iPhone” removed/));
    });

    it('the one that stays doesn\'t answer (cancelled, gone from this device): nothing removed, says so', async () => {
      const props = settings({ vaultInfo: TWO, verifyPasskey: vi.fn(async () => { throw new PasskeyCancelledError(); }) } as Partial<Props>);
      fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0]);
      fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
      await waitFor(() => expect(status()).toMatch(/No passkey was given, or it isn't on this device\. Try again, or cancel\./));
      expect(props.removePasskey).not.toHaveBeenCalled();
      expect(screen.getByRole('dialog', { name: 'Remove passkey?' })).toBeTruthy();
    });

    it('a passkey of another wallet: nothing removed', async () => {
      const props = settings({ vaultInfo: TWO, verifyPasskey: vi.fn(async () => null) } as Partial<Props>);
      fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0]);
      fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
      await waitFor(() => expect(status()).toMatch(/This passkey doesn't open this wallet\./));
      expect(props.removePasskey).not.toHaveBeenCalled();
    });

    it('not asked where the PIN or the pass-phrase stays; none removed where this browser can\'t ask now', async () => {
      const props = settings({ vaultInfo: { ...TWO, pin: 'pin' } } as Partial<Props>);
      fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0]);
      expect(screen.queryByText(/Remove asks for/)).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
      await waitFor(() => expect(props.removePasskey).toHaveBeenCalledWith('c1'));
      expect(props.verifyPasskey).not.toHaveBeenCalled();
      cleanup();
      settings({ vaultInfo: TWO, passkeysHere: false } as Partial<Props>);
      screen.getAllByRole('button', { name: 'Remove' }).forEach((b) => expect((b as HTMLButtonElement).disabled).toBe(true));
    });

    it('three: any of the other two', () => {
      settings({ vaultInfo: { ...TWO, passkeys: [...TWO.passkeys, { cred: 'c3', label: 'Mac', at: 3 }] } } as Partial<Props>);
      fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0]);
      expect(screen.getByText('Then only your other passkeys unlock this wallet, so Remove asks for one of them first: it must still work.')).toBeTruthy();
    });
  });

  it('the only way in (no PIN, one passkey) can\'t be removed', () => {
    settings({ vaultInfo: PASSKEY_ONLY } as Partial<Props>);
    expect(screen.getByText(/only way to unlock this wallet here/)).toBeTruthy();
    expect(screen.getByText(/^Unlock with /).textContent).not.toMatch(/PIN/); // it has none
    expect((screen.getByRole('button', { name: 'Remove' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('a wallet with only a passkey: the passkey confirms adding another, with no PIN to fall back on', async () => {
    const props = settings({ vaultInfo: PASSKEY_ONLY } as Partial<Props>);
    fireEvent.click(screen.getByRole('button', { name: 'Add a passkey' }));
    expect(screen.queryByText('Use the PIN instead')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Use passkey/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Create passkey/ }));
    await added('The lock screen asks for a passkey first.');
    expect(props.addPasskey).toHaveBeenCalledWith(PASSKEY_CHECK);
  });

  it('a browser that can\'t use passkeys: says so, nothing to add', () => {
    settings({ passkeysHere: false, vaultInfo: { ...INFO, passkeys: [] } } as Partial<Props>);
    expect(screen.getByText(/This browser can’t use passkeys/)).toBeTruthy();
    const add = screen.getByRole('button', { name: 'Add a passkey' }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    expect(add).toHaveAccessibleDescription(/This browser can’t use passkeys\. Open Cold Wallet in your device’s browser/); // why, read with the button
  });
});

describe('Settings: the passkey entry', () => {
  function security(over: Record<string, unknown>) {
    const base: Record<string, unknown> = {
      userDataHolder: { pinCodeEncrypted: true, encryptedData: 'cw3.x', demo: false },
      userData: { id: 'u', assets: [], settings: {} },
      integrationSwitches: { connecting: () => false, refused: () => null, turn: vi.fn(), forgetRefusal: vi.fn() }, browserWallets: [], walletsSearched: true,
      vaultInfo: INFO, passkeysHere: true, isDemoMode: false,
      refresh: { store: idleStore },
      // (what the views opened from it use: Settings gives them its props as they are, with where it is)
      verifyPin: vi.fn(async () => null),
      verifyPasskey: vi.fn(async () => PASSKEY_CHECK),
      verifyPassPhrase: vi.fn(async () => null),
      setWalletPin: vi.fn(async () => undefined),
      makeBackup: () => new Promise(() => undefined), // the token itself isn't looked at here
      ...over,
    };
    const props = new Proxy(base, {
      get: (t, k: string) => (k in t ? t[k] : /^(set|load|toggle|revert|handle)/.test(k) ? vi.fn() : undefined),
    }) as unknown as Props;
    const onClose = vi.fn();
    const view = render(<SettingsDialog props={props} onClose={onClose} />);
    // the same Settings with some props changed (e.g. the wallet once a PIN is saved)
    reshow = (next) => { Object.assign(base, next); view.rerender(<SettingsDialog props={props} onClose={onClose} />); };
    return props;
  }
  let reshow: (next: Record<string, unknown>) => void = () => undefined;
  const entry = () => screen.getByRole('button', { name: /^Passkey/ }) as HTMLButtonElement;
  /** Change PIN (Set a PIN, for a wallet without one) from Settings, as it is gone through: the wallet confirmed with its
   *  passkey (where it is locked), the new PIN twice; then back in Settings. */
  async function savePin(pin = '4321') {
    fireEvent.click(screen.getByRole('button', { name: /^(Change PIN|Set a PIN)/ }));
    const passkey = screen.queryByRole('button', { name: /Use passkey/ });
    if (passkey) {
      fireEvent.click(passkey);
      await screen.findByText(/Step 2 of 3/);
    }
    typePin(pin);
    typePin(pin);
    await screen.findByRole('dialog', { name: 'Settings' });
  }
  /** INFO before it had a PIN: the passkey and the pass-phrase */
  const NO_PIN: V3Info = { ...INFO, pin: null };

  it('after a PIN change, with a pass-phrase: backups from before it, if any, still ask for the old PIN', async () => {
    security({ vaultInfo: { ...INFO, phraseSetAt: Date.UTC(2026, 10, 12, 12) } }); // noon: the same day everywhere
    expect(screen.queryByRole('status')).toBeNull();
    await savePin();
    const note = screen.getByRole('status').textContent ?? '';
    expect(note).toMatch(/PIN changed\. Backups exported before the pass-phrase was set \(12 Nov 2026\), if you have any, still open only with the PIN the wallet had then\. Newer ones open with the pass-phrase\./);
    expect(screen.queryByRole('button', { name: 'Export a new backup' })).toBeNull(); // new ones open with the pass-phrase as before
  });

  it('after a first PIN in a wallet with no passkey (an old one, the demo): it locks with it now', async () => {
    // a wallet locked with nothing yet: the PIN is set without confirming anything
    security({ vaultInfo: null, userDataHolder: { pinCodeEncrypted: false, encryptedData: 'x', demo: false } });
    await savePin();
    // the wallet, saved with it
    reshow({ vaultInfo: { ...INFO, hasPassPhrase: false, phraseSetAt: null, phraseKind: null, pin: 'pin', passkeys: [] }, userDataHolder: { pinCodeEncrypted: true, encryptedData: 'cw3.x', demo: false } });
    expect(screen.getByRole('status').textContent).toBe('PIN set. The wallet now locks with it.');
    expect(screen.queryByRole('button', { name: 'Export a backup' })).toBeNull();
  });

  it('the PIN note is at the bottom: it is scrolled into view (Settings opens at the top)', async () => {
    const seen = vi.fn();
    const before = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) { seen(this.textContent); } as typeof before;
    try {
      security({ vaultInfo: NO_PIN });
      await savePin();
      reshow({ vaultInfo: INFO }); // the wallet, saved with it
      expect(seen).toHaveBeenCalledWith(expect.stringMatching(/^PIN set\./));
      // once: not again on coming Back from Import (the main view mounts anew)
      fireEvent.click(screen.getByRole('button', { name: /^Import/ }));
      expect(screen.queryByText(/^PIN set\./)).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Back' }));
      expect(screen.getByText(/^PIN set\./)).toBeTruthy();
      expect(seen).toHaveBeenCalledTimes(1);
      // the PIN changed again: once more
      await savePin('5678');
      expect(seen).toHaveBeenCalledTimes(2);
      expect(seen).toHaveBeenLastCalledWith(expect.stringMatching(/^PIN changed\./));
    } finally {
      Element.prototype.scrollIntoView = before;
    }
  });

  it('after a first PIN, with a passkey and no pass-phrase: says what it adds, and offers a backup', async () => {
    security({ vaultInfo: PASSKEY_ONLY });
    await savePin();
    reshow({ vaultInfo: { ...PASSKEY_ONLY, pin: 'pin' } }); // the wallet, saved with it
    expect(screen.getByRole('status').textContent).toMatch(/^PIN set\. The lock screen asks for your passkey first; the PIN works too\. Backups can be made now: they open with this PIN\. Export a backup$/);
    fireEvent.click(screen.getByRole('button', { name: 'Export a backup' }));
    expect(screen.getByText('Export backup')).toBeTruthy(); // Export, with the token (the PIN opens it)
    expect(screen.getByText('Copy token')).toBeTruthy();
  });

  it('after a first PIN with a pass-phrase: no word of backups (they open with the pass-phrase)', async () => {
    security({ vaultInfo: NO_PIN });
    await savePin();
    reshow({ vaultInfo: INFO }); // the wallet, saved with it
    expect(screen.getByRole('status').textContent).toBe('PIN set. The lock screen asks for your passkey first; the PIN works too.');
  });

  it('after a PIN change, without a pass-phrase: backups made earlier, if any, ask for the old PIN', async () => {
    security({ vaultInfo: { ...INFO, hasPassPhrase: false, phraseSetAt: null, phraseKind: null, pin: 'pin' } });
    await savePin();
    expect(screen.getByRole('status').textContent).toMatch(/PIN changed\. Backup tokens exported earlier, if you have any, still open only with the PIN the wallet had when they were made\./);
    expect(screen.getByRole('button', { name: 'Export a new backup' })).toBeTruthy();
  });

  it('opens the passkeys and counts them', () => {
    security({});
    expect(entry().textContent).toMatch(/1 passkey/);
    fireEvent.click(entry());
    expect(screen.getByRole('button', { name: 'Add a passkey' })).toBeTruthy(); // Passkeys, in place of Settings
    expect(screen.getByText('iPhone')).toBeTruthy();
  });

  it('a wallet with only a passkey: "Set a PIN", and a note that the passkey alone opens it', () => {
    security({ vaultInfo: PASSKEY_ONLY });
    expect(screen.getByRole('button', { name: /Set a PIN/ })).toBeTruthy();
    expect(screen.getByText(/Only your passkey unlocks this wallet: if it is lost, so is the wallet/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Set a pass-phrase' }));
    expect(screen.getByText(/A pass-phrase makes backups possible/)).toBeTruthy(); // Pass-phrase, in place of Settings
    expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull();
  });

  it('a PIN and a passkey but no pass-phrase: no note (Export says what its PIN backup is worth)', () => {
    security({ vaultInfo: { ...PASSKEY_ONLY, pin: 'pin' } });
    expect(screen.getByRole('button', { name: /Change PIN/ })).toBeTruthy();
    expect(screen.queryByText(/No backup of this wallet/)).toBeNull();
    expect(screen.queryByText(/Only your passkey/)).toBeNull();
  });

  it('two passkeys, no PIN, no pass-phrase: a note that no backup can be made yet', () => {
    security({ vaultInfo: { ...PASSKEY_ONLY, passkeys: [...PASSKEY_ONLY.passkeys, { cred: 'c2', label: 'Key', at: 2 }] } });
    expect(screen.getByText(/No backup of this wallet can be made yet, and only your passkeys unlock it/)).toBeTruthy();
  });

  it('a wallet with a pass-phrase: no such note', () => {
    security({});
    expect(screen.queryByText(/No backup of this wallet/)).toBeNull();
    expect(screen.queryByText(/Only your passkey/)).toBeNull();
  });

  it('is off in the demo', () => {
    security({ isDemoMode: true, vaultInfo: null, userDataHolder: { pinCodeEncrypted: false, encryptedData: 'x', demo: true } });
    expect(entry().disabled).toBe(true);
    expect(entry().textContent).toMatch(/Not in the demo/);
  });
});

describe('Change PIN with a passkey', () => {
  function changePin(over: Record<string, unknown> = {}) {
    const props = {
      userDataHolder: { pinCodeEncrypted: true, encryptedData: 'cw3.x', demo: false },
      vaultInfo: INFO, passkeysHere: true,
      verifyPin: vi.fn(async () => null),
      verifyPasskey: vi.fn(async () => PASSKEY_CHECK),
      verifyPassPhrase: vi.fn(async () => null),
      setWalletPin: vi.fn(async () => undefined),
      setPinCodeSettingsRequested: vi.fn(), setPinChanged: vi.fn(),
      ...over,
    } as unknown as SettingsProps;
    render(<ChangePin props={props} />);
    return props;
  }

  it('the passkey first, in place of the current PIN', async () => {
    const props = changePin();
    expect(screen.getByRole('dialog', { name: 'Change PIN' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Use passkey/ }));
    await waitFor(() => expect(screen.getByText(/Step 2 of 3/)).toBeTruthy());
    typePin('4321');
    typePin('4321');
    await waitFor(() => expect(props.setWalletPin).toHaveBeenCalledWith('4321', PASSKEY_CHECK));
    await waitFor(() => expect(props.setPinCodeSettingsRequested).toHaveBeenCalledWith(false));
    expect(props.setPinChanged).toHaveBeenCalledWith('changed'); // backups from before the pass-phrase, if any, ask for the old PIN
  });

  it('without a pass-phrase, its backups open with the PIN: Settings then says the old PIN opens them', async () => {
    const props = changePin({ vaultInfo: { ...INFO, hasPassPhrase: false, phraseSetAt: null, phraseKind: null, pin: 'pin' } });
    fireEvent.click(screen.getByRole('button', { name: /Use passkey/ }));
    await screen.findByText(/Step 2 of 3/);
    typePin('4321');
    typePin('4321');
    await waitFor(() => expect(props.setPinChanged).toHaveBeenCalledWith('changed'));
  });

  it('a wallet with only a passkey, where this browser can\'t use passkeys now: says so, no keypad (it has no PIN)', () => {
    const props = changePin({ vaultInfo: PASSKEY_ONLY, passkeysHere: false });
    expect(screen.getByText(/This wallet is confirmed with its passkey, and this browser says it can’t use passkeys right now\. Reload the page and try again\./)).toBeTruthy();
    expect(screen.queryByText(/Step 1 of 3/)).toBeNull(); // a dead end: no step
    expect(screen.queryByText('Enter your current PIN.')).toBeNull();
    expect(screen.queryByRole('button', { name: /Use passkey/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(props.setPinCodeSettingsRequested).toHaveBeenCalledWith(false);
    expect(props.verifyPin).not.toHaveBeenCalled();
  });

  it('a wallet with only a passkey sets its first PIN, confirmed with the passkey', async () => {
    const props = changePin({ vaultInfo: PASSKEY_ONLY });
    expect(screen.getByRole('dialog', { name: 'Set a PIN' })).toBeTruthy();
    expect(screen.queryByText('Use the PIN instead')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Use passkey/ }));
    await screen.findByText(/Step 2 of 3/);
    expect(screen.getByText(/your passkey still unlocks the wallet/)).toBeTruthy();
    typePin('4321');
    typePin('4321');
    await waitFor(() => expect(props.setWalletPin).toHaveBeenCalledWith('4321', PASSKEY_CHECK));
    await waitFor(() => expect(props.setPinChanged).toHaveBeenCalledWith('set')); // Settings says what it adds
  });
});

describe('confirming the wallet', () => {
  it('says what it is for on the passkey, the PIN and the pass-phrase', () => {
    const props = {
      userDataHolder: { pinCodeEncrypted: true, encryptedData: 'cw3.x', demo: false },
      vaultInfo: INFO, passkeysHere: true,
      verifyPin: vi.fn(), verifyPasskey: vi.fn(), verifyPassPhrase: vi.fn(),
    } as unknown as Props;
    render(<ConfirmWallet props={props} title="Show saved keys" purpose="to show the Binance keys" onBack={vi.fn()} onChecked={vi.fn()} />);
    expect(screen.getByText(/Confirm with a passkey of this wallet to show the Binance keys/)).toBeTruthy();
    fireEvent.click(screen.getByText('Use the PIN instead'));
    expect(screen.getByText('Enter your PIN to show the Binance keys.')).toBeTruthy();
    fireEvent.click(screen.getByText('Use your pass-phrase instead'));
    expect(screen.getByText('Enter your pass-phrase to show the Binance keys.')).toBeTruthy();
  });

  it('a browser that failed in a way of its own: says so, with the name the browser gave it', async () => {
    const props = {
      userDataHolder: { pinCodeEncrypted: true, encryptedData: 'cw3.x', demo: false },
      vaultInfo: INFO, passkeysHere: true,
      verifyPin: vi.fn(), verifyPasskey: vi.fn(async () => { throw browserError('NotReadableError'); }), verifyPassPhrase: vi.fn(),
    } as unknown as Props;
    render(<ConfirmWallet props={props} title="Show saved keys" purpose="to show the Binance keys" onBack={vi.fn()} onChecked={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Use passkey/ }));
    await waitFor(() => expect(status()).toMatch(/This browser couldn't use a passkey\. Nothing was changed\. Try again, or use the PIN\. \(NotReadableError\)/));
  });
});
