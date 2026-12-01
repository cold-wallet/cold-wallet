import {
  backupLockOf, createV3, createV3With, DeviceKeyMissingError, LastWayInError, pinStatusHere, isV3, openV3, openV3WithKeys, openV3WithPasskey, openV3WithProof, passkeyCandidates,
  portableV3, sealV3, v3Info, v3UnlockState, withNewPassPhrase, withNewPin, withoutPasskey, withPasskey, WrongPassPhraseError, WrongPasskeyError,
} from './KeyVault';
import { memoryDeviceKeyStore } from './DeviceKeyStore';
import { newPinKey, NewerFormatError, setKdfParamsForTests, WrongPinError } from './PinVault';

const PHRASE = 'tundra pebble outrun gravity sulfur lantern';
const envelopeOf = (sealed: string) => JSON.parse(atob(sealed.slice(4)));
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- tests reshape the stored JSON freely
const reseal = (sealed: string, change: (e: any) => void) => {
  const e = envelopeOf(sealed);
  change(e);
  return 'cw3.' + btoa(JSON.stringify(e));
};
const types = (sealed: string) => envelopeOf(sealed).wraps.map((w: { type: string }) => w.type);

async function wallet(store = memoryDeviceKeyStore(), data: unknown = { id: 'u1', n: 1 }) {
  const pinKey = await newPinKey('2580');
  const { sealed, keys } = await createV3(data, PHRASE, pinKey, store);
  return { sealed, keys, store };
}

describe('KeyVault', () => {
  it('opens with the PIN and with the pass-phrase, both giving the same data', async () => {
    const { sealed, store } = await wallet();
    expect(isV3(sealed)).toBe(true);
    expect(types(sealed)).toEqual(['passphrase', 'pin-device']);
    expect((await openV3(sealed, 'pin', '2580', store)).data).toEqual({ id: 'u1', n: 1 });
    expect((await openV3(sealed, 'passphrase', PHRASE, store)).data).toEqual({ id: 'u1', n: 1 });
  });

  it('accepts the pass-phrase typed with capitals, extra spaces or hyphens', async () => {
    const { sealed, store } = await wallet();
    const typed = '  Tundra  pebble-outrun\tgravity SULFUR lantern ';
    expect((await openV3(sealed, 'passphrase', typed, store)).data).toEqual({ id: 'u1', n: 1 });
  });

  it('tells a wrong PIN and a wrong pass-phrase apart', async () => {
    const { sealed, store } = await wallet();
    await expect(openV3(sealed, 'pin', '1111', store)).rejects.toBeInstanceOf(WrongPinError);
    await expect(openV3(sealed, 'passphrase', 'not it at all', store)).rejects.toBeInstanceOf(WrongPassPhraseError);
  });

  it('asks for the pass-phrase once this browser lost its device key, and says so before any key derivation', async () => {
    const { sealed, store } = await wallet();
    store.keys.clear();
    await expect(openV3(sealed, 'pin', '2580', store)).rejects.toBeInstanceOf(DeviceKeyMissingError);
    expect(await v3UnlockState(sealed, store)).toMatchObject({ methods: ['passphrase'], deviceKeyMissing: true });
  });

  it('treats a key store that can\'t be read as a browser problem, never as a wrong PIN', async () => {
    const { sealed, store } = await wallet();
    store.unavailable = true;
    const error = await openV3(sealed, 'pin', '2580', store).catch((e) => e);
    expect(error).not.toBeInstanceOf(WrongPinError);
    expect(error).not.toBeInstanceOf(DeviceKeyMissingError);
    // the PIN is still offered: its check then says what went wrong
    expect((await v3UnlockState(sealed, store)).methods).toEqual(['pin', 'passphrase']);
  });

  it('keeps a PIN wrap without the device layer where the browser can\'t keep a key', async () => {
    const store = memoryDeviceKeyStore();
    store.failCreate = true;
    const { sealed } = await wallet(store);
    expect(types(sealed)).toEqual(['passphrase', 'pin']);
    expect(v3Info(sealed)?.pin).toBe('pin');
    expect((await openV3(sealed, 'pin', '2580', store)).data).toEqual({ id: 'u1', n: 1 });
  });

  it('a new PIN or pass-phrase replaces one wrap and leaves the data as it is', async () => {
    const { sealed, store } = await wallet();
    const { proof } = await openV3(sealed, 'passphrase', PHRASE, store);
    const { sealed: newPin } = await withNewPin(sealed, proof, '9999', store);
    expect(envelopeOf(newPin).data).toEqual(envelopeOf(sealed).data);
    await expect(openV3(newPin, 'pin', '2580', store)).rejects.toBeInstanceOf(WrongPinError);
    expect((await openV3(newPin, 'pin', '9999', store)).data).toEqual({ id: 'u1', n: 1 });

    const pinProof = (await openV3(newPin, 'pin', '9999', store)).proof;
    const newPhrase = await withNewPassPhrase(newPin, pinProof, 'a completely different pass phrase', store);
    expect(envelopeOf(newPhrase).data).toEqual(envelopeOf(sealed).data);
    await expect(openV3(newPhrase, 'passphrase', PHRASE, store)).rejects.toBeInstanceOf(WrongPassPhraseError);
    expect((await openV3(newPhrase, 'passphrase', 'A completely different pass-phrase', store)).data).toEqual({ id: 'u1', n: 1 });
  });

  it('puts only the pass-phrase wrap into a backup; a backup made before a change keeps the old pass-phrase', async () => {
    const { sealed, store } = await wallet();
    const token = portableV3(sealed);
    expect(types(token)).toEqual(['passphrase']);
    await expect(openV3(token, 'pin', '2580', store)).rejects.toBeInstanceOf(WrongPinError);
    const { proof } = await openV3(sealed, 'pin', '2580', store);
    await withNewPassPhrase(sealed, proof, 'a completely different pass phrase', store);
    expect((await openV3(token, 'passphrase', PHRASE, store)).data).toEqual({ id: 'u1', n: 1 });
  });

  it('a backup gets a PIN for this browser after its pass-phrase opened it', async () => {
    const { sealed } = await wallet();
    const elsewhere = memoryDeviceKeyStore();
    const token = portableV3(sealed);
    const { proof } = await openV3(token, 'passphrase', PHRASE, elsewhere);
    const { sealed: restored } = await withNewPin(token, proof, '4444', elsewhere);
    expect(types(restored)).toEqual(['passphrase', 'pin-device']);
    expect((await openV3(restored, 'pin', '4444', elsewhere)).data).toEqual({ id: 'u1', n: 1 });
    expect((await openV3WithProof(restored, proof, elsewhere)).data).toEqual({ id: 'u1', n: 1 });
  });

  it('keeps wraps of types it doesn\'t know, never uses them, and leaves them out of backups', async () => {
    const { sealed, store } = await wallet();
    const later = reseal(sealed, (e) => e.wraps.push({ type: 'passkey', credentialId: 'x', iv: 'AAAA', ct: 'AAAA' }));
    expect((await v3UnlockState(later, store)).methods).toEqual(['pin', 'passphrase']);
    const { proof, keys } = await openV3(later, 'pin', '2580', store);
    expect(types(await withNewPassPhrase(later, proof, 'another long pass phrase', store))).toContain('passkey');
    expect(types(await sealV3({ id: 'u1', n: 2 }, keys, later))).toContain('passkey');
    expect(types(portableV3(later))).toEqual(['passphrase']);
  });

  it('saves with the wraps as stored now, and refuses to save over another wallet', async () => {
    const { sealed, keys, store } = await wallet();
    const { proof } = await openV3(sealed, 'pin', '2580', store);
    const { sealed: changedElsewhere } = await withNewPin(sealed, proof, '7777', store);
    const saved = await sealV3({ id: 'u1', n: 2 }, keys, changedElsewhere);
    expect((await openV3(saved, 'pin', '7777', store)).data).toEqual({ id: 'u1', n: 2 });
    expect(await openV3WithKeys(saved, keys)).toEqual({ id: 'u1', n: 2 });

    const other = await wallet(store);
    await expect(sealV3({}, keys, other.sealed)).rejects.toThrow();
    await expect(openV3WithKeys(other.sealed, keys)).rejects.toBeInstanceOf(WrongPinError);
  });

  it('refuses parts moved between roles or wallets', async () => {
    const { sealed, store } = await wallet();
    // the pass-phrase wrap relabelled as a PIN wrap
    const swapped = reseal(sealed, (e) => { e.wraps = [{ ...e.wraps[0], type: 'pin' }]; });
    await expect(openV3(swapped, 'pin', PHRASE, store)).rejects.toBeInstanceOf(WrongPinError);
    // another wallet's data under this wallet's wraps
    const other = await wallet(store, { id: 'u2' });
    const mixed = reseal(sealed, (e) => { e.data = envelopeOf(other.sealed).data; });
    await expect(openV3(mixed, 'passphrase', PHRASE, store)).rejects.toBeInstanceOf(WrongPassPhraseError);
  });

  it('calls damaged data wrong, and over-strong parameters a newer version', async () => {
    const { sealed, store } = await wallet();
    await expect(openV3('cw3.!!!', 'passphrase', PHRASE, store)).rejects.toBeInstanceOf(WrongPassPhraseError);
    const flipped = reseal(sealed, (e) => { e.data.ct = btoa('x'.repeat(40)); });
    await expect(openV3(flipped, 'pin', '2580', store)).rejects.toBeInstanceOf(WrongPinError);
    const strong = reseal(sealed, (e) => { e.wraps[0].kdf = { ...e.wraps[0].kdf, m: 1024 * 1024 }; });
    await expect(openV3(strong, 'passphrase', PHRASE, store)).rejects.toBeInstanceOf(NewerFormatError);
  });

  it('remakes a wrap made with weaker parameters, keeping when the pass-phrase was set', async () => {
    const today = { alg: 'argon2id' as const, m: 64, t: 1, p: 1 };
    try {
      setKdfParamsForTests({ ...today, m: 32 });
      const { sealed, store } = await wallet();
      setKdfParamsForTests(today);
      const kdfOf = (s: string, type: string) => envelopeOf(s).wraps.find((w: { type: string }) => w.type === type).kdf.m;
      const afterPin = (await openV3(sealed, 'pin', '2580', store)).upgraded ?? '';
      expect(kdfOf(afterPin, 'pin-device')).toBe(64);
      expect(kdfOf(afterPin, 'passphrase')).toBe(32);
      const afterPhrase = (await openV3(afterPin, 'passphrase', PHRASE, store)).upgraded ?? '';
      expect(kdfOf(afterPhrase, 'passphrase')).toBe(64);
      expect(v3Info(afterPhrase)?.phraseSetAt).toBe(v3Info(sealed)?.phraseSetAt);
      expect((await openV3(afterPhrase, 'pin', '2580', store)).upgraded).toBeNull();
    } finally {
      setKdfParamsForTests(today);
    }
  });

  it('records when the pass-phrase was set and how the PIN opens it here', async () => {
    const before = Date.now();
    const { sealed } = await wallet();
    const info = v3Info(sealed);
    expect(info?.phraseSetAt).toBeGreaterThanOrEqual(before);
    expect(info?.pin).toBe('pin-device');
    expect(v3Info(portableV3(sealed))?.pin).toBeNull();
    expect(v3Info('cw2.abc')).toBeNull();
  });

  it('keeps every key unreadable', async () => {
    const { keys } = await wallet();
    expect(keys.data.extractable).toBe(false);
    expect(keys.master.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', keys.data)).rejects.toThrow();
  });

  it('keeps how the pass-phrase was made beside it, also in backups and after a change', async () => {
    const store = memoryDeviceKeyStore();
    const { sealed } = await createV3({ id: 'u1' }, PHRASE, await newPinKey('2580'), store, 'generated');
    expect(v3Info(sealed)?.phraseKind).toBe('generated');
    expect(v3Info(portableV3(sealed))?.phraseKind).toBe('generated');
    expect((await v3UnlockState(sealed, store)).phraseKind).toBe('generated');
    const { proof } = await openV3(sealed, 'pin', '2580', store);
    const changed = await withNewPassPhrase(sealed, proof, 'my own long pass phrase here', store, 'own');
    expect(v3Info(changed)?.phraseKind).toBe('own');
    // only a hint: the same words typed in one line open it either way
    expect((await openV3(sealed, 'passphrase', PHRASE.toUpperCase(), store)).data).toEqual({ id: 'u1' });
    const { sealed: unknown } = await createV3({ id: 'u2' }, PHRASE, await newPinKey('2580'), store);
    expect(v3Info(unknown)?.phraseKind).toBeNull();
  });

  it('never replaces the device key, so a new wrap that is not saved leaves the stored one working', async () => {
    const today = { alg: 'argon2id' as const, m: 64, t: 1, p: 1 };
    try {
      setKdfParamsForTests({ ...today, m: 32 });
      const { sealed, store } = await wallet();
      setKdfParamsForTests(today);
      const keyBefore = store.keys.values().next().value;
      // a check that upgrades the weak wrap, its result not stored (as when only verifying the PIN)
      expect((await openV3(sealed, 'pin', '2580', store)).upgraded).not.toBeNull();
      // a new PIN made and then dropped (locked meanwhile, another tab saved first)
      const { proof } = await openV3(sealed, 'passphrase', PHRASE, store);
      await withNewPin(sealed, proof, '9999', store);
      expect(store.keys.values().next().value).toBe(keyBefore);
      expect((await openV3(sealed, 'pin', '2580', store)).data).toEqual({ id: 'u1', n: 1 });
    } finally {
      setKdfParamsForTests(today);
    }
  });

  it('a PIN change fails without changing anything when the key store can\'t be read', async () => {
    const { sealed, store } = await wallet();
    const { proof } = await openV3(sealed, 'pin', '2580', store);
    store.unavailable = true;
    const error = await withNewPin(sealed, proof, '9999', store).catch((e) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(WrongPinError);
    store.unavailable = false;
    expect((await openV3(sealed, 'pin', '2580', store)).data).toEqual({ id: 'u1', n: 1 });
  });

  it('opened with the pass-phrase where the key store can\'t be read, takes a PIN without a device key', async () => {
    const { sealed, store } = await wallet();
    const { proof } = await openV3(sealed, 'passphrase', PHRASE, store);
    store.unavailable = true;
    const { sealed: recovered } = await withNewPin(sealed, proof, '4444', store);
    expect(types(recovered)).toEqual(['passphrase', 'pin']);
    expect((await openV3(recovered, 'pin', '4444', store)).data).toEqual({ id: 'u1', n: 1 });
  });

  it('tells whether the device key really opens the PIN wrap here, without deriving a key', async () => {
    const { sealed, store } = await wallet();
    expect(await pinStatusHere(sealed, store)).toBe('ok');
    const key = store.keys.values().next().value as CryptoKey;
    // another key under the same id (a new one made, the wallet not saved with it)
    store.keys.set([...store.keys.keys()][0], await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']) as CryptoKey);
    expect(await pinStatusHere(sealed, store)).toBe('missing');
    expect((await v3UnlockState(sealed, store)).methods).toEqual(['passphrase']);
    store.keys.clear();
    expect(await pinStatusHere(sealed, store)).toBe('missing');
    store.unavailable = true;
    expect(await pinStatusHere(sealed, store)).toBe('unavailable');
    expect(key).toBeTruthy();
    const fallback = memoryDeviceKeyStore();
    fallback.failCreate = true;
    expect(await pinStatusHere((await wallet(fallback)).sealed, fallback)).toBe('no-device-key');
  });
});

/** A passkey as the authenticator would give it: a credential id and its secret for the salt. */
const passkey = (cred = 'cred-' + Math.random().toString(36).slice(2)) => ({
  cred, prf: crypto.getRandomValues(new Uint8Array(32)), salt: crypto.getRandomValues(new Uint8Array(32)),
});

async function withAPasskey(store = memoryDeviceKeyStore()) {
  const w = await wallet(store);
  const { proof } = await openV3(w.sealed, 'pin', '2580', store);
  const pk = passkey();
  return { ...w, pk, sealed: await withPasskey(w.sealed, proof, pk, 'iPhone', store) };
}

describe('KeyVault passkeys', () => {
  it('a passkey opens the wallet with its secret; another secret or passkey does not', async () => {
    const { sealed, store, pk } = await withAPasskey();
    expect(types(sealed)).toEqual(['passphrase', 'pin-device', 'passkey']);
    const opened = await openV3WithPasskey(sealed, pk, store);
    expect(opened.data).toEqual({ id: 'u1', n: 1 });
    expect(opened.proof.method).toBe('passkey');
    await expect(openV3WithPasskey(sealed, { ...pk, prf: crypto.getRandomValues(new Uint8Array(32)) }, store)).rejects.toBeInstanceOf(WrongPasskeyError);
    await expect(openV3WithPasskey(sealed, { ...passkey(), prf: pk.prf }, store)).rejects.toBeInstanceOf(WrongPasskeyError);
  });

  it('keeps nothing of the secret: only the salt, the id and the wrapped key', async () => {
    const { sealed, pk } = await withAPasskey();
    const wrap = envelopeOf(sealed).wraps.find((w: { type: string }) => w.type === 'passkey');
    expect(Object.keys(wrap).sort()).toEqual(['at', 'cred', 'ct', 'iv', 'label', 'salt', 'type']);
    expect(sealed).not.toContain(btoa(String.fromCharCode(...pk.prf)));
    expect(passkeyCandidates(sealed)).toEqual([{ cred: pk.cred, salt: pk.salt }]);
  });

  it('a passkey proof changes the PIN and the pass-phrase; the passkey stays through both', async () => {
    const { sealed, store, pk } = await withAPasskey();
    const { proof } = await openV3WithPasskey(sealed, pk, store);
    const newPin = (await withNewPin(sealed, proof, '1357', store)).sealed;
    expect((await openV3(newPin, 'pin', '1357', store)).data).toEqual({ id: 'u1', n: 1 });
    const newPhrase = await withNewPassPhrase(newPin, proof, 'another phrase of six words here', store);
    expect((await openV3(newPhrase, 'passphrase', 'another phrase of six words here', store)).data).toEqual({ id: 'u1', n: 1 });
    expect((await openV3WithPasskey(newPhrase, pk, store)).data).toEqual({ id: 'u1', n: 1 });
    expect((await openV3WithProof(newPhrase, proof, store)).data).toEqual({ id: 'u1', n: 1 });
  });

  it('several passkeys: each opens it, one can be removed, and none goes into a backup', async () => {
    const { sealed: one, store, pk } = await withAPasskey();
    const { proof } = await openV3(one, 'pin', '2580', store);
    const second = passkey();
    const two = await withPasskey(one, proof, second, 'YubiKey', store);
    expect(v3Info(two)?.passkeys.map((p) => p.label)).toEqual(['iPhone', 'YubiKey']);
    expect((await openV3WithPasskey(two, second, store)).data).toEqual({ id: 'u1', n: 1 });
    expect((await openV3WithPasskey(two, pk, store)).data).toEqual({ id: 'u1', n: 1 });
    const removed = withoutPasskey(two, pk.cred);
    await expect(openV3WithPasskey(removed, pk, store)).rejects.toBeInstanceOf(WrongPasskeyError);
    expect((await openV3WithPasskey(removed, second, store)).data).toEqual({ id: 'u1', n: 1 });
    expect(types(portableV3(two))).toEqual(['passphrase']);
    // a proof made with a removed passkey no longer opens it
    const { proof: gone } = await openV3WithPasskey(two, pk, store);
    await expect(openV3WithProof(removed, gone, store)).rejects.toBeInstanceOf(WrongPasskeyError);
  });

  it('adding the same passkey again replaces its wrap', async () => {
    const { sealed, store, pk } = await withAPasskey();
    const { proof } = await openV3(sealed, 'pin', '2580', store);
    const again = await withPasskey(sealed, proof, { ...pk, prf: crypto.getRandomValues(new Uint8Array(32)) }, 'Mac', store);
    expect(v3Info(again)?.passkeys.map((p) => p.label)).toEqual(['Mac']);
    await expect(openV3WithPasskey(again, pk, store)).rejects.toBeInstanceOf(WrongPasskeyError);
  });

  it('offers the passkey first, then the PIN, then the pass-phrase', async () => {
    const { sealed, store } = await withAPasskey();
    expect((await v3UnlockState(sealed, store)).methods).toEqual(['passkey', 'pin', 'passphrase']);
    store.keys.clear();
    expect(await v3UnlockState(sealed, store)).toMatchObject({ methods: ['passkey', 'passphrase'], deviceKeyMissing: true });
  });

  it('a PIN change with a passkey in place of the PIN keeps the device key: it fails while the key store can\'t be read', async () => {
    const { sealed, store, pk } = await withAPasskey();
    const { proof } = await openV3WithPasskey(sealed, pk, store);
    store.unavailable = true;
    const error = await withNewPin(sealed, proof, '9999', store).catch((e) => e);
    expect(error).toBeInstanceOf(Error);
    store.unavailable = false;
    const { sealed: changed } = await withNewPin(sealed, proof, '9999', store);
    expect(types(changed)).toContain('pin-device');
    expect(types(changed)).not.toContain('pin');
    expect((await openV3(changed, 'pin', '9999', store)).data).toEqual({ id: 'u1', n: 1 });
  });

  it('a passkey opens the wallet without this browser\'s device key, and a new PIN can then be set', async () => {
    const { sealed, store, pk } = await withAPasskey();
    store.keys.clear();
    const { proof } = await openV3WithPasskey(sealed, pk, store);
    const { sealed: repinned } = await withNewPin(sealed, proof, '2468', store);
    expect((await openV3(repinned, 'pin', '2468', store)).data).toEqual({ id: 'u1', n: 1 });
  });

  it('refuses a passkey wrap moved into another wallet', async () => {
    const { sealed, pk } = await withAPasskey();
    const other = await wallet();
    const moved = reseal(other.sealed, (e) => { e.wraps.push(envelopeOf(sealed).wraps.find((w: { type: string }) => w.type === 'passkey')); });
    await expect(openV3WithPasskey(moved, pk, other.store)).rejects.toBeInstanceOf(WrongPasskeyError);
  });
});

describe('KeyVault without a pass-phrase', () => {
  it('a wallet that opens with a passkey alone: no PIN, nothing for a backup', async () => {
    const store = memoryDeviceKeyStore();
    const pk = passkey();
    const { sealed } = await createV3With({ id: 'u1' }, { passkey: { made: pk, label: 'iPhone' } }, store);
    expect(types(sealed)).toEqual(['passkey']);
    expect(v3Info(sealed)).toMatchObject({ hasPassPhrase: false, phraseSetAt: null, pin: null, passkeys: [{ cred: pk.cred, label: 'iPhone' }] });
    expect(await v3UnlockState(sealed, store)).toMatchObject({ methods: ['passkey'], deviceKeyMissing: false });
    expect((await openV3WithPasskey(sealed, pk, store)).data).toEqual({ id: 'u1' });
    expect(envelopeOf(portableV3(sealed)).wraps).toEqual([]);
    expect(store.keys.size).toBe(0);
  });

  it('a PIN and a pass-phrase can be added to it with the passkey', async () => {
    const store = memoryDeviceKeyStore();
    const pk = passkey();
    const { sealed } = await createV3With({ id: 'u1' }, { passkey: { made: pk, label: 'iPhone' } }, store);
    const { proof } = await openV3WithPasskey(sealed, pk, store);
    const withPin = (await withNewPin(sealed, proof, '1357', store)).sealed;
    expect(types(withPin)).toEqual(['passkey', 'pin']); // no pass-phrase: the PIN alone, no device key to lose
    expect(store.keys.size).toBe(0);
    const withPhrase = await withNewPassPhrase(withPin, proof, PHRASE, store);
    expect(types(withPhrase)).toEqual(['passphrase', 'passkey', 'pin']); // confirmed with the passkey: bound later
    expect(v3Info(withPhrase)?.hasPassPhrase).toBe(true);
    expect((await openV3(withPhrase, 'passphrase', PHRASE, store)).data).toEqual({ id: 'u1' });
    // the next unlock with the PIN binds it to this browser's device key, with the same PIN
    const { upgraded, rebound } = await openV3(withPhrase, 'pin', '1357', store);
    expect(types(upgraded!)).toEqual(['passphrase', 'passkey', 'pin-device']);
    expect(rebound).toBe(true); // same PIN key: a check made before still opens it
    expect((await openV3(upgraded!, 'pin', '1357', store)).upgraded).toBeNull();
  });

  it('a pass-phrase wallet in a browser that can\'t keep a device key isn\'t saved again on every PIN unlock', async () => {
    const noKeys = { ...memoryDeviceKeyStore(), create: async () => null };
    const { sealed } = await createV3({ id: 'u1' }, PHRASE, await newPinKey('2580'), noKeys);
    expect(types(sealed)).toContain('pin');
    const opened = await openV3(sealed, 'pin', '2580', noKeys);
    expect(opened.data).toEqual({ id: 'u1' });
    expect(opened.upgraded).toBeNull();
    expect(opened.rebound).toBe(false);
  });

  it('a first pass-phrase confirmed with the PIN binds the PIN to the device key at once', async () => {
    const store = memoryDeviceKeyStore();
    const { sealed } = await createV3With({ id: 'u1' }, { pinKey: await newPinKey('2580'), passkey: { made: passkey(), label: 'Mac' } }, store);
    const { proof } = await openV3(sealed, 'pin', '2580', store);
    const phrased = await withNewPassPhrase(sealed, proof, PHRASE, store);
    expect(types(phrased)).toEqual(['passphrase', 'passkey', 'pin-device']);
    expect((await openV3(phrased, 'pin', '2580', store)).data).toEqual({ id: 'u1' });
  });

  it('a PIN and a passkey, no pass-phrase', async () => {
    const store = memoryDeviceKeyStore();
    const pk = passkey();
    const { sealed } = await createV3With({ id: 'u1' }, { pinKey: await newPinKey('2580'), passkey: { made: pk, label: 'Mac' } }, store);
    expect(types(sealed)).toEqual(['pin', 'passkey']);
    expect((await openV3(sealed, 'pin', '2580', store)).data).toEqual({ id: 'u1' });
    expect((await openV3WithPasskey(sealed, pk, store)).data).toEqual({ id: 'u1' });
  });

  it('without a pass-phrase, the PIN doesn\'t depend on this browser\'s device key: losing it locks nothing out', async () => {
    const store = memoryDeviceKeyStore();
    const pk = passkey();
    const { sealed } = await createV3With({ id: 'u1' }, { pinKey: await newPinKey('2580'), passkey: { made: pk, label: 'Mac' } }, store);
    const pinOnly = withoutPasskey(sealed, pk.cred);
    expect(types(pinOnly)).toEqual(['pin']);
    store.keys.clear();
    expect(await pinStatusHere(pinOnly, store)).toBe('no-device-key');
    expect(await v3UnlockState(pinOnly, store)).toMatchObject({ methods: ['pin'], deviceKeyMissing: false });
    expect((await openV3(pinOnly, 'pin', '2580', store)).data).toEqual({ id: 'u1' });
  });

  it('a PIN bound to the device key in a wallet without a pass-phrase (an earlier build) is unbound on unlock', async () => {
    const store = memoryDeviceKeyStore();
    const { sealed } = await wallet(store);
    const noPhrase = reseal(sealed, (e) => { e.wraps = e.wraps.filter((w: { type: string }) => w.type !== 'passphrase'); });
    const { upgraded } = await openV3(noPhrase, 'pin', '2580', store);
    expect(types(upgraded!)).toEqual(['pin']);
    store.keys.clear();
    expect((await openV3(upgraded!, 'pin', '2580', store)).data).toEqual({ id: 'u1', n: 1 });
  });

  it('a backup token: the pass-phrase where there is one (never the PIN), else the PIN without the device layer', async () => {
    const store = memoryDeviceKeyStore();
    const pk = passkey();
    const { sealed: pinAndPasskey } = await createV3With({ id: 'u1' }, { pinKey: await newPinKey('2580'), passkey: { made: pk, label: 'Mac' } }, store);
    expect(types(portableV3(pinAndPasskey))).toEqual(['pin']);
    expect(backupLockOf(pinAndPasskey)).toBe('pin');
    expect((await openV3(portableV3(pinAndPasskey), 'pin', '2580', memoryDeviceKeyStore())).data).toEqual({ id: 'u1' });
    const { sealed: passkeyOnly } = await createV3With({ id: 'u1' }, { passkey: { made: pk, label: 'Mac' } }, store);
    expect(types(portableV3(passkeyOnly))).toEqual([]);
    expect(backupLockOf(passkeyOnly)).toBeNull();
    // a pass-phrase wallet in a browser that can't keep a device key: its plain PIN wrap stays home
    const noKeys = { ...memoryDeviceKeyStore(), create: async () => null };
    const { sealed: phrased } = await createV3({ id: 'u1' }, PHRASE, await newPinKey('2580'), noKeys);
    expect(types(phrased)).toContain('pin');
    expect(types(portableV3(phrased))).toEqual(['passphrase']);
    expect(backupLockOf(phrased)).toBe('passphrase');
  });

  it('a passkey added under a name the wallet has already is numbered ("Mac 2")', async () => {
    const store = memoryDeviceKeyStore();
    const a = passkey(), b = passkey(), c = passkey(), d = passkey();
    const { sealed } = await createV3With({ id: 'u1' }, { passkey: { made: a, label: 'Mac' } }, store);
    const { proof } = await openV3WithPasskey(sealed, a, store);
    const two = await withPasskey(sealed, proof, { ...b, salt: a.salt }, 'Mac', store);
    const three = await withPasskey(two, proof, { ...c, salt: a.salt }, 'Mac', store);
    const four = await withPasskey(three, proof, { ...d, salt: a.salt }, 'Security key or phone', store);
    expect(v3Info(four)?.passkeys.map((p) => p.label)).toEqual(['Mac', 'Mac 2', 'Mac 3', 'Security key or phone']);
    // the same passkey again (made anew for it): keeps its own name, not numbered against itself
    expect(v3Info(await withPasskey(four, proof, { ...b, salt: a.salt }, 'Mac 2', store))?.passkeys.map((p) => p.label)).toContain('Mac 2');
  });

  it('never leaves a wallet without a way in that works in this browser', async () => {
    const store = memoryDeviceKeyStore();
    await expect(createV3With({ id: 'u1' }, { phrase: { text: PHRASE } }, store)).rejects.toBeInstanceOf(LastWayInError);
    const a = passkey(), b = passkey();
    const { sealed } = await createV3With({ id: 'u1' }, { passkey: { made: a, label: 'iPhone' } }, store);
    expect(() => withoutPasskey(sealed, a.cred)).toThrow(LastWayInError);
    const { proof } = await openV3WithPasskey(sealed, a, store);
    const two = await withPasskey(sealed, proof, { ...b, salt: a.salt }, 'Key', store);
    const one = withoutPasskey(two, a.cred);
    expect(v3Info(one)?.passkeys.map((p) => p.cred)).toEqual([b.cred]);
    // with the pass-phrase alone left it would open only after a recovery: refused too
    const phrased = await withNewPassPhrase(one, (await openV3WithPasskey(one, b, store)).proof, PHRASE, store);
    expect(() => withoutPasskey(phrased, b.cred)).toThrow(LastWayInError);
  });

  it('a new passkey can take the place of a PIN this browser lost', async () => {
    const { sealed, store } = await wallet();
    store.keys.clear();
    const { proof } = await openV3(sealed, 'passphrase', PHRASE, store);
    const pk = passkey();
    const replaced = await withPasskey(sealed, proof, pk, 'Mac', store, true);
    expect(types(replaced)).toEqual(['passphrase', 'passkey']);
    expect(await v3UnlockState(replaced, store)).toMatchObject({ methods: ['passkey', 'passphrase'], deviceKeyMissing: false });
  });
});
