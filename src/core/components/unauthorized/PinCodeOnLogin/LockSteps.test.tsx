// The lock screen's steps where nothing else looks: a passkey that becomes usable while a PIN is typed, a PIN
// this browser can no longer use, a passkey that no longer fits or that this browser can't use, and Back on the
// pass-phrase.
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import PinCodeOnLogin from '.';
import { PasskeyPrfUnsupportedError } from '../../../services/passkey';
import { DeviceKeyMissingError } from '../../../services/KeyVault';
import type { UnlockOptions } from '../../../services/storedWallet';

const ALL: UnlockOptions = { methods: ['passkey', 'pin', 'passphrase'], deviceKeyMissing: false, hasPin: true, phraseSetAt: 1, phraseKind: 'own' };
const NO_PASSKEY: UnlockOptions = { ...ALL, methods: ['pin', 'passphrase'] };

function propsWith(over: Record<string, unknown> = {}) {
  return {
    unlock: vi.fn(async (pin: string) => pin === '2580'),
    startOver: vi.fn(),
    unlockOptions: ALL,
    checkPassPhrase: vi.fn(async (phrase: string) => (phrase === 'right words' ? { proof: {} } : null)),
    unlockWithPassPhrase: vi.fn(async () => true),
    checkPasskey: vi.fn(async () => ({ proof: {}, newPinNeeded: false })),
    unlockWithPasskey: vi.fn(async () => true),
    ...over,
  };
}
const shown = (p: Record<string, unknown>) => render(<PinCodeOnLogin props={p as never} />);
const status = () => screen.getAllByRole('status').map((s) => s.textContent).join(' ');
const typePin = (pin: string) => {
  pin.split('').forEach((d) => fireEvent.keyDown(window, { key: d }));
  fireEvent.keyDown(window, { key: 'Enter' });
};

describe('the lock screen', () => {
  it('a passkey that becomes usable while a PIN is being typed leaves the PIN where it is', async () => {
    const p = propsWith({ unlockOptions: NO_PASSKEY });
    const view = shown(p);
    fireEvent.keyDown(window, { key: '2' });
    view.rerender(<PinCodeOnLogin props={{ ...p, unlockOptions: ALL } as never} />);
    expect(screen.queryByRole('button', { name: /Use passkey/ })).toBeNull();
    expect(screen.getAllByRole('dialog', { name: 'Enter PIN' }).length).toBeGreaterThan(0);
  });

  it('a PIN this browser can no longer use: the pass-phrase, saying why', async () => {
    const p = propsWith({ unlockOptions: NO_PASSKEY, unlock: vi.fn(async () => { throw new DeviceKeyMissingError(); }) });
    shown(p);
    typePin('2580');
    await screen.findByRole('dialog', { name: 'Enter pass-phrase' });
    expect(screen.getByText(/This browser no longer has the key that lets your PIN open this wallet, for example because/)).toBeTruthy();
  });

  it('a passkey that no longer fits (the wallet changed in another tab) says so', async () => {
    shown(propsWith({ unlockWithPasskey: vi.fn(async () => false) }));
    fireEvent.click(screen.getByRole('button', { name: /Use passkey/ }));
    await screen.findByText('The wallet was changed in another tab. Try again.');
  });

  it('a passkey this browser can\'t unlock with: says so, and offers the PIN', async () => {
    shown(propsWith({ checkPasskey: vi.fn(async () => { throw new PasskeyPrfUnsupportedError(); }) }));
    fireEvent.click(screen.getByRole('button', { name: /Use passkey/ }));
    await screen.findByText(/can't unlock the wallet in this browser/);
    expect(status()).toContain("This passkey can't unlock the wallet in this browser. Use the PIN.");
  });

  it('a wallet without a PIN whose passkey turns out unusable here: the pass-phrase, saying so', async () => {
    const options: UnlockOptions = { ...ALL, methods: ['passkey', 'passphrase'], hasPin: false };
    const p = propsWith({ unlockOptions: options });
    const view = shown(p);
    await screen.findByRole('dialog', { name: 'Unlock with a passkey' });
    view.rerender(<PinCodeOnLogin props={{ ...p, unlockOptions: { ...options, methods: ['passphrase'] } } as never} />);
    await screen.findByRole('dialog', { name: 'Enter pass-phrase' });
    expect(screen.getByText(/This browser can't use the wallet's passkey/)).toBeTruthy();
  });

  it('Back on the pass-phrase goes to the PIN it was opened from, not to the passkey', async () => {
    shown(propsWith());
    fireEvent.click(screen.getByText('Use the PIN instead'));
    fireEvent.click(screen.getByText('Forgot PIN? Use your pass-phrase'));
    await screen.findByRole('dialog', { name: 'Enter pass-phrase' });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getAllByRole('dialog', { name: 'Enter PIN' }).length).toBeGreaterThan(0);
  });
});
