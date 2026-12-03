import {
  createPasskey, deviceLabel, passkeysSupported, passkeySecret, PasskeyCancelledError, PasskeyExistsError, PasskeyNeedsUseError,
  PasskeyPrfUnsupportedError, PasskeyUnavailableError, forgetPasskey, newPasskeySalt, notOnThisDevice, onPasskeyPrompt, passkeyLabel, passkeyOnThisDevice, passkeyPromptOpen, passkeysKeptHere, secretOfPendingPasskey,
} from './passkey';
import { installFakePasskeys, type FakePasskeys } from './fakePasskeys';

let fake: FakePasskeys;
afterEach(() => fake?.uninstall());

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

describe('passkey', () => {
  it('asks for a passkey as the app opens only where this device keeps it itself (not a phone or a key)', async () => {
    fake = installFakePasskeys();
    const pkc = fake.env.publicKeyCredential as Record<string, unknown>;
    pkc.isUserVerifyingPlatformAuthenticatorAvailable = async function (this: unknown) { return this === pkc; };
    const salt = newPasskeySalt();
    const mine = await createPasskey({ salt }); // the browser says: this device
    expect(await passkeyOnThisDevice([mine.cred])).toBe(true); // asked with the browser's own object
    expect(await passkeyOnThisDevice(['someone-else'])).toBe(false);
    fake.attachment = 'cross-platform';
    const phone = await createPasskey({ salt }); // on a phone, through a QR code
    expect(await passkeyOnThisDevice([phone.cred])).toBe(false);
    expect(await passkeyOnThisDevice([phone.cred, mine.cred])).toBe(true);
    expect(passkeysKeptHere([phone.cred, mine.cred, 'someone-else'])).toEqual([mine.cred]); // which, for the list
    fake.attachment = null; // not said: what was noted stays
    await passkeySecret([{ cred: mine.cred, salt }]);
    expect(await passkeyOnThisDevice([mine.cred])).toBe(true);
    fake.attachment = 'platform'; // a synced one used here: noted from then on
    fake.pick = phone.cred;
    await passkeySecret([{ cred: phone.cred, salt }]);
    expect(await passkeyOnThisDevice([phone.cred])).toBe(true);
    fake.attachment = 'cross-platform'; // gone from this device, used from a phone: no longer
    await passkeySecret([{ cred: phone.cred, salt }]);
    expect(await passkeyOnThisDevice([phone.cred])).toBe(false);
    forgetPasskey(mine.cred);
    expect(await passkeyOnThisDevice([mine.cred])).toBe(false);
    expect(fake.storage.size).toBe(0);
  });

  it('one made on a security key or a phone is named for that, not for this device', async () => {
    fake = installFakePasskeys();
    const here = await createPasskey({ salt: newPasskeySalt() });
    expect(here.elsewhere).toBe(false);
    expect(passkeyLabel(here)).toBe('Mac');
    fake.attachment = 'cross-platform';
    const key = await createPasskey({ salt: newPasskeySalt() });
    expect(key.elsewhere).toBe(true);
    expect(passkeyLabel(key)).toBe('Security key or phone');
    fake.attachment = null; // not said: this device's name
    expect(passkeyLabel(await createPasskey({ salt: newPasskeySalt() }))).toBe('Mac');
  });

  it('a passkey that gives no secret here is not noted; a cancelled one asked for by itself is let go quietly', async () => {
    fake = installFakePasskeys();
    (fake.env.publicKeyCredential as Record<string, unknown>).isUserVerifyingPlatformAuthenticatorAvailable = async () => true;
    const salt = newPasskeySalt();
    fake.attachment = 'cross-platform';
    const synced = await createPasskey({ salt }); // made elsewhere, synced here later
    fake.attachment = 'platform';
    fake.next = 'no-prf';
    await expect(passkeySecret([{ cred: synced.cred, salt }])).rejects.toBeInstanceOf(PasskeyPrfUnsupportedError);
    expect(await passkeyOnThisDevice([synced.cred])).toBe(false);
    const mine = await createPasskey({ salt });
    expect(await passkeyOnThisDevice([mine.cred])).toBe(true);
    notOnThisDevice([mine.cred, 'other']);
    expect(await passkeyOnThisDevice([mine.cred])).toBe(false);
    expect(fake.forgotten).toEqual([]); // the password manager keeps it
    fake.pick = mine.cred;
    await passkeySecret([{ cred: mine.cred, salt }]); // used here again: noted again
    expect(await passkeyOnThisDevice([mine.cred])).toBe(true);
  });

  it('not without the browser saying it can confirm one itself, nor in an in-app browser', async () => {
    fake = installFakePasskeys();
    const { cred } = await createPasskey({ salt: newPasskeySalt() });
    expect(await passkeyOnThisDevice([cred])).toBe(false); // can't be told
    const pkc = fake.env.publicKeyCredential as Record<string, unknown>;
    pkc.isUserVerifyingPlatformAuthenticatorAvailable = async () => false;
    expect(await passkeyOnThisDevice([cred])).toBe(false);
    pkc.isUserVerifyingPlatformAuthenticatorAvailable = async () => { throw new Error('nope'); };
    expect(await passkeyOnThisDevice([cred])).toBe(false);
    fake.storage.set('passkeysOnDevice', '{not json');
    pkc.isUserVerifyingPlatformAuthenticatorAvailable = async () => true;
    expect(await passkeyOnThisDevice([cred])).toBe(false);
    const noted = JSON.stringify([cred]);
    fake.uninstall();
    fake = installFakePasskeys({ userAgent: 'Mozilla/5.0 (iPhone) MetaMaskMobile' });
    fake.storage.set('passkeysOnDevice', noted);
    (fake.env.publicKeyCredential as Record<string, unknown>).isUserVerifyingPlatformAuthenticatorAvailable = async () => true;
    expect(await passkeyOnThisDevice([cred])).toBe(false); // no passkeys in an in-app browser
  });

  it('makes a passkey that asks for the user (Face ID, a PIN) and gives the same secret each time it is used', async () => {
    fake = installFakePasskeys();
    expect(await passkeysSupported()).toBe(true);
    const made = await createPasskey({ salt: newPasskeySalt() });
    expect(made.prf).toHaveLength(32);
    const opts = fake.lastCreate!.publicKey!;
    expect(opts.authenticatorSelection?.userVerification).toBe('required');
    expect(opts.user.name).toMatch(/^Cold Wallet · \d{1,2} [A-Z][a-z]{2,3} \d{4}$/); // nothing of the wallet in it
    const again = await passkeySecret([{ cred: made.cred, salt: made.salt }]);
    expect(again.cred).toBe(made.cred);
    expect(same(again.prf, made.prf)).toBe(true);
    expect(fake.lastGet!.publicKey!.userVerification).toBe('required');
  });

  it('a browser that gives the secret only on use: asked for at once after making the passkey', async () => {
    fake = installFakePasskeys();
    fake.next = 'prf-on-use-only';
    const made = await createPasskey({ salt: newPasskeySalt() });
    expect(fake.lastGet).toBeTruthy();
    expect(same((await passkeySecret([{ cred: made.cred, salt: made.salt }])).prf, made.prf)).toBe(true);
  });

  it('where the browser wants another click to use the new passkey: says which, and keeps it', async () => {
    fake = installFakePasskeys();
    fake.next = 'prf-on-use-only';
    fake.queue = ['cancel'];
    const error = await createPasskey({ salt: newPasskeySalt() }).catch((e) => e);
    expect(error).toBeInstanceOf(PasskeyNeedsUseError);
    const { pending } = error as PasskeyNeedsUseError;
    expect(fake.passkeys.has(pending.cred)).toBe(true);
    expect(fake.forgotten).toEqual([]);
    const made = await secretOfPendingPasskey(pending);
    expect(made.cred).toBe(pending.cred);
    expect(same((await passkeySecret([pending])).prf, made.prf)).toBe(true);
  });

  it('one on a key or a phone whose secret comes only on use: still named for where it is', async () => {
    fake = installFakePasskeys();
    fake.attachment = 'cross-platform';
    fake.next = 'prf-on-use-only';
    fake.queue = ['cancel'];
    const { pending } = (await createPasskey({ salt: newPasskeySalt() }).catch((e) => e)) as PasskeyNeedsUseError;
    const made = await secretOfPendingPasskey(pending); // the later click: the browser says where again
    expect(passkeyLabel(made)).toBe('Security key or phone');
  });

  it('a passkey that can\'t give the secret is let go, and said so', async () => {
    fake = installFakePasskeys();
    fake.next = 'no-prf';
    await expect(createPasskey({ salt: newPasskeySalt() })).rejects.toBeInstanceOf(PasskeyPrfUnsupportedError);
    expect(fake.forgotten).toHaveLength(1);
    expect(fake.passkeys.has(fake.forgotten[0])).toBe(true);
  });

  it('tells when the browser is asking for one, and right before it does', async () => {
    fake = installFakePasskeys();
    const salt = newPasskeySalt();
    const { cred } = await createPasskey({ salt });
    const told = vi.fn(() => expect(passkeyPromptOpen()).toBe(true));
    const stop = onPasskeyPrompt(told);
    const asked = passkeySecret([{ cred, salt }]);
    expect(passkeyPromptOpen()).toBe(true);
    expect(told).toHaveBeenCalledTimes(1);
    await asked;
    expect(passkeyPromptOpen()).toBe(false);
    fake.next = 'cancel';
    await expect(passkeySecret([{ cred, salt }])).rejects.toBeInstanceOf(PasskeyCancelledError);
    expect(passkeyPromptOpen()).toBe(false);
    expect(told).toHaveBeenCalledTimes(2);
    stop();
    await passkeySecret([{ cred, salt }]);
    expect(told).toHaveBeenCalledTimes(2);
  });

  it('a cancelled prompt, a passkey already there, and no secret on use are told apart', async () => {
    fake = installFakePasskeys();
    fake.next = 'cancel';
    await expect(createPasskey({ salt: newPasskeySalt() })).rejects.toBeInstanceOf(PasskeyCancelledError);
    const made = await createPasskey({ salt: newPasskeySalt() });
    await expect(createPasskey({ salt: newPasskeySalt(), exclude: [made.cred] })).rejects.toBeInstanceOf(PasskeyExistsError);
    fake.next = 'cancel';
    await expect(passkeySecret([{ cred: made.cred, salt: made.salt }])).rejects.toBeInstanceOf(PasskeyCancelledError);
    fake.next = 'no-prf';
    await expect(passkeySecret([{ cred: made.cred, salt: made.salt }])).rejects.toBeInstanceOf(PasskeyPrfUnsupportedError);
    // a passkey not on this device
    await expect(passkeySecret([{ cred: 'AAAA', salt: made.salt }])).rejects.toBeInstanceOf(PasskeyCancelledError);
  });

  it('a wallet\'s passkeys share one salt: asked for with `eval`, each giving its own secret', async () => {
    fake = installFakePasskeys();
    const salt = newPasskeySalt();
    const a = await createPasskey({ salt });
    const b = await createPasskey({ salt }); // another device or security key
    expect(same(a.prf, b.prf)).toBe(false);
    fake.pick = b.cred;
    const got = await passkeySecret([{ cred: a.cred, salt }, { cred: b.cred, salt }]);
    expect(got.cred).toBe(b.cred);
    expect(same(got.prf, b.prf)).toBe(true);
    const asked = fake.lastGet!.publicKey!.extensions!.prf!;
    expect(asked.evalByCredential).toBeUndefined();
    expect(asked.eval).toBeTruthy();
  });

  it('passkeys with salts of their own (added before they were shared): asks each for its own', async () => {
    fake = installFakePasskeys();
    const a = await createPasskey({ salt: newPasskeySalt() });
    const b = await createPasskey({ salt: newPasskeySalt() });
    fake.pick = b.cred;
    const got = await passkeySecret([{ cred: a.cred, salt: a.salt }, { cred: b.cred, salt: b.salt }]);
    expect(got.cred).toBe(b.cred);
    expect(same(got.prf, b.prf)).toBe(true);
    expect(Object.keys(fake.lastGet!.publicKey!.extensions!.prf!.evalByCredential!)).toEqual([a.cred, b.cred]);
  });

  it('a browser that fails in a way of its own: unavailable, with what the browser said', async () => {
    fake = installFakePasskeys();
    const said = (e: unknown) => (e instanceof PasskeyUnavailableError ? ((e as { cause?: { name?: string } }).cause?.name ?? 'nothing') : e);
    fake.next = 'broken';
    expect(await createPasskey({ salt: newPasskeySalt() }).catch(said)).toBe('NotReadableError');
    const a = await createPasskey({ salt: newPasskeySalt() });
    fake.next = 'broken';
    expect(await passkeySecret([a]).catch(said)).toBe('NotReadableError');
  });

  it('not offered without WebAuthn, outside https, in MetaMask\'s browser, or where the browser says it lacks PRF', async () => {
    fake = installFakePasskeys({ secureContext: false });
    expect(await passkeysSupported()).toBe(false);
    await expect(createPasskey({ salt: newPasskeySalt() })).rejects.toBeInstanceOf(PasskeyUnavailableError);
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
    expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe('Mac');
    expect(deviceLabel('curl')).toBe('Passkey');
    // iPadOS Safari says it is a Mac; it has touch points
    expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe('iPad');
    expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe('Mac');
  });
});
