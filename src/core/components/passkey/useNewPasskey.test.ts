import { act, renderHook } from '@testing-library/react';
import useNewPasskey from './useNewPasskey';
import { installFakePasskeys, type FakePasskeys } from '../../services/fakePasskeys';
import { PasskeyNeedsUseError, type PasskeyCandidate } from '../../services/passkey';

describe('useNewPasskey', () => {
  let fake: FakePasskeys;
  beforeEach(() => { fake = installFakePasskeys(); });
  afterEach(() => fake.uninstall());

  const pending: PasskeyCandidate = { cred: 'new-cred', salt: new Uint8Array(32) };

  it('a passkey that needs one more use is kept for it, and let go when the card leaves', async () => {
    const hook = renderHook(() => useNewPasskey(async () => { throw new PasskeyNeedsUseError(pending); }, { fallback: 'go back' }));
    await act(async () => { hook.result.current.go(); });
    expect(hook.result.current.needsUse).toBe(true);
    expect(fake.forgotten).toEqual([]);
    hook.unmount();
    expect(fake.forgotten).toEqual(['new-cred']);
  });

  it('the card gone while the passkey was being made: the one that needs another use is let go', async () => {
    let fail: () => void = () => undefined;
    const make = () => new Promise<void>((_, reject) => { fail = () => reject(new PasskeyNeedsUseError(pending)); });
    const hook = renderHook(() => useNewPasskey(make, { fallback: 'go back' }));
    act(() => { hook.result.current.go(); });
    hook.unmount(); // e.g. the wallet locked while the browser's prompt was open
    await act(async () => { fail(); await Promise.resolve(); });
    expect(fake.forgotten).toEqual(['new-cred']);
  });
});
