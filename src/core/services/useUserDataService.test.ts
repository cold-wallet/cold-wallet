import { useState } from 'react';
import { renderHook, act, waitFor } from '@testing-library/react';
import useUserDataService from './useUserDataService';
import {
  initUserDataHolder, PasskeyNotSavedError, sealUserDataHolder, type ImportedWallet, type PassPhraseCheck, type PasskeyCheck, type PinCheck,
} from './storedWallet';
import { installFakePasskeys, type FakePasskeys } from './fakePasskeys';
import { PasskeyCancelledError, PasskeyUnavailableError } from './passkey';
import { DeviceKeyMissingError, isV3, openV3, portableV3 } from './KeyVault';
import { deviceKeyStore, memoryDeviceKeyStore, setDeviceKeyStoreForTests } from './DeviceKeyStore';
import { parseBackupToken } from './userDataValidation';
import { longBackupToken } from './backupToken';
import cypherService from './CypherService';
import { DEFAULT_KDF, isSealed, NewerFormatError, newPinKey, open, seal, setKdfParamsForTests } from './PinVault';
import UserData, { UserSettings, withSettings } from '../domain/UserData';
import AssetDTO, { AssetType } from '../domain/AssetDTO';
import UserDataHolder from '../domain/UserDataHolder';
import type UserDataStorageFactory from '../domain/UserDataStorageFactory';
import { expectLogs } from '../../testLogs';

expectLogs(/^could not make a short backup token /, /^could not save the wallet /);

// In-memory storage seeded with `initial`; `stored()` reads what the service last saved, and
// `saveElsewhere()` replaces it the way another tab would.
interface StorageOptions {
  failWrites?: boolean;
  /** called each time the service checks the wallet is still stored (first thing in a queued save) */
  onStoredCheck?: () => void;
}

function memoryStorage(initial: UserDataHolder, options: StorageOptions = {}) {
  let last = initial;
  let set: (h: UserDataHolder) => void = () => {};
  // whether the browser still has it stored: `clearSiteData()` takes it away; a save (not of a demo
  // holder, which is never stored) puts it back
  let present = !initial.demo;
  let writes = 0;
  // what a reload would read back: only writes that landed
  let storedSealed: string | null = initial.demo ? null : initial.encryptedData;
  function useHolder() {
    const [value, setValue] = useState(initial);
    last = value;
    set = setValue;
    const store = (h: UserDataHolder | ((p: UserDataHolder) => UserDataHolder)) => {
      setValue(h);
      if (typeof h !== 'function' && !h.demo && !options.failWrites) { present = true; writes++; storedSealed = h.encryptedData; }
    };
    return [value, store] as ReturnType<UserDataStorageFactory['createStorage']>;
  }
  const factory: UserDataStorageFactory = {
    createStorage: useHolder,
    isStored: () => { options.onStoredCheck?.(); return present; },
    storedSealed: () => (present ? storedSealed : null),
  };
  return {
    factory, stored: () => last, saveElsewhere: (h: UserDataHolder) => act(() => set(h)),
    clearSiteData: () => { present = false; }, isPresent: () => present, writes: () => writes,
  };
}

function run(holder: UserDataHolder, options: StorageOptions = {}) {
  const storage = memoryStorage(holder, options);
  const hook = renderHook(() => useUserDataService({ storageFactory: storage.factory }));
  // `options` can be changed later: `failWrites` (writes from then on fail: storage full), `onStoredCheck`
  return { ...storage, hook, svc: () => hook.result.current, options };
}

const wallet = (id = 'u1') => new UserData(id, new UserSettings(), []);
const sealed = async (pin: string, data = wallet()) => sealUserDataHolder(data, await newPinKey(pin));
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe('useUserDataService', () => {
  it('starts locked, refuses a wrong PIN and unlocks with the right one', async () => {
    const { svc } = run(await sealed('2580'));
    expect(svc().shouldEnterPinCode).toBe(true);
    expect(svc().loggedIn).toBe(false);
    let ok = true;
    await act(async () => { ok = await svc().unlock('1111'); });
    expect(ok).toBe(false);
    expect(svc().shouldEnterPinCode).toBe(true);
    await act(async () => { ok = await svc().unlock('2580'); });
    expect(ok).toBe(true);
    expect(svc().loggedIn).toBe(true);
    expect(svc().shouldEnterPinCode).toBe(false);
    act(() => svc().lock());
    expect(svc().loggedIn).toBe(false);
  });

  it('saves with the in-memory key, in order, keeping no copy of the PIN in the data', async () => {
    const { svc, stored } = run(await sealed('2580'));
    await act(async () => { await svc().unlock('2580'); });
    act(() => svc().changeUserData((now) => ({ ...now, assets: [] , lastOnline: 1 })));
    act(() => svc().changeUserData((now) => ({ ...now, lastOnline: 2 })));
    await waitFor(async () => {
      const saved = (await open<UserData>(stored().encryptedData, '2580')).data;
      expect(saved.lastOnline).toBe(2);
      expect('pinCode' in saved.settings).toBe(false);
    });
    expect(isSealed(stored().encryptedData)).toBe(true);
  });

  it('makes a change to the wallet as it is then, not as it was when the change was asked for', async () => {
    const { svc, stored } = run(await sealed('2580'));
    await act(async () => { await svc().unlock('2580'); });
    const late = svc().changeUserData; // e.g. held by a check of keys still on its way
    act(() => {
      // (two in one go too, before anything is rendered)
      svc().changeUserData((now) => withSettings(now, { chartView: 'tree' }));
      svc().changeUserData((now) => ({ ...now, lastOnline: 2 }));
      expect(svc().userDataNow().lastOnline).toBe(2);
    });
    act(() => late((now) => withSettings(now, { okxIntegrationEnabled: true })));
    await waitFor(async () => {
      const { settings, lastOnline } = (await open<UserData>(stored().encryptedData, '2580')).data;
      expect([settings.chartView, lastOnline, settings.okxIntegrationEnabled]).toEqual(['tree', 2, true]);
    });
  });

  it.each([
    ['one with a PIN', () => new UserDataHolder(true, cypherService.encrypt(wallet('other'), '4321'), false)],
    ['one without', () => initUserDataHolder(wallet('other'))],
  ])('a late change for a wallet that was replaced meanwhile is dropped: %s', async (_, holder) => {
    const { svc, stored } = run(await sealed('2580'));
    await act(async () => { await svc().unlock('2580'); });
    const late = svc().changeUserData;
    await act(async () => { await svc().importWallet({ holder: holder(), data: wallet('other'), pinKey: null }, '4321'); });
    const before = stored();
    const change = vi.fn((now: UserData) => ({ ...now, lastOnline: 5 }));
    act(() => late(change));
    await settle();
    expect(change).not.toHaveBeenCalled();
    expect(svc().userData).toMatchObject({ id: 'other', lastOnline: 0 });
    expect(stored()).toBe(before);
  });

  it('saves nothing when a change leaves everything as it was', async () => {
    const { svc, stored } = run(await sealed('2580'));
    await act(async () => { await svc().unlock('2580'); });
    await settle();
    const before = stored();
    act(() => svc().changeUserData((now) => withSettings(now, { okxIntegrationEnabled: false })));
    await settle();
    expect(stored()).toBe(before);
  });

  it('changes a wallet without a PIN (the demo) the same way', () => {
    const { svc } = run(initUserDataHolder(wallet(), true));
    const late = svc().changeUserData;
    act(() => {
      svc().changeUserData((now) => withSettings(now, { chartView: 'tree' }));
      late((now) => ({ ...now, lastOnline: 2 }));
    });
    expect(svc().userData).toMatchObject({ lastOnline: 2, settings: { chartView: 'tree' } });
  });

  it('re-saves a wallet from an older version in the current format on unlock', async () => {
    const legacy = { ...wallet('old'), settings: { ...new UserSettings(), pinCode: '2580' } };
    const { svc, stored } = run(new UserDataHolder(true, cypherService.encrypt(legacy, '2580'), false));
    let ok = false;
    await act(async () => { ok = await svc().unlock('2580'); });
    expect(ok).toBe(true);
    expect(svc().userData.id).toBe('old');
    expect(isSealed(stored().encryptedData)).toBe(true);
    const saved = (await open<UserData>(stored().encryptedData, '2580')).data;
    expect('pinCode' in saved.settings).toBe(false);
  });

  it('locks a wallet without a PIN when one is set, and changes it later', async () => {
    const { svc, stored } = run(initUserDataHolder(wallet()));
    expect(svc().loggedIn).toBe(true);
    await act(async () => { await svc().setUserDataPin('4321'); });
    expect(stored().pinCodeEncrypted).toBe(true);
    expect(svc().loggedIn).toBe(true); // stays unlocked
    expect(await svc().verifyPin('4321')).not.toBeNull();
    await act(async () => { await svc().setUserDataPin('9999'); });
    expect(await svc().verifyPin('4321')).toBeNull();
    expect((await open<UserData>(stored().encryptedData, '9999')).data.id).toBe('u1');
  });

  it('saves nothing while locked', async () => {
    const { svc, stored } = run(await sealed('2580'));
    const before = stored();
    act(() => svc().changeUserData(() => wallet()));
    await act(async () => { await svc().setUserDataPin('9999'); });
    await settle();
    expect(stored()).toBe(before);
  });

  it('creates a new wallet unlocked, replacing the stored one', async () => {
    const { svc, stored } = run(await sealed('2580', wallet('old')));
    await act(async () => { await svc().createWallet(wallet('new'), '1357'); });
    expect(svc().userData.id).toBe('new');
    expect((await open<UserData>(stored().encryptedData, '1357')).data.id).toBe('new');
  });

  it('imports an older-format PIN backup by re-saving it with that PIN', async () => {
    const { svc, stored } = run(initUserDataHolder(new UserData()));
    const imported: ImportedWallet = {
      holder: new UserDataHolder(true, cypherService.encrypt(wallet('bk'), '4321'), false),
      data: wallet('bk'),
      pinKey: null,
    };
    await act(async () => { await svc().importWallet(imported, '4321'); });
    expect(svc().userData.id).toBe('bk');
    expect((await open<UserData>(stored().encryptedData, '4321')).data.id).toBe('bk');
  });

  it("a restored wallet doesn't keep the cache key of the device the backup was made on, but its history goes on", async () => {
    const { svc } = run(initUserDataHolder(new UserData()));
    const historyKey = 'Rk1Yx2l0sZ8bq4n7uQvT3wE5rP6aJ9dCfGhKmNoLpXs=';
    const fromBackup = { ...wallet('bk'), cacheKey: 'EhZBwAVuj+t/FcdfpHUXLVPXb8nTka6XkFz2vbHAues=', historyKey } as UserData;
    const imported: ImportedWallet = {
      holder: new UserDataHolder(true, cypherService.encrypt(fromBackup, '4321'), false),
      data: fromBackup,
      pinKey: null,
    };
    await act(async () => { await svc().importWallet(imported, '4321'); });
    expect(svc().userData.id).toBe('bk');
    expect(svc().userData.cacheKey).toBeUndefined();
    expect(svc().userData.historyKey).toBe(historyKey);
  });

  it('drops a save still in flight when the wallet is replaced', async () => {
    const { svc, stored } = run(await sealed('2580', wallet('old')));
    await act(async () => { await svc().unlock('2580'); });
    // the import finishes while the save is still being encrypted
    const imported: ImportedWallet = { holder: initUserDataHolder(wallet('new')), data: wallet('new'), pinKey: null };
    await act(async () => {
      svc().changeUserData((now) => ({ ...now, lastOnline: 5 }));
      for (let i = 0; i < 3; i++) await Promise.resolve(); // the save is now encrypting
      await svc().importWallet(imported);
    });
    await settle();
    expect(stored().pinCodeEncrypted).toBe(false);
    expect(cypherService.decrypt<UserData>(stored().encryptedData, '0123456789').id).toBe('new');
  });

  it('stays locked when a save started before the lock completes afterwards', async () => {
    const { svc, stored } = run(await sealed('2580'));
    await act(async () => { await svc().unlock('2580'); });
    const lateSave = svc().changeUserData; // e.g. held by a request still in flight
    act(() => svc().lock('idle'));
    const before = stored();
    act(() => lateSave((now) => ({ ...now, lastOnline: 9 })));
    await settle();
    expect(svc().loggedIn).toBe(false);
    expect(svc().lockReason).toBe('idle');
    expect(stored()).toBe(before);
  });

  it('leaves the PIN unchanged and the wallet locked when it locks during a PIN change', async () => {
    const { svc, stored } = run(await sealed('2580'));
    await act(async () => { await svc().unlock('2580'); });
    await act(async () => {
      const change = svc().setUserDataPin('9999');
      svc().lock('idle');
      await expect(change).rejects.toThrow(); // the caller must not report a changed PIN
    });
    await settle();
    expect(svc().loggedIn).toBe(false);
    expect((await open<UserData>(stored().encryptedData, '2580')).data.id).toBe('u1');
  });

  it('keeps a change saved while the new PIN key is being derived', async () => {
    const { svc, stored } = run(await sealed('2580'));
    await act(async () => { await svc().unlock('2580'); });
    await act(async () => {
      const change = svc().setUserDataPin('9999');
      svc().changeUserData((now) => ({ ...now, lastOnline: 42 }));
      await change;
    });
    await settle();
    expect((await open<UserData>(stored().encryptedData, '9999')).data.lastOnline).toBe(42);
  });

  it('follows a save made in another tab, and locks when the PIN was changed there', async () => {
    const { svc, stored, saveElsewhere } = run(await sealed('2580'));
    await act(async () => { await svc().unlock('2580'); });
    const { pinKey } = await open<UserData>(stored().encryptedData, '2580');
    const elsewhere = new UserDataHolder(true, await seal({ ...wallet(), lastOnline: 7 }, pinKey), false);
    saveElsewhere(elsewhere);
    await waitFor(() => expect(svc().userData.lastOnline).toBe(7));
    expect(svc().loggedIn).toBe(true);

    saveElsewhere(await sealed('9999'));
    await waitFor(() => expect(svc().loggedIn).toBe(false));
    expect(svc().lockReason).toBe('elsewhere');
    let ok = true;
    await act(async () => { ok = await svc().unlock('2580'); });
    expect(ok).toBe(false);
    await act(async () => { ok = await svc().unlock('9999'); });
    expect(ok).toBe(true);
  });

  it('says when an older copy of the app in another tab saved the wallet', async () => {
    const { svc, saveElsewhere } = run(await sealed('2580'));
    await act(async () => { await svc().unlock('2580'); });
    saveElsewhere(new UserDataHolder(true, cypherService.encrypt(wallet(), '2580'), false));
    await waitFor(() => expect(svc().loggedIn).toBe(false));
    expect(svc().lockReason).toBe('outdated');
  });

  it('opens an older-format wallet when this browser cannot make a new key, and keeps saving it that way', async () => {
    const legacy = new UserDataHolder(true, cypherService.encrypt(wallet(), '2580'), false);
    const { svc, stored } = run(legacy);
    setKdfParamsForTests({ alg: 'argon2id', m: 1, t: 1, p: 1 }); // making a new key fails
    try {
      let ok = false;
      await act(async () => { ok = await svc().unlock('2580'); });
      expect(ok).toBe(true);
      expect(stored()).toBe(legacy);
      act(() => { svc().changeUserData((now) => ({ ...now, lastOnline: 5 })); });
      await settle();
      expect(isSealed(stored().encryptedData)).toBe(false);
      expect(cypherService.decrypt<UserData>(stored().encryptedData, '2580').lastOnline).toBe(5);
    } finally {
      setKdfParamsForTests({ alg: 'argon2id', m: 64, t: 1, p: 1 });
    }
  });

  it('says when the stored wallet was saved by a newer version, and keeps it', async () => {
    const newer = new UserDataHolder(true, 'cw4.' + btoa('{"v":4}'), false);
    const { svc, stored } = run(newer);
    await act(async () => {
      await expect(svc().unlock('2580')).rejects.toBeInstanceOf(NewerFormatError);
    });
    expect(stored()).toBe(newer);
  });

  it('re-saves with today\'s key parameters a wallet locked with weaker ones', async () => {
    const today = { alg: 'argon2id' as const, m: 64, t: 1, p: 1 };
    setKdfParamsForTests({ ...today, m: 32 });
    const weak = await sealed('2580');
    setKdfParamsForTests(today);
    const { svc, stored } = run(weak);
    await act(async () => { await svc().unlock('2580'); });
    const kdfOf = (h: UserDataHolder) => JSON.parse(atob(h.encryptedData.slice(4))).kdf;
    expect(kdfOf(weak).m).toBe(32);
    expect(kdfOf(stored()).m).toBe(64);
    expect((await open<UserData>(stored().encryptedData, '2580')).data.id).toBe('u1');
    expect(DEFAULT_KDF.m).toBeGreaterThan(today.m); // the real parameters are far stronger
  });
});

const PHRASE = 'tundra pebble outrun gravity sulfur lantern';

describe('useUserDataService with a pass-phrase', () => {
  // an unlocked PIN wallet given a pass-phrase
  async function withPhrase(pin = '2580') {
    const ctx = run(await sealed(pin));
    await act(async () => { await ctx.svc().unlock(pin); });
    let check: PinCheck | null = null;
    await act(async () => { check = await ctx.svc().verifyPin(pin); });
    await act(async () => { await ctx.svc().setPassPhrase(PHRASE, check as unknown as PinCheck); });
    return ctx;
  }
  const v3Data = async (h: UserDataHolder, method: 'pin' | 'passphrase', secret: string) =>
    (await openV3<UserData>(h.encryptedData, method, secret)).data;

  it('moves a PIN-only wallet to the pass-phrase format, staying unlocked with the same data', async () => {
    const { svc, stored } = await withPhrase();
    expect(isV3(stored().encryptedData)).toBe(true);
    expect(svc().loggedIn).toBe(true);
    expect(svc().vaultInfo?.phraseSetAt).toBeGreaterThan(0);
    expect((await v3Data(stored(), 'pin', '2580')).id).toBe('u1');
    expect((await v3Data(stored(), 'passphrase', PHRASE)).id).toBe('u1');
  });

  it('a change saved while it moves to the pass-phrase format is saved in that format, not over it in the old one', async () => {
    const { svc, stored, options } = run(await sealed('2580'));
    await act(async () => { await svc().unlock('2580'); });
    let check: PinCheck | null = null;
    await act(async () => { check = await svc().verifyPin('2580'); });
    await act(async () => {
      // the move has started in the save queue (its first step checks the wallet is still stored): a
      // change made now, while the session still has the PIN's key, is queued behind it
      let changed = false;
      options.onStoredCheck = () => {
        if (changed) return;
        changed = true;
        svc().changeUserData((now) => ({ ...now, lastOnline: 7 }));
      };
      await svc().setPassPhrase(PHRASE, check as unknown as PinCheck);
      options.onStoredCheck = undefined;
      expect(changed).toBe(true);
    });
    await waitFor(async () => expect((await v3Data(stored(), 'passphrase', PHRASE)).lastOnline).toBe(7));
    expect(isV3(stored().encryptedData)).toBe(true);
    // and saving goes on working
    act(() => svc().changeUserData((now) => ({ ...now, lastOnline: 8 })));
    await waitFor(async () => expect((await v3Data(stored(), 'pin', '2580')).lastOnline).toBe(8));
  }, 15_000);

  it('a PIN check of a wallet whose PIN wrap has weaker parameters stores nothing, and the check still changes the PIN', async () => {
    const today = { alg: 'argon2id' as const, m: 64, t: 1, p: 1 };
    try {
      setKdfParamsForTests({ ...today, m: 32 });
      const { svc, stored, writes } = await withPhrase();
      setKdfParamsForTests(today);
      const before = stored().encryptedData, writesBefore = writes();
      let check: PinCheck | null = null;
      await act(async () => { check = await svc().verifyPin('2580'); });
      await settle();
      // its upgrade would come with a new salt, which the check no longer fits: it waits for an unlock
      expect(writes()).toBe(writesBefore);
      expect(stored().encryptedData).toBe(before);
      await act(async () => { await svc().setUserDataPin('7777', check); });
      expect((await v3Data(stored(), 'pin', '7777')).id).toBe('u1');
    } finally {
      setKdfParamsForTests(today);
    }
  });

  it('the lock screen knows at once how the stored wallet opens, before this browser is looked at', async () => {
    // a wallet with only a PIN
    const { svc: pinOnly } = run(await sealed('2580'));
    expect(pinOnly().unlockOptions).toEqual({ methods: ['pin'], deviceKeyMissing: false, hasPin: true, phraseSetAt: null, phraseKind: null });
    // a wallet with a pass-phrase, on its first render: what is stored says it all
    const { stored } = await withPhrase();
    const { svc: again } = run(stored());
    expect(again().unlockOptions).toEqual({ methods: ['pin', 'passphrase'], deviceKeyMissing: false, hasPin: true, phraseSetAt: expect.any(Number), phraseKind: null });
  });

  it('a locked wallet replaced in another tab shows how the new one opens, not the old one', async () => {
    const { svc, saveElsewhere } = await withPhrase();
    act(() => svc().lock());
    await waitFor(() => expect(svc().unlockOptions?.methods).toEqual(['pin', 'passphrase']));
    const other = await sealed('1111', wallet('u2'));
    await act(async () => saveElsewhere(other));
    expect(svc().unlockOptions).toEqual({ methods: ['pin'], deviceKeyMissing: false, hasPin: true, phraseSetAt: null, phraseKind: null });
  });

  it('a wallet without a pass-phrase has no device key and no pass-phrase info', async () => {
    const { svc } = run(await sealed('2580'));
    await act(async () => { await svc().unlock('2580'); });
    expect(svc().vaultInfo).toBeNull();
    expect((deviceKeyStore() as ReturnType<typeof memoryDeviceKeyStore>).keys.size).toBe(0);
  });

  it('unlocks with the PIN day to day, and saves keep both ways working', async () => {
    const { svc, stored } = await withPhrase();
    act(() => svc().lock());
    await waitFor(() => expect(svc().unlockOptions).toEqual({ methods: ['pin', 'passphrase'], deviceKeyMissing: false, hasPin: true, phraseSetAt: expect.any(Number), phraseKind: null }));
    let ok = true;
    await act(async () => { ok = await svc().unlock('1111'); });
    expect(ok).toBe(false);
    await act(async () => { ok = await svc().unlock('2580'); });
    expect(ok).toBe(true);
    act(() => svc().changeUserData((now) => ({ ...now, lastOnline: 7 })));
    await waitFor(async () => expect((await v3Data(stored(), 'pin', '2580')).lastOnline).toBe(7));
    expect((await v3Data(stored(), 'passphrase', PHRASE)).lastOnline).toBe(7);
  });

  it('asks for the pass-phrase when the device key is gone, then takes a new PIN for this device', async () => {
    const { svc, stored } = await withPhrase();
    act(() => svc().lock());
    setDeviceKeyStoreForTests(memoryDeviceKeyStore()); // site data cleared: localStorage stayed, the key didn't
    await act(async () => { await expect(svc().unlock('2580')).rejects.toBeInstanceOf(DeviceKeyMissingError); });
    // a fresh look at the lock screen (it is worked out when the stored wallet changes)
    const { svc: again } = run(stored());
    await waitFor(() => expect(again().unlockOptions).toMatchObject({ methods: ['passphrase'], deviceKeyMissing: true }));
    let check: PassPhraseCheck | null = null;
    await act(async () => { check = await again().checkPassPhrase('wrong words here'); });
    expect(check).toBeNull();
    await act(async () => { check = await again().checkPassPhrase(PHRASE); });
    expect(check).not.toBeNull();
    let ok = false;
    await act(async () => { ok = await again().unlockWithPassPhrase(check as unknown as PassPhraseCheck, '6060'); });
    expect(ok).toBe(true);
    expect(again().loggedIn).toBe(true);
  });

  it('unlocks with the pass-phrase after a forgotten PIN; the new PIN works and the old one doesn\'t', async () => {
    const { svc, stored } = await withPhrase();
    act(() => svc().lock());
    let check: PassPhraseCheck | null = null;
    await act(async () => { check = await svc().checkPassPhrase(PHRASE); });
    await act(async () => { await svc().unlockWithPassPhrase(check as unknown as PassPhraseCheck, '7531'); });
    expect(svc().loggedIn).toBe(true);
    await expect(v3Data(stored(), 'pin', '2580')).rejects.toThrow();
    expect((await v3Data(stored(), 'pin', '7531')).id).toBe('u1');
    expect((await v3Data(stored(), 'passphrase', PHRASE)).id).toBe('u1');
  });

  it('changes the PIN without touching the pass-phrase or the backups', async () => {
    const { svc, stored } = await withPhrase();
    const before = longBackupToken(stored());
    let check: PinCheck | null = null;
    await act(async () => { check = await svc().verifyPin('2580'); });
    await expect(svc().setUserDataPin('8888')).rejects.toThrow(); // without the current PIN
    await act(async () => { await svc().setUserDataPin('8888', check); });
    expect((await v3Data(stored(), 'pin', '8888')).id).toBe('u1');
    expect(longBackupToken(stored())).toBe(before);
  });

  it('changes the pass-phrase with the PIN alone; older backups keep the old pass-phrase', async () => {
    const { svc, stored } = await withPhrase();
    const oldToken = longBackupToken(stored());
    let check: PinCheck | null = null;
    await act(async () => { check = await svc().verifyPin('2580'); });
    await act(async () => { await svc().setPassPhrase('velvet otters juggle spicy comets at dawn', check as unknown as PinCheck); });
    await expect(v3Data(stored(), 'passphrase', PHRASE)).rejects.toThrow();
    expect((await v3Data(stored(), 'passphrase', 'velvet otters juggle spicy comets at dawn')).id).toBe('u1');
    expect((await parseBackupToken(oldToken, undefined, PHRASE)).ok).toBe(true);
  });

  it('exports only what the pass-phrase opens, and restores it with a PIN chosen for this device', async () => {
    const { stored } = await withPhrase();
    const token = longBackupToken(stored());
    const holder = JSON.parse(decodeURIComponent(atob(token)));
    expect(holder.encryptedData).toBe(portableV3(stored().encryptedData));

    setDeviceKeyStoreForTests(memoryDeviceKeyStore()); // another browser
    expect(await parseBackupToken(token)).toEqual({ ok: false, error: 'phrase-required', phraseSetAt: expect.any(Number), phraseKind: null });
    expect(await parseBackupToken(token, '2580')).toMatchObject({ ok: false, error: 'phrase-required' });
    expect(await parseBackupToken(token, undefined, 'nope nope nope')).toMatchObject({ ok: false, error: 'wrong-phrase' });
    const parsed = await parseBackupToken(token, undefined, PHRASE);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const target = run(await sealed('1111', wallet('other')));
    await act(async () => { await target.svc().importWallet(parsed.wallet, '4040'); });
    expect(target.svc().loggedIn).toBe(true);
    expect(target.svc().userData.id).toBe('u1');
    expect((await v3Data(target.stored(), 'pin', '4040')).id).toBe('u1');
    await expect(target.svc().importWallet(parsed.wallet)).rejects.toThrow(); // a PIN is required
  });

  it('keeps a wallet without a device key where the browser can\'t keep one', async () => {
    const store = memoryDeviceKeyStore();
    store.failCreate = true;
    setDeviceKeyStoreForTests(store);
    const { svc, stored } = await withPhrase();
    expect(svc().vaultInfo?.pin).toBe('pin');
    act(() => svc().lock());
    let ok = false;
    await act(async () => { ok = await svc().unlock('2580'); });
    expect(ok).toBe(true);
    expect(isV3(stored().encryptedData)).toBe(true);
  });

  it('follows a save from another tab of the same wallet, and locks when another wallet replaced it', async () => {
    const { svc, stored, saveElsewhere } = await withPhrase();
    // another tab changed the PIN: the same data key still opens the data, so this tab stays open
    const other = run(stored());
    await act(async () => { await other.svc().unlock('2580'); });
    let check: PinCheck | null = null;
    await act(async () => { check = await other.svc().verifyPin('2580'); });
    await act(async () => { await other.svc().setUserDataPin('1212', check); });
    saveElsewhere(other.stored());
    await settle();
    expect(svc().loggedIn).toBe(true);
    // a save here keeps the PIN set there
    act(() => svc().changeUserData((now) => ({ ...now, lastOnline: 9 })));
    await waitFor(async () => expect((await v3Data(stored(), 'pin', '1212')).lastOnline).toBe(9));

    saveElsewhere(await sealed('2580', wallet('someone-else')));
    await waitFor(() => expect(svc().loggedIn).toBe(false));
    expect(svc().lockReason).toBe('elsewhere');
  });

  it('a new wallet clears the device keys of the one it replaces', async () => {
    const { svc } = await withPhrase();
    const keys = (deviceKeyStore() as ReturnType<typeof memoryDeviceKeyStore>).keys;
    expect(keys.size).toBe(1);
    await act(async () => { await svc().createWallet(wallet('fresh'), '1357'); });
    await waitFor(() => expect(keys.size).toBe(0));
  });

  it('asks for the PIN again on the next lock after recovering from a lost device key', async () => {
    const { svc, stored } = await withPhrase();
    act(() => svc().lock());
    setDeviceKeyStoreForTests(memoryDeviceKeyStore());
    const { svc: again } = run(stored());
    await waitFor(() => expect(again().unlockOptions?.deviceKeyMissing).toBe(true));
    let check: PassPhraseCheck | null = null;
    await act(async () => { check = await again().checkPassPhrase(PHRASE); });
    await act(async () => { await again().unlockWithPassPhrase(check as unknown as PassPhraseCheck, '6060'); });
    expect(again().unlockOptions).toBeNull(); // nothing kept while open
    act(() => again().lock());
    // at once, before the device key was looked up again: not the previous lock's answer
    expect(again().unlockOptions).toMatchObject({ methods: ['pin', 'passphrase'], deviceKeyMissing: false });
    await settle();
    expect(again().unlockOptions).toMatchObject({ methods: ['pin', 'passphrase'], deviceKeyMissing: false });
    let ok = false;
    await act(async () => { ok = await again().unlock('6060'); });
    expect(ok).toBe(true);
  });


  const showTab = () => {
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    try {
      act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    } finally {
      delete (document as unknown as { visibilityState?: string }).visibilityState;
    }
  };

  it('locks at once when this browser\'s key for the open wallet disappears; only the pass-phrase opens it then', async () => {
    const { svc, stored } = await withPhrase();
    await settle();
    const before = stored();
    setDeviceKeyStoreForTests(memoryDeviceKeyStore()); // cleared on purpose by whoever has the open tab
    showTab();
    await waitFor(() => expect(svc().loggedIn).toBe(false));
    expect(svc().lockReason).toBe('device');
    expect(stored()).toBe(before); // nothing new written
    await waitFor(() => expect(svc().unlockOptions).toMatchObject({ methods: ['passphrase'], deviceKeyMissing: true }));
    await act(async () => { await expect(svc().unlock('2580')).rejects.toBeInstanceOf(DeviceKeyMissingError); });
  });

  it('locks when checking the PIN finds this browser\'s key gone', async () => {
    const { svc } = await withPhrase();
    setDeviceKeyStoreForTests(memoryDeviceKeyStore());
    await act(async () => { await expect(svc().verifyPin('2580')).rejects.toBeInstanceOf(DeviceKeyMissingError); });
    expect(svc().loggedIn).toBe(false);
    expect(svc().lockReason).toBe('device');
  });

  it('forgets an open wallet whose stored copy was cleared, and never writes it back', async () => {
    const ctx = run(await sealed('2580'));
    await act(async () => { await ctx.svc().unlock('2580'); });
    const writesBefore = ctx.writes();
    ctx.clearSiteData();
    // a save that comes after the clearing (a balance refresh, an edit)
    act(() => ctx.svc().changeUserData((now) => ({ ...now, lastOnline: 99 })));
    await settle();
    expect(ctx.isPresent()).toBe(false);
    expect(ctx.writes()).toBe(writesBefore);
    expect(ctx.svc().loggedIn).toBe(false);
    expect(ctx.svc().shouldEnterPinCode).toBe(false); // nothing to unlock: the start screen
    expect(ctx.stored().demo).toBe(true);
  });

  it('notices the cleared copy when the tab is shown or focused again', async () => {
    const { svc, clearSiteData, isPresent } = await withPhrase();
    clearSiteData();
    act(() => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(svc().loggedIn).toBe(false));
    expect(isPresent()).toBe(false);
    expect((deviceKeyStore() as ReturnType<typeof memoryDeviceKeyStore>).keys.size).toBe(0);
  });

  it('keeps a new wallet open when this browser couldn\'t store it, and says so', async () => {
    const ctx = run(initUserDataHolder(new UserData(), true), { failWrites: true }); // storage full
    await act(async () => { await ctx.svc().createWallet(wallet('fresh'), '1357'); });
    await settle();
    act(() => ctx.svc().changeUserData((now) => ({ ...now, lastOnline: 3 })));
    await settle();
    expect(ctx.svc().loggedIn).toBe(true);
    expect(ctx.svc().userData.id).toBe('fresh');
    expect(ctx.svc().walletNotStored).toBe(true);
    expect(ctx.svc().forgottenCount).toBe(0);
  });

  it('forgets a locked wallet whose stored copy was cleared, instead of offering to unlock it', async () => {
    const { svc, clearSiteData, isPresent, writes } = await withPhrase();
    act(() => svc().lock());
    const writesBefore = writes();
    clearSiteData();
    act(() => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(svc().shouldEnterPinCode).toBe(false));
    expect(svc().loggedIn).toBe(false);
    expect(svc().forgottenCount).toBe(1);
    let ok = true;
    await act(async () => { ok = await svc().unlock('2580'); });
    expect(ok).toBe(false);
    expect(isPresent()).toBe(false);
    expect(writes()).toBe(writesBefore);
  });

  it('a pass-phrase recovery under way doesn\'t write back a wallet cleared meanwhile', async () => {
    const { svc, clearSiteData, isPresent } = await withPhrase();
    act(() => svc().lock());
    let check: PassPhraseCheck | null = null;
    await act(async () => { check = await svc().checkPassPhrase(PHRASE); });
    clearSiteData();
    let ok = true;
    await act(async () => { ok = await svc().unlockWithPassPhrase(check as unknown as PassPhraseCheck, '6060'); });
    expect(ok).toBe(false);
    expect(isPresent()).toBe(false);
    expect(svc().loggedIn).toBe(false);
  });
});


describe('useUserDataService in the demo', () => {
  // the demo page: its own device keys, in memory; this browser's (deviceKeyStore()) stay untouched
  function runDemo() {
    const demoKeys = memoryDeviceKeyStore();
    const data = wallet('demo-1');
    data.demo = true;
    const storage = memoryStorage(initUserDataHolder(data, true));
    const hook = renderHook(() => useUserDataService({ storageFactory: storage.factory, demo: true, deviceKeys: demoKeys }));
    return { ...storage, demoKeys, svc: () => hook.result.current };
  }
  const browserKeys = () => (deviceKeyStore() as ReturnType<typeof memoryDeviceKeyStore>).keys;

  it('a PIN set in the demo keeps it a demo, and locks and unlocks it', async () => {
    const { svc, stored } = runDemo();
    await act(async () => { await svc().setUserDataPin('2580'); });
    expect(stored().pinCodeEncrypted).toBe(true);
    expect(stored().demo).toBe(true);
    expect(svc().isDemoMode).toBe(true);
    act(() => svc().lock());
    expect(svc().shouldEnterPinCode).toBe(true);
    await act(async () => { expect(await svc().unlock('2580')).toBe(true); });
    expect(svc().userData.id).toBe('demo-1');
  });

  it('a pass-phrase set in the demo keeps its key in the demo, and leaves this browser\'s keys alone', async () => {
    await deviceKeyStore().create('real-wallet');
    const { svc, stored, demoKeys } = runDemo();
    await act(async () => { await svc().setUserDataPin('2580'); });
    let check: PinCheck | null = null;
    await act(async () => { check = await svc().verifyPin('2580'); });
    await act(async () => { await svc().setPassPhrase(PHRASE, check as unknown as PinCheck); });
    expect(isV3(stored().encryptedData)).toBe(true);
    expect(stored().demo).toBe(true);
    await settle();
    expect(demoKeys.keys.size).toBe(1);
    expect([...browserKeys().keys()]).toEqual(['real-wallet']);
  });

  it('a backup restored in the demo stays a demo, and leaves this browser\'s keys alone', async () => {
    await deviceKeyStore().create('real-wallet');
    const { svc, stored } = runDemo();
    const other = wallet('demo-2');
    other.demo = true;
    const parsed = await parseBackupToken(longBackupToken(initUserDataHolder(other, true)), undefined, undefined, true);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    await act(async () => { await svc().importWallet(parsed.wallet); });
    await settle();
    expect(stored().demo).toBe(true);
    expect(svc().userData.id).toBe('demo-2');
    expect([...browserKeys().keys()]).toEqual(['real-wallet']);
  });
});

describe('useUserDataService with a passkey', () => {
  let fake: FakePasskeys;
  beforeEach(() => { fake = installFakePasskeys(); });
  afterEach(() => fake.uninstall());

  async function withPhrase(pin = '2580') {
    const ctx = run(await sealed(pin));
    await act(async () => { await ctx.svc().unlock(pin); });
    let check: PinCheck | null = null;
    await act(async () => { check = await ctx.svc().verifyPin(pin); });
    await act(async () => { await ctx.svc().setPassPhrase(PHRASE, check as unknown as PinCheck); });
    return ctx;
  }
  async function withPasskey(pin = '2580') {
    const ctx = await withPhrase(pin);
    let check: PinCheck | null = null;
    await act(async () => { check = await ctx.svc().verifyPin(pin); });
    await act(async () => { await ctx.svc().addPasskey(check as unknown as PinCheck); });
    return ctx;
  }
  const checkPasskey = async (svc: () => ReturnType<typeof useUserDataService>) => {
    let check: PasskeyCheck | null = null;
    await act(async () => { check = await svc().checkPasskey(); });
    return check as PasskeyCheck | null;
  };

  describe('asked for as the app opens', () => {
    beforeEach(() => {
      (fake.env.publicKeyCredential as Record<string, unknown>).isUserVerifyingPlatformAuthenticatorAvailable = async () => true;
    });
    const onOpen = async (svc: () => ReturnType<typeof useUserDataService>) => {
      let yes = false;
      await act(async () => { yes = await svc().passkeyOnOpen.worthAsking(); });
      return yes;
    };

    it('once per page load, where this device keeps the passkey: a lock screen shown again gets no', async () => {
      const { svc } = await withPasskey();
      act(() => svc().lock());
      expect(await onOpen(svc)).toBe(true);
      expect(await onOpen(svc)).toBe(true); // not used up by asking whether it is worth it
      expect(svc().passkeyOnOpen.asked()).toBe(false);
      expect(svc().passkeyOnOpen.claim()).toBe(true);
      expect(svc().passkeyOnOpen.asked()).toBe(true);
      expect(svc().passkeyOnOpen.claim()).toBe(false); // e.g. back from the start screen
      expect(await onOpen(svc)).toBe(false);
    });

    it('a page an update reloaded goes on from the one before: asked for there, not again', async () => {
      const storage = memoryStorage(await sealed('2580'));
      const { result } = renderHook(() => useUserDataService({ storageFactory: storage.factory, passkeyAskedBefore: true }));
      expect(result.current.passkeyOnOpen.asked()).toBe(true);
      expect(result.current.passkeyOnOpen.claim()).toBe(false);
      let yes = true;
      await act(async () => { yes = await result.current.passkeyOnOpen.worthAsking(); });
      expect(yes).toBe(false);
    });

    it('cancelled when asked for by itself: not asked for so on the next load until used from the button', async () => {
      const { svc } = await withPasskey();
      act(() => svc().lock());
      expect(await onOpen(svc)).toBe(true);
      act(() => svc().passkeyOnOpen.cancelled());
      expect(await onOpen(svc)).toBe(false);
      expect(fake.forgotten).toEqual([]); // the passkey itself stays
      expect(await checkPasskey(svc)).not.toBeNull();
      expect(await onOpen(svc)).toBe(true);
    });

    it('not for a passkey on a phone or a security key', async () => {
      fake.attachment = 'cross-platform';
      const { svc } = await withPasskey();
      act(() => svc().lock());
      expect(await onOpen(svc)).toBe(false);
      fake.attachment = 'platform'; // used here once (from the button): asked for from then on
      expect(await checkPasskey(svc)).not.toBeNull();
      expect(await onOpen(svc)).toBe(true);
    });

    it('not for a wallet without a passkey', async () => {
      const { svc } = await withPhrase();
      act(() => svc().lock());
      expect(await onOpen(svc)).toBe(false);
    });
  });

  it('adds a passkey after the PIN; the locked wallet then opens with it, the PIN and the pass-phrase staying', async () => {
    const { svc, stored } = await withPasskey();
    expect(svc().vaultInfo?.passkeys).toEqual([{ cred: expect.any(String), label: 'Mac', at: expect.any(Number) }]);
    expect(svc().passkeysHere).toBe(true);
    act(() => svc().lock());
    await waitFor(() => expect(svc().unlockOptions?.methods).toEqual(['passkey', 'pin', 'passphrase']));
    const check = await checkPasskey(svc);
    expect(check?.newPinNeeded).toBe(false);
    let ok = false;
    await act(async () => { ok = await svc().unlockWithPasskey(check as PasskeyCheck); });
    expect(ok).toBe(true);
    expect(svc().userData.id).toBe('u1');
    act(() => svc().lock());
    await act(async () => { ok = await svc().unlock('2580'); });
    expect(ok).toBe(true);
    expect((await openV3<UserData>(stored().encryptedData, 'passphrase', PHRASE)).data.id).toBe('u1');
  });

  it('knows at once that passkeys may work here (the lock screen doesn\'t pick another way meanwhile), then asks the browser', async () => {
    const { stored } = await withPasskey();
    const { svc: first } = run(stored());
    expect(first().passkeysHere).toBe(true); // the first render
    fake.uninstall();
    fake = installFakePasskeys({ prfCapability: false });
    const { svc: noPrf } = run(stored());
    await waitFor(() => expect(noPrf().passkeysHere).toBe(false));
    await waitFor(() => expect(noPrf().unlockOptions?.methods).toEqual(['pin', 'passphrase']));
  });

  it('isn\'t offered where this browser can\'t use passkeys', async () => {
    const { stored } = await withPasskey();
    fake.uninstall();
    const { svc: elsewhere } = run(stored());
    await waitFor(() => expect(elsewhere().unlockOptions?.methods).toEqual(['pin', 'passphrase']));
    expect(elsewhere().passkeysHere).toBe(false);
  });

  it('opens a wallet whose device key is gone, then takes a new PIN for this device', async () => {
    const { svc } = await withPasskey();
    act(() => svc().lock());
    setDeviceKeyStoreForTests(memoryDeviceKeyStore());
    const check = await checkPasskey(svc);
    expect(check?.newPinNeeded).toBe(true);
    let ok = false;
    await act(async () => { ok = await svc().unlockWithPassPhrase(check as PasskeyCheck, '6060'); });
    expect(ok).toBe(true);
    act(() => svc().lock());
    await act(async () => { ok = await svc().unlock('6060'); });
    expect(ok).toBe(true);
  });

  it('a second passkey shares the wallet\'s salt, and each of them opens it', async () => {
    const { svc, stored } = await withPasskey();
    const first = new Map(fake.passkeys);
    fake.passkeys.clear(); // another device or security key
    let check: PinCheck | null = null;
    await act(async () => { check = await svc().verifyPin('2580'); });
    await act(async () => { await svc().addPasskey(check as unknown as PinCheck); });
    first.forEach((v, k) => fake.passkeys.set(k, v));
    const wraps = JSON.parse(atob(stored().encryptedData.slice(4))).wraps.filter((w: { type: string }) => w.type === 'passkey');
    expect(wraps).toHaveLength(2);
    expect(new Set(wraps.map((w: { salt: string }) => w.salt)).size).toBe(1);
    act(() => svc().lock());
    for (const w of wraps) {
      fake.pick = w.cred;
      const opened = await checkPasskey(svc);
      expect(opened?.newPinNeeded).toBe(false);
    }
  });

  it('a passkey stands in for the PIN while open: it changes the PIN', async () => {
    const { svc } = await withPasskey();
    let check: PinCheck | null = null;
    await act(async () => { check = await svc().verifyPasskey(); });
    expect(check).not.toBeNull();
    await act(async () => { await svc().setUserDataPin('7777', check); });
    act(() => svc().lock());
    let ok = false;
    await act(async () => { ok = await svc().unlock('7777'); });
    expect(ok).toBe(true);
  });

  it('while open, a passkey can be asked for leaving one out (one about to be removed)', async () => {
    const { svc } = await withPasskey();
    const cred = svc().vaultInfo!.passkeys[0].cred;
    await expect(svc().verifyPasskey([cred])).rejects.toBeInstanceOf(PasskeyUnavailableError); // none left to ask for
    let check: PinCheck | null = null;
    await act(async () => { check = await svc().verifyPasskey(); });
    expect(check).not.toBeNull();
    expect(fake.lastGet!.publicKey!.allowCredentials!.length).toBe(1);
  });

  it('removes a passkey: it no longer opens the wallet, and the password manager is told', async () => {
    const { svc } = await withPasskey();
    act(() => svc().lock());
    const check = await checkPasskey(svc);
    await act(async () => { await svc().unlock('2580'); });
    const cred = svc().vaultInfo!.passkeys[0].cred;
    await act(async () => { await svc().removePasskey(cred); });
    expect(svc().vaultInfo?.passkeys).toEqual([]);
    expect(fake.forgotten).toEqual([cred]);
    act(() => svc().lock());
    await waitFor(() => expect(svc().unlockOptions?.methods).toEqual(['pin', 'passphrase']));
    // a check made before the removal
    let ok = true;
    await act(async () => { ok = await svc().unlockWithPasskey(check as PasskeyCheck); });
    expect(ok).toBe(false);
  });

  it('a cancelled prompt changes nothing; a passkey that couldn\'t be saved is let go', async () => {
    const { svc, stored } = await withPhrase();
    let check: PinCheck | null = null;
    await act(async () => { check = await svc().verifyPin('2580'); });
    const before = stored();
    fake.next = 'cancel';
    await act(async () => { await expect(svc().addPasskey(check as unknown as PinCheck)).rejects.toBeInstanceOf(PasskeyCancelledError); });
    expect(stored()).toBe(before);
    let adding: Promise<void> = Promise.resolve();
    act(() => { adding = svc().addPasskey(check as unknown as PinCheck); svc().lock(); });
    await act(async () => { await expect(adding).rejects.toBeInstanceOf(PasskeyNotSavedError); });
    expect(fake.forgotten).toHaveLength(1);
    expect(stored()).toBe(before);
  });

  it('a wallet replaced by a new one: its passkeys are said to be unused', async () => {
    const { svc } = await withPasskey();
    const cred = svc().vaultInfo!.passkeys[0].cred;
    expect(fake.forgotten).toEqual([]);
    await act(async () => { await svc().createWallet(wallet('u2'), '1357'); });
    expect(fake.forgotten).toEqual([cred]);
  });

  it('a new wallet that couldn\'t be stored leaves the old one stored, and its passkeys kept', async () => {
    const ctx = await withPasskey();
    ctx.options.failWrites = true; // storage full
    await act(async () => { await ctx.svc().createWallet(wallet('u2'), '1357'); });
    expect(fake.forgotten).toEqual([]);
    ctx.options.failWrites = false;
    act(() => ctx.svc().changeUserData((now) => ({ ...now, lastOnline: 3 }))); // now it is stored
    await waitFor(() => expect(fake.forgotten).toHaveLength(1));
  });

  it('a wallet cleared while a passkey is being added: not added, said so, the wallet forgotten', async () => {
    const { svc, clearSiteData } = await withPasskey();
    let check: PinCheck | null = null;
    await act(async () => { check = await svc().verifyPin('2580'); });
    fake.passkeys.clear(); // another device or security key
    let adding: Promise<void> = Promise.resolve();
    act(() => { adding = svc().addPasskey(check as unknown as PinCheck); clearSiteData(); });
    const error = await act(async () => adding.then(() => null, (e) => e));
    expect(error).toBeInstanceOf(PasskeyNotSavedError);
    expect((error as PasskeyNotSavedError).reason).toBe('forgotten');
    expect(svc().loggedIn).toBe(false);
  });

  it('replacements that couldn\'t be stored, one after another: each replaced wallet\'s passkeys are reported once it is no longer stored', async () => {
    const ctx = await withPasskey(); // W1, stored
    const w1 = ctx.svc().vaultInfo!.passkeys[0].cred;
    ctx.options.failWrites = true; // storage full from here on
    // W2, in this page only, also gets a pass-phrase and a passkey
    await act(async () => { await ctx.svc().createWallet(wallet('u2'), '1357'); });
    let check: PinCheck | null = null;
    await act(async () => { check = await ctx.svc().verifyPin('1357'); });
    await act(async () => { await ctx.svc().setPassPhrase(PHRASE, check as unknown as PinCheck); });
    await act(async () => { check = await ctx.svc().verifyPin('1357'); });
    fake.passkeys.clear();
    await act(async () => { await ctx.svc().addPasskey(check as unknown as PinCheck); });
    const w2 = ctx.svc().vaultInfo!.passkeys[0].cred;
    // W3 replaces W2: W2 was never stored, so its passkey goes; W1 is still the stored one and keeps its own
    await act(async () => { await ctx.svc().createWallet(wallet('u3'), '2468'); });
    await waitFor(() => expect(fake.forgotten).toContain(w2));
    expect(fake.forgotten).not.toContain(w1);
    // W3 gets stored: now W1's passkey goes too
    ctx.options.failWrites = false;
    act(() => ctx.svc().changeUserData((now) => ({ ...now, lastOnline: 5 })));
    await waitFor(() => expect(fake.forgotten).toContain(w1));
  }, 20_000); // several PIN and pass-phrase key derivations

  it('a check that no longer opens the stored wallet (its PIN changed in another tab): not added, the passkey let go', async () => {
    const { svc, stored, saveElsewhere } = await withPasskey();
    let check: PinCheck | null = null;
    await act(async () => { check = await svc().verifyPin('2580'); });
    // another tab changes the PIN: the stored wallet no longer has the PIN wrap this check was made with
    const { svc: other } = run(stored());
    await act(async () => { await other().unlock('2580'); });
    let otherCheck: PinCheck | null = null;
    await act(async () => { otherCheck = await other().verifyPin('2580'); });
    await act(async () => { await other().setUserDataPin('8642', otherCheck); });
    await settle();
    const changed = (other as unknown as () => ReturnType<typeof useUserDataService>)().userDataHolder;
    await saveElsewhere(changed);
    await settle();
    expect(svc().loggedIn).toBe(true); // a PIN change elsewhere keeps this tab open (same data key)
    fake.passkeys.clear(); // another device or security key: the new passkey is made
    const before = fake.forgotten.length;
    await act(async () => { await expect(svc().addPasskey(check as unknown as PinCheck)).rejects.toBeInstanceOf(PasskeyNotSavedError); });
    expect(fake.forgotten.length).toBe(before + 1);
  });

  it('a wallet forgotten because its stored copy was cleared: its passkeys are said to be unused', async () => {
    const { svc, clearSiteData } = await withPasskey();
    const cred = svc().vaultInfo!.passkeys[0].cred;
    clearSiteData();
    act(() => svc().changeUserData((now) => ({ ...now, lastOnline: 1 })));
    await waitFor(() => expect(svc().loggedIn).toBe(false));
    expect(fake.forgotten).toEqual([cred]);
  });

  it('the demo offers no passkey and asks the browser for none', async () => {
    const { svc } = run(initUserDataHolder(wallet('demo'), true));
    await settle();
    expect(svc().isDemoMode).toBe(true);
    expect(svc().passkeysHere).toBe(false);
    let check: PasskeyCheck | null = { proof: {} as never, newPinNeeded: false };
    await act(async () => { check = await svc().checkPasskey(); });
    expect(check).toBeNull();
    await act(async () => { await expect(svc().addPasskey({ pinKey: null, proof: {} as never })).rejects.toThrow(); });
    expect(fake.lastGet).toBeUndefined();
    expect(fake.lastCreate).toBeUndefined();
  });

  it('a demo with a PIN and a pass-phrase offers no passkey either, locked or open', async () => {
    const data = wallet('demo-1');
    data.demo = true;
    const storage = memoryStorage(initUserDataHolder(data, true));
    const demoKeys = memoryDeviceKeyStore();
    const hook = renderHook(() => useUserDataService({ storageFactory: storage.factory, demo: true, deviceKeys: demoKeys }));
    const svc = () => hook.result.current;
    await act(async () => { await svc().setUserDataPin('2580'); });
    let check: PinCheck | null = null;
    await act(async () => { check = await svc().verifyPin('2580'); });
    await act(async () => { await svc().setPassPhrase(PHRASE, check as unknown as PinCheck); });
    await act(async () => { check = await svc().verifyPin('2580'); });
    await act(async () => { await expect(svc().addPasskey(check as unknown as PinCheck)).rejects.toThrow('demo'); });
    await act(async () => { await expect(svc().createWalletWithPasskey(wallet('u9'))).rejects.toThrow('demo'); });
    act(() => svc().lock());
    await waitFor(() => expect(svc().unlockOptions?.methods).toEqual(['pin', 'passphrase']));
    expect(svc().passkeysHere).toBe(false);
    expect(fake.lastCreate).toBeUndefined();
    expect(fake.lastGet).toBeUndefined();
  }, 15_000); // four PIN and pass-phrase key derivations

  it('a wallet with only a PIN gets a passkey without a pass-phrase: both open it, its backup carries the PIN', async () => {
    const { svc, stored } = run(await sealed('2580'));
    await act(async () => { await svc().unlock('2580'); });
    let check: PinCheck | null = null;
    await act(async () => { check = await svc().verifyPin('2580'); });
    await act(async () => { await svc().addPasskey(check as unknown as PinCheck); });
    expect(isV3(stored().encryptedData)).toBe(true);
    expect(svc().vaultInfo).toMatchObject({ hasPassPhrase: false, pin: 'pin', passkeys: [expect.objectContaining({ label: 'Mac' })] });
    expect(svc().userData.id).toBe('u1');
    // saves go on in the new format
    act(() => svc().changeUserData((now) => ({ ...now, lastOnline: 5 })));
    await settle();
    act(() => svc().lock());
    await waitFor(() => expect(svc().unlockOptions?.methods).toEqual(['passkey', 'pin']));
    const pk = await checkPasskey(svc);
    expect(pk?.newPinNeeded).toBe(false);
    let ok = false;
    await act(async () => { ok = await svc().unlockWithPasskey(pk as PasskeyCheck); });
    expect(ok).toBe(true);
    expect(svc().userData.lastOnline).toBe(5);
    act(() => svc().lock());
    await act(async () => { ok = await svc().unlock('2580'); });
    expect(ok).toBe(true);
    // its backup carries the PIN (no pass-phrase), and is restored with it elsewhere
    const token = await svc().makeBackup();
    expect(token).toMatch(/^cwb1_/);
    expect(JSON.parse(atob(portableV3(stored().encryptedData).slice(4))).wraps.map((w: { type: string }) => w.type)).toEqual(['pin']);
    expect(await parseBackupToken(token)).toMatchObject({ ok: false, error: 'pin-required' });
    expect(await parseBackupToken(token, '1111')).toMatchObject({ ok: false, error: 'wrong-pin' });
    const parsed = await parseBackupToken(token, '2580');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.wallet.pinProof).toBeTruthy();
    const elsewhere = run(await sealed('9999', wallet('old')));
    await act(async () => { await elsewhere.svc().importWallet(parsed.wallet, '2580'); });
    expect(elsewhere.svc().userData.lastOnline).toBe(5);
    expect(v3Wraps(elsewhere.stored())).toEqual(['pin']);
    act(() => elsewhere.svc().lock());
    await act(async () => { ok = await elsewhere.svc().unlock('2580'); });
    expect(ok).toBe(true);
  });

  it('a PIN backup is restored as it is, never with a passkey: nothing asked, nothing replaced', async () => {
    const source = run(await sealed('2580'));
    await act(async () => { await source.svc().unlock('2580'); });
    let check: PinCheck | null = null;
    await act(async () => { check = await source.svc().verifyPin('2580'); });
    await act(async () => { await source.svc().addPasskey(check as unknown as PinCheck); });
    const parsed = await parseBackupToken(longBackupToken(source.stored()), '2580');
    if (!parsed.ok) throw new Error('not opened');
    const { svc, stored } = run(await sealed('9999', wallet('old')));
    const before = stored().encryptedData;
    const made = fake.passkeys.size;
    await act(async () => { await expect(svc().importWalletWithPasskey(parsed.wallet)).rejects.toThrow(); });
    expect(stored().encryptedData).toBe(before);
    expect(fake.passkeys.size).toBe(made); // no prompt
  });

  it('passkeys alone: one that stays is asked for (only those), then another can be removed', async () => {
    const { svc } = run(await sealed('1111', wallet('old')));
    await act(async () => { await svc().createWalletWithPasskey(wallet('fresh')); });
    const first = svc().vaultInfo!.passkeys[0].cred;
    let check: PinCheck | null = null;
    await act(async () => { check = await svc().verifyPasskey(); });
    // the second in another place (a security key): this fake keeps one list, so the first is out of
    // sight while it is made (the browser would refuse a second in the same password manager)
    const firstSecret = fake.passkeys.get(first)!;
    fake.passkeys.delete(first);
    fake.attachment = 'cross-platform';
    await act(async () => { await svc().addPasskey(check as unknown as PinCheck); });
    fake.attachment = 'platform';
    fake.passkeys.set(first, firstSecret);
    const second = svc().vaultInfo!.passkeys[1].cred;
    expect(svc().vaultInfo!.passkeys.map((p) => p.label)).toEqual(['Mac', 'Security key or phone']); // told apart
    let proof: PinCheck | null = null;
    await act(async () => { proof = await svc().verifyPasskey([first]); });
    expect(proof).not.toBeNull();
    const asked = fake.lastGet!.publicKey!.allowCredentials!.map((c) => btoa(String.fromCharCode(...new Uint8Array(c.id as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
    expect(asked).toEqual([second]); // the one going isn't offered
    await act(async () => { await svc().removePasskey(first); });
    expect(svc().vaultInfo?.passkeys.map((p) => p.cred)).toEqual([second]);
  });

  it('creates a wallet that opens with a passkey alone; a PIN and a pass-phrase can be added later', async () => {
    const { svc, stored } = run(await sealed('1111', wallet('old')));
    await act(async () => { await svc().createWalletWithPasskey(wallet('fresh')); });
    expect(svc().loggedIn).toBe(true);
    expect(svc().userData.id).toBe('fresh');
    expect(svc().vaultInfo).toMatchObject({ hasPassPhrase: false, pin: null, passkeys: [expect.objectContaining({ label: 'Mac' })] });
    // the only way in can't be removed
    const cred = svc().vaultInfo!.passkeys[0].cred;
    await act(async () => { await expect(svc().removePasskey(cred)).rejects.toThrow(); });
    expect(svc().vaultInfo?.passkeys).toHaveLength(1);
    act(() => svc().lock());
    await waitFor(() => expect(svc().unlockOptions).toMatchObject({ methods: ['passkey'], hasPin: false, deviceKeyMissing: false }));
    const pk = await checkPasskey(svc);
    expect(pk?.newPinNeeded).toBe(false);
    let ok = false;
    await act(async () => { ok = await svc().unlockWithPasskey(pk as PasskeyCheck); });
    expect(ok).toBe(true);
    // a PIN, confirmed with the passkey
    let check: PinCheck | null = null;
    await act(async () => { check = await svc().verifyPasskey(); });
    await act(async () => { await svc().setUserDataPin('4646', check); });
    expect(svc().vaultInfo?.pin).toBe('pin'); // no pass-phrase: not bound to this browser's device key
    // and a pass-phrase: backups are possible now
    await act(async () => { await svc().setPassPhrase(PHRASE, check as unknown as PinCheck); });
    expect(svc().vaultInfo?.hasPassPhrase).toBe(true);
    act(() => svc().lock());
    await waitFor(() => expect(svc().unlockOptions?.methods).toEqual(['passkey', 'pin', 'passphrase']));
    await act(async () => { ok = await svc().unlock('4646'); });
    expect(ok).toBe(true);
    await waitFor(() => expect(svc().vaultInfo?.pin).toBe('pin-device')); // bound now: the pass-phrase replaces it if the key is lost
    expect((await openV3<UserData>(stored().encryptedData, 'passphrase', PHRASE)).data.id).toBe('fresh');
    // now the passkey can go: the PIN is left
    await act(async () => { await svc().removePasskey(cred); });
    expect(svc().vaultInfo?.passkeys).toEqual([]);
  }, 15_000);

  it('a PIN typed to confirm the open wallet binds it to the device key, as an unlock would; the check still fits', async () => {
    const { svc, stored } = run(await sealed('1111', wallet('old')));
    await act(async () => { await svc().createWalletWithPasskey(wallet('fresh')); });
    let check: PinCheck | null = null;
    await act(async () => { check = await svc().verifyPasskey(); });
    await act(async () => { await svc().setUserDataPin('4646', check); });
    await act(async () => { await svc().setPassPhrase(PHRASE, check as unknown as PinCheck); });
    expect(svc().vaultInfo?.pin).toBe('pin'); // a pass-phrase set with the passkey: the PIN isn't bound yet
    let pinCheck: PinCheck | null = null;
    await act(async () => { pinCheck = await svc().verifyPin('4646'); });
    expect(pinCheck).not.toBeNull();
    await waitFor(() => expect(svc().vaultInfo?.pin).toBe('pin-device'));
    expect(svc().loggedIn).toBe(true);
    // what the check gave opens what is stored now: the PIN can be changed with it
    await act(async () => { await svc().setUserDataPin('5757', pinCheck); });
    expect((await openV3<UserData>(stored().encryptedData, 'pin', '5757')).data.id).toBe('fresh');
    expect(svc().vaultInfo?.pin).toBe('pin-device');
  }, 15_000);

  it('a PIN check whose rebinding finds the wallet saved meanwhile leaves it to the next one; the check still fits', async () => {
    const { svc, stored } = run(await sealed('1111', wallet('old')));
    await act(async () => { await svc().createWalletWithPasskey(wallet('fresh')); });
    let check: PinCheck | null = null;
    await act(async () => { check = await svc().verifyPasskey(); });
    await act(async () => { await svc().setUserDataPin('4646', check); });
    await act(async () => { await svc().setPassPhrase(PHRASE, check as unknown as PinCheck); });
    let pinCheck: PinCheck | null = null;
    await act(async () => {
      const checking = svc().verifyPin('4646');
      // saved while the PIN is checked: queued before the rebinding
      svc().changeUserData((now) => ({ ...now, lastOnline: 5 }));
      pinCheck = await checking;
    });
    await settle();
    expect(svc().vaultInfo?.pin).toBe('pin'); // not bound over the newer save
    expect((await openV3<UserData>(stored().encryptedData, 'passphrase', PHRASE)).data.lastOnline).toBe(5);
    await act(async () => { await svc().setUserDataPin('5757', pinCheck); });
    expect((await openV3<UserData>(stored().encryptedData, 'pin', '5757')).data.lastOnline).toBe(5);
  }, 15_000);

  it('a change saved while Add a passkey moves a PIN-only wallet to the new format keeps the passkey', async () => {
    const { svc, stored, options } = run(await sealed('2580'));
    await act(async () => { await svc().unlock('2580'); });
    let check: PinCheck | null = null;
    await act(async () => { check = await svc().verifyPin('2580'); });
    await act(async () => {
      // as above: a change made once the move has started in the save queue, with the PIN's key
      let changed = false;
      options.onStoredCheck = () => {
        if (changed) return;
        changed = true;
        svc().changeUserData((now) => ({ ...now, lastOnline: 7 }));
      };
      await svc().addPasskey(check as unknown as PinCheck);
      options.onStoredCheck = undefined;
      expect(changed).toBe(true);
    });
    await waitFor(async () => expect((await openV3<UserData>(stored().encryptedData, 'pin', '2580')).data.lastOnline).toBe(7));
    expect(v3Wraps(stored())).toEqual(['pin', 'passkey']);
    act(() => svc().changeUserData((now) => ({ ...now, lastOnline: 999 })));
    await waitFor(async () => expect((await openV3<UserData>(stored().encryptedData, 'pin', '2580')).data.lastOnline).toBe(999));
  }, 15_000);

  it('a PIN check of a locked wallet changes nothing that is stored', async () => {
    const { svc, stored } = run(await sealed('1111', wallet('old')));
    await act(async () => { await svc().createWalletWithPasskey(wallet('fresh')); });
    let check: PinCheck | null = null;
    await act(async () => { check = await svc().verifyPasskey(); });
    await act(async () => { await svc().setUserDataPin('4646', check); });
    await act(async () => { await svc().setPassPhrase(PHRASE, check as unknown as PinCheck); });
    const before = stored().encryptedData;
    act(() => svc().lock());
    await act(async () => { expect(await svc().verifyPin('4646')).not.toBeNull(); });
    await settle();
    expect(stored().encryptedData).toBe(before);
  }, 15_000);

  it('offers passkeys on the start screen (no wallet yet), where a new one may be made with one', async () => {
    const { svc } = run(initUserDataHolder(new UserData(), true));
    expect(svc().loggedIn).toBe(false);
    expect(svc().passkeysHere).toBe(true);
  });

  it('a passkey not given for a new wallet: nothing is replaced', async () => {
    const { svc, stored } = run(await sealed('1111', wallet('old')));
    const before = stored();
    fake.next = 'cancel';
    await act(async () => { await expect(svc().createWalletWithPasskey(wallet('fresh'))).rejects.toBeInstanceOf(PasskeyCancelledError); });
    expect(stored()).toBe(before);
    expect(svc().loggedIn).toBe(false);
  });

  it('after the pass-phrase, a new passkey in place of a PIN this browser lost: the dead PIN goes', async () => {
    const { svc, stored } = await withPhrase();
    setDeviceKeyStoreForTests(memoryDeviceKeyStore());
    act(() => svc().lock());
    await waitFor(() => expect(svc().unlockOptions).toMatchObject({ methods: ['passphrase'], deviceKeyMissing: true }));
    let check: PassPhraseCheck | null = null;
    await act(async () => { check = await svc().checkPassPhrase(PHRASE); });
    let ok = false;
    await act(async () => { ok = await svc().unlockWithNewPasskey(check as unknown as PassPhraseCheck); });
    expect(ok).toBe(true);
    expect(svc().userData.id).toBe('u1');
    expect(v3Wraps(stored())).toEqual(['passphrase', 'passkey']);
    act(() => svc().lock());
    await waitFor(() => expect(svc().unlockOptions).toMatchObject({ methods: ['passkey', 'passphrase'], deviceKeyMissing: false }));
  });

  it('after a forgotten PIN and the pass-phrase, a new passkey takes the PIN\'s place, as a new PIN would', async () => {
    const { svc, stored } = await withPhrase();
    act(() => svc().lock());
    let check: PassPhraseCheck | null = null;
    await act(async () => { check = await svc().checkPassPhrase(PHRASE); });
    await act(async () => { await svc().unlockWithNewPasskey(check as unknown as PassPhraseCheck); });
    expect(v3Wraps(stored())).toEqual(['passphrase', 'passkey']);
  });

  it('a new passkey after the pass-phrase, while another tab replaced the wallet: false, the passkey let go', async () => {
    const { svc, saveElsewhere } = await withPhrase();
    act(() => svc().lock());
    let check: PassPhraseCheck | null = null;
    await act(async () => { check = await svc().checkPassPhrase(PHRASE); });
    const other = await sealed('1111', wallet('other'));
    // replaced while the passkey is being made (its prompt is open)
    let started: Promise<boolean> = Promise.resolve(true);
    act(() => { started = svc().unlockWithNewPasskey(check as unknown as PassPhraseCheck); });
    saveElsewhere(other);
    let ok = true;
    await act(async () => { ok = await started; });
    expect(ok).toBe(false);
    expect(svc().loggedIn).toBe(false);
    expect(fake.forgotten).toHaveLength(1);
  });

  it('a wallet in the oldest format (opened with its PIN only) gets a passkey: the PIN keeps opening it', async () => {
    const legacy = new UserDataHolder(true, cypherService.encrypt(wallet(), '2580'), false);
    const { svc, stored } = run(legacy);
    setKdfParamsForTests({ alg: 'argon2id', m: 1, t: 1, p: 1 }); // making a new key fails: it stays in its format
    try {
      await act(async () => { await svc().unlock('2580'); });
    } finally {
      setKdfParamsForTests({ alg: 'argon2id', m: 64, t: 1, p: 1 });
    }
    expect(stored()).toBe(legacy);
    let check: PinCheck | null = null;
    await act(async () => { check = await svc().verifyPin('2580'); });
    expect(check).toMatchObject({ pinKey: null, proof: null });
    await act(async () => { await svc().addPasskey(check as unknown as PinCheck); });
    expect(v3Wraps(stored())).toEqual(['pin', 'passkey']);
    act(() => svc().lock());
    let ok = false;
    await act(async () => { ok = await svc().unlock('2580'); });
    expect(ok).toBe(true);
    expect(svc().userData.id).toBe('u1');
  });

  it('a PIN-and-passkey wallet without a pass-phrase loses its passkey, then this browser\'s keys: the PIN still opens it', async () => {
    const { svc, stored } = run(await sealed('2580'));
    await act(async () => { await svc().unlock('2580'); });
    let check: PinCheck | null = null;
    await act(async () => { check = await svc().verifyPin('2580'); });
    await act(async () => { await svc().addPasskey(check as unknown as PinCheck); });
    await act(async () => { await svc().removePasskey(svc().vaultInfo!.passkeys[0].cred); });
    expect(v3Wraps(stored())).toEqual(['pin']);
    setDeviceKeyStoreForTests(memoryDeviceKeyStore());
    act(() => svc().lock());
    await waitFor(() => expect(svc().unlockOptions).toMatchObject({ methods: ['pin'], deviceKeyMissing: false }));
    let ok = false;
    await act(async () => { ok = await svc().unlock('2580'); });
    expect(ok).toBe(true);
  });

  it('a pass-phrase stands in for a forgotten PIN while open: it changes the PIN', async () => {
    const { svc } = await withPhrase();
    let check: PinCheck | null = null;
    await act(async () => { check = await svc().verifyPassPhrase('wrong words entirely here'); });
    expect(check).toBeNull();
    await act(async () => { check = await svc().verifyPassPhrase(PHRASE); });
    expect(check).not.toBeNull();
    await act(async () => { await svc().setUserDataPin('7171', check); });
    act(() => svc().lock());
    let ok = false;
    await act(async () => { ok = await svc().unlock('7171'); });
    expect(ok).toBe(true);
  });

  it('restores a backup with a new passkey for this device, in place of a PIN', async () => {
    const { stored: source } = await withPhrase();
    const token = longBackupToken(source());
    const parsed = await parseBackupToken(token, undefined, PHRASE);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const { svc, stored } = run(await sealed('1111', wallet('old')));
    await act(async () => { await svc().importWalletWithPasskey(parsed.wallet); });
    expect(svc().userData.id).toBe('u1');
    expect(v3Wraps(stored())).toEqual(['passphrase', 'passkey']);
    act(() => svc().lock());
    await waitFor(() => expect(svc().unlockOptions?.methods).toEqual(['passkey', 'passphrase']));
  });
});

describe('a page reloaded by an update', () => {
  it('says why the wallet was locked before it', async () => {
    const { factory } = memoryStorage(await sealed('2580'));
    const { result } = renderHook(() => useUserDataService({ storageFactory: factory, lockedBefore: 'idle' }));
    expect(result.current.shouldEnterPinCode).toBe(true);
    expect(result.current.lockReason).toBe('idle');
  });

  it('is reloaded only while the wallet it holds is the stored one', async () => {
    const { svc, options } = run(await sealed('2580'));
    expect(svc().storedAsHere()).toBe(true);
    await act(async () => { await svc().unlock('2580'); });
    options.failWrites = true; // storage full
    await act(async () => { svc().changeUserData((now) => ({ ...now, lastOnline: 7 })); });
    await waitFor(() => expect(svc().storedAsHere()).toBe(false));
    const cleared = run(await sealed('2580'));
    cleared.clearSiteData();
    expect(cleared.svc().storedAsHere()).toBe(false);
  });
});

describe('making a backup', () => {
  const full = () => {
    const settings = new UserSettings();
    settings.binanceIntegrationEnabled = true;
    settings.binanceIntegrationApiKey = 'key';
    return new UserData('u1', settings, [new AssetDTO('a1', 'EUR', '12.5', 'Savings', 2, AssetType.fiat)], 5);
  };
  // in this browser the data has its cache key; a restored wallet starts without one
  const expected = () => JSON.parse(JSON.stringify(full()));
  async function opened(data = full()) {
    const r = run(await sealed('2580', data));
    await act(async () => { await r.svc().unlock('2580'); });
    return r;
  }
  async function restored(token: string, pin?: string, phrase?: string) {
    const parsed = await parseBackupToken(token, pin, phrase);
    if (!parsed.ok) throw new Error(parsed.error);
    const target = run(await sealed('9999', wallet('old')));
    const newPin = pin ?? '4455';
    await act(async () => { await target.svc().importWallet(parsed.wallet, newPin); });
    expect(target.stored().encryptedData).not.toContain('packed');
    expect(atob(target.stored().encryptedData.slice(4))).not.toContain('packed'); // stored as usual
    const shown = JSON.parse(JSON.stringify(target.svc().userData));
    act(() => target.svc().lock());
    let ok = false;
    await act(async () => { ok = await target.svc().unlock(newPin); });
    expect(ok).toBe(true);
    expect(JSON.parse(JSON.stringify(target.svc().userData))).toEqual(shown);
    return shown;
  }

  it('of a wallet with a PIN: short, and restored with that PIN', async () => {
    const { svc, stored } = await opened(Object.assign(full(), { cacheKey: 'x' }));
    const token = await svc().makeBackup();
    expect(token).toMatch(/^cwb1_/);
    expect(token.length).toBeLessThan(longBackupToken(stored()).length / 2);
    expect(await parseBackupToken(token)).toEqual({ ok: false, error: 'pin-required' });
    expect(await parseBackupToken(token, '1111')).toEqual({ ok: false, error: 'wrong-pin' });
    expect(await restored(token, '2580')).toEqual(expected());
  });

  it('of a wallet with a pass-phrase: opened with that alone', async () => {
    const { svc } = await opened();
    let check: PinCheck | null = null;
    await act(async () => { check = await svc().verifyPin('2580'); });
    await act(async () => { await svc().setPassPhrase(PHRASE, check as unknown as PinCheck, 'own'); });
    const token = await svc().makeBackup();
    expect(token).toMatch(/^cwb1_/);
    setDeviceKeyStoreForTests(memoryDeviceKeyStore()); // another browser
    expect(await parseBackupToken(token, '2580')).toEqual(
      { ok: false, error: 'phrase-required', phraseSetAt: svc().vaultInfo!.phraseSetAt, phraseKind: 'own' });
    expect(await parseBackupToken(token, undefined, 'not this one at all')).toMatchObject({ ok: false, error: 'wrong-phrase' });
    expect(await restored(token, undefined, PHRASE)).toEqual(expected());
  });

  it('holds what was saved last', async () => {
    const { svc } = await opened();
    await act(async () => { svc().changeUserData((now) => ({ ...now, assets: [] })); });
    await waitFor(async () => {
      const parsed = await parseBackupToken(await svc().makeBackup(), '2580');
      expect(parsed.ok && parsed.wallet.data.assets).toEqual([]);
    });
  });

  it('of a wallet a short one can not be made of: as earlier versions made it', async () => {
    // locked: no key is at hand
    const { svc, stored } = run(await sealed('2580', full()));
    const token = await svc().makeBackup();
    expect(token).toBe(longBackupToken(stored()));
    expect((await parseBackupToken(token, '2580')).ok).toBe(true);
  });
});

/** The types of the wraps a stored wallet has, in order. */
function v3Wraps(holder: UserDataHolder): string[] {
  return JSON.parse(atob(holder.encryptedData.slice(4))).wraps.map((w: { type: string }) => w.type);
}
