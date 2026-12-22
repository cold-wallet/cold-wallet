// One wallet in several tabs of a browser: it is open in the one it was opened in last.
import { act, renderHook, waitFor } from '@testing-library/react';
import useUserDataService from './useUserDataService';
import UserData from '../domain/UserData';
import type UserDataStorageFactory from '../domain/UserDataStorageFactory';
import UserDataStorageRepositoryFactory from '../../web/storage/UserDataStorageRepositoryFactory';
import openTabIn from '../../web/storage/openTabIn';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A browser's storage as its tabs see it: each is told of what the others write, in order, when `deliver`
 *  says so (a tab asleep is told of nothing). */
function browser() {
  const map = new Map<string, string>();
  const tabs: { storage: Storage; asleep: boolean }[] = [];
  const events: (() => void)[] = [];
  const tell = (from: Storage, key: string) => tabs.filter((t) => t.storage !== from && !t.asleep).forEach((t) => events.push(() => {
    const e = new Event('storage');
    Object.assign(e, { key, storageArea: t.storage });
    window.dispatchEvent(e);
  }));
  const open = () => {
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => { if (map.get(k) === v) return; map.set(k, v); tell(storage, k); },
      removeItem: (k: string) => { if (map.delete(k)) tell(storage, k); },
    } as Storage;
    const tab = { storage, asleep: false };
    tabs.push(tab);
    // called while the wallet renders, as the app's own factories call it (see InMemoryUserDataStorageFactory)
    const [StorageRepository] = UserDataStorageRepositoryFactory(storage);
    const factory: UserDataStorageFactory = {
      createStorage: (key, initializer) => StorageRepository(key, initializer),
      isStored: (key) => storage.getItem(key) !== null,
      storedSealed: (key) => { const raw = storage.getItem(key); return raw === null ? null : JSON.parse(raw).encryptedData; },
      openTab: openTabIn(storage),
    };
    const hook = renderHook(() => useUserDataService({ storageFactory: factory }));
    return { svc: () => hook.result.current, tab, close: () => { tabs.splice(tabs.indexOf(tab), 1); hook.unmount(); } };
  };
  const deliver = () => act(async () => { while (events.length) { events.shift()!(); await sleep(0); } await sleep(5); });
  const deliverOne = () => { events.shift()?.(); };
  return { map, open, deliver, deliverOne };
}
type Tab = ReturnType<ReturnType<typeof browser>['open']>;
const unlock = (t: Tab) => act(async () => { expect(await t.svc().unlock('2580')).toBe(true); });
const change = (t: Tab, lastOnline: number) => act(async () => { t.svc().changeUserData((now) => ({ ...now, lastOnline })); await sleep(20); });

async function walletInA() {
  const b = browser();
  const a = b.open();
  await act(async () => { await a.svc().createWallet(new UserData('w1'), '2580'); });
  await b.deliver();
  return { b, a };
}

describe('a wallet in several tabs', () => {
  it('is open in the one it was unlocked in last; the lock screen alone locks nothing', async () => {
    const { b, a } = await walletInA();
    const c = b.open();
    await b.deliver();
    expect(a.svc().loggedIn).toBe(true); // a new tab, at its lock screen
    await act(async () => { expect(await c.svc().unlock('1111')).toBe(false); });
    await b.deliver();
    expect(a.svc().loggedIn).toBe(true); // a wrong PIN there

    await unlock(c);
    await b.deliver();
    expect(c.svc().loggedIn).toBe(true);
    expect(a.svc().shouldEnterPinCode).toBe(true);
    expect(a.svc().lockReason).toBe('opened');

    await unlock(a); // and back
    await b.deliver();
    expect(a.svc().loggedIn).toBe(true);
    expect(a.svc().lockReason).toBeNull();
    expect(c.svc().lockReason).toBe('opened');
  });

  it('stays open through its own changes, locks and reloads, and once the other tab is closed', async () => {
    const { b, a } = await walletInA();
    await change(a, 1);
    await b.deliver();
    act(() => a.svc().lock());
    await unlock(a);
    await b.deliver();
    expect(a.svc().loggedIn).toBe(true);

    const c = b.open();
    await unlock(c);
    await b.deliver();
    c.close();
    await unlock(a);
    await change(a, 2);
    await b.deliver();
    expect(a.svc().userData.lastOnline).toBe(2);
  });

  it('a wallet created or restored in another tab takes it too', async () => {
    const { b, a } = await walletInA();
    const c = b.open();
    await act(async () => { await c.svc().createWallet(new UserData('w2'), '9999'); });
    await b.deliver();
    expect(c.svc().userData.id).toBe('w2');
    expect(a.svc().loggedIn).toBe(false);
    expect(a.svc().lockReason).toBe('opened');
  });

  it('opened in two at once: just one of them stays', async () => {
    const { b, a } = await walletInA();
    act(() => a.svc().lock());
    const c = b.open();
    await act(async () => { await Promise.all([a.svc().unlock('2580'), c.svc().unlock('2580')]); });
    await b.deliver();
    expect([a, c].filter((t) => t.svc().loggedIn)).toHaveLength(1);
  });

  it('a change being saved as it locks is not lost: the other tab gets it', async () => {
    const { b, a } = await walletInA();
    const c = b.open();
    await act(async () => {
      a.svc().changeUserData((now) => ({ ...now, lastOnline: 5 }));
      await c.svc().unlock('2580');
    });
    await b.deliver();
    await waitFor(() => expect(c.svc().userData.lastOnline).toBe(5));
    expect(a.svc().loggedIn).toBe(false);
  });

  it('a tab that slept never saves over what was changed in the other one, and opens what is there now', async () => {
    const { b, a } = await walletInA();
    a.tab.asleep = true;
    const c = b.open();
    await unlock(c);
    await change(c, 7);
    const stored = b.map.get('userDataHolder');

    await change(a, 1); // the first thing it does awake, before it was told of anything
    expect(a.svc().lockReason).toBe('opened');
    expect(b.map.get('userDataHolder')).toBe(stored);

    a.tab.asleep = false;
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await unlock(a);
    expect(a.svc().userData.lastOnline).toBe(7);
  });

  it('put to sleep in the middle of a save, it doesn\'t finish it once the other tab has saved', async () => {
    const { b, a } = await walletInA();
    a.tab.asleep = true;
    const c = b.open();
    let wake = () => {};
    const asleep = new Promise<void>((r) => { wake = r; });
    const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
    const spy = vi.spyOn(crypto.subtle, 'encrypt').mockImplementationOnce(async (...args) => { await asleep; return encrypt(...args); });
    await change(a, 1);
    await unlock(c);
    await change(c, 7);
    const stored = b.map.get('userDataHolder');
    await act(async () => { wake(); await sleep(20); });
    expect(b.map.get('userDataHolder')).toBe(stored);
    spy.mockRestore();
  });

  it('locks when it is shown, though it was never told', async () => {
    const { b, a } = await walletInA();
    a.tab.asleep = true;
    await unlock(b.open());
    expect(a.svc().loggedIn).toBe(true);
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await sleep(5); });
    expect(a.svc().lockReason).toBe('opened');
  });

  it('where that can\'t be kept (a full storage) it stays open', async () => {
    const { b, a } = await walletInA();
    act(() => a.svc().lock());
    const setItem = a.tab.storage.setItem;
    b.map.set('walletOpenInTab', 'another');
    a.tab.storage.setItem = (k, v) => { if (k === 'walletOpenInTab') throw new Error('QuotaExceededError'); setItem(k, v); };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await unlock(a);
    await change(a, 3);
    expect(a.svc().loggedIn).toBe(true);
    expect(a.svc().userData.lastOnline).toBe(3);
    warn.mockRestore();
  });
});
