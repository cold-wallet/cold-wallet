import {
  createPasskey, deviceLabel, passkeysSupported, passkeySecret, PasskeyCancelledError, PasskeyExistsError, PasskeyNeedsUseError,
  PasskeyPrfUnsupportedError, PasskeyUnavailableError, secretOfPendingPasskey,
} from './passkey';
import { installFakePasskeys, type FakePasskeys } from './fakePasskeys';

let fake: FakePasskeys;
afterEach(() => fake?.uninstall());

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

describe('passkey', () => {
  it('makes a passkey that asks for the user (Face ID, a PIN) and gives the same secret each time it is used', async () => {
    fake = installFakePasskeys();
    expect(await passkeysSupported()).toBe(true);
    const made = await createPasskey({ walletId: 'abc+/def==' });
    expect(made.prf).toHaveLength(32);
    const opts = fake.lastCreate!.publicKey!;
    expect(opts.authenticatorSelection?.userVerification).toBe('required');
    expect(opts.user.name).toBe('Cold Wallet abcdef');
    const again = await passkeySecret([{ cred: made.cred, salt: made.salt }]);
    expect(again.cred).toBe(made.cred);
    expect(same(again.prf, made.prf)).toBe(true);
    expect(fake.lastGet!.publicKey!.userVerification).toBe('required');
  });

  it('a browser that gives the secret only on use: asked for at once after making the passkey', async () => {
    fake = installFakePasskeys();
    fake.next = 'prf-on-use-only';
    const made = await createPasskey({ walletId: 'w' });
    expect(fake.lastGet).toBeTruthy();
    expect(same((await passkeySecret([{ cred: made.cred, salt: made.salt }])).prf, made.prf)).toBe(true);
  });

  it('where the browser wants another click to use the new passkey: says which, and keeps it', async () => {
    fake = installFakePasskeys();
    fake.next = 'prf-on-use-only';
    fake.queue = ['cancel'];
    const error = await createPasskey({ walletId: 'w' }).catch((e) => e);
    expect(error).toBeInstanceOf(PasskeyNeedsUseError);
    const { pending } = error as PasskeyNeedsUseError;
    expect(fake.passkeys.has(pending.cred)).toBe(true);
    expect(fake.forgotten).toEqual([]);
    const made = await secretOfPendingPasskey(pending);
    expect(made.cred).toBe(pending.cred);
    expect(same((await passkeySecret([pending])).prf, made.prf)).toBe(true);
  });

  it('a passkey that can\'t give the secret is let go, and said so', async () => {
    fake = installFakePasskeys();
    fake.next = 'no-prf';
    await expect(createPasskey({ walletId: 'w' })).rejects.toBeInstanceOf(PasskeyPrfUnsupportedError);
    expect(fake.forgotten).toHaveLength(1);
    expect(fake.passkeys.has(fake.forgotten[0])).toBe(true);
  });

  it('a cancelled prompt, a passkey already there, and no secret on use are told apart', async () => {
    fake = installFakePasskeys();
    fake.next = 'cancel';
    await expect(createPasskey({ walletId: 'w' })).rejects.toBeInstanceOf(PasskeyCancelledError);
    const made = await createPasskey({ walletId: 'w' });
    await expect(createPasskey({ walletId: 'w', exclude: [made.cred] })).rejects.toBeInstanceOf(PasskeyExistsError);
    fake.next = 'cancel';
    await expect(passkeySecret([{ cred: made.cred, salt: made.salt }])).rejects.toBeInstanceOf(PasskeyCancelledError);
    fake.next = 'no-prf';
    await expect(passkeySecret([{ cred: made.cred, salt: made.salt }])).rejects.toBeInstanceOf(PasskeyPrfUnsupportedError);
    // a passkey not on this device
    await expect(passkeySecret([{ cred: 'AAAA', salt: made.salt }])).rejects.toBeInstanceOf(PasskeyCancelledError);
  });

  it('with several passkeys, asks each for its own salt and says which one answered', async () => {
    fake = installFakePasskeys();
    const a = await createPasskey({ walletId: 'w' });
    const b = await createPasskey({ walletId: 'w' });
    fake.pick = b.cred;
    const got = await passkeySecret([{ cred: a.cred, salt: a.salt }, { cred: b.cred, salt: b.salt }]);
    expect(got.cred).toBe(b.cred);
    expect(same(got.prf, b.prf)).toBe(true);
    expect(Object.keys(fake.lastGet!.publicKey!.extensions!.prf!.evalByCredential!)).toEqual([a.cred, b.cred]);
  });

  it('not offered without WebAuthn, outside https, in MetaMask\'s browser, or where the browser says it lacks PRF', async () => {
    fake = installFakePasskeys({ secureContext: false });
    expect(await passkeysSupported()).toBe(false);
    await expect(createPasskey({ walletId: 'w' })).rejects.toBeInstanceOf(PasskeyUnavailableError);
    fake = installFakePasskeys({ userAgent: 'Mozilla/5.0 (iPhone) AppleWebKit Mobile MetaMaskMobile' });
    expect(await passkeysSupported()).toBe(false);
    fake = installFakePasskeys({ prfCapability: false });
    expect(await passkeysSupported()).toBe(false);
    fake = installFakePasskeys({ prfCapability: true });
    expect(await passkeysSupported()).toBe(true);
  });

  it('names the device a passkey was added on', () => {
    expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe('iPhone');
    expect(deviceLabel('Mozilla/5.0 (Linux; Android 15)')).toBe('Android');
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('Windows');
    expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('Mac');
    expect(deviceLabel('curl')).toBe('Passkey');
  });
});
