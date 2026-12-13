import { renderHook, act } from '@testing-library/react';
import UserDataStorageRepositoryFactory from './UserDataStorageRepositoryFactory';
import UserDataHolder from '../../core/domain/UserDataHolder';
import InMemoryStorage from './InMemoryStorage';

const holder = (data: string) => new UserDataHolder(true, data, false);

// What the browser fires in the other tabs when one of them writes to a storage.
function storageEvent(storageArea: Storage, key: string | null) {
  const e = new Event('storage');
  Object.assign(e, { key, storageArea });
  act(() => { window.dispatchEvent(e); });
}

describe('UserDataStorageRepository', () => {
  it('picks up the wallet saved in another tab', () => {
    const storage = new InMemoryStorage();
    const [useRepo] = UserDataStorageRepositoryFactory(storage);
    const { result } = renderHook(() => useRepo('userDataHolder', () => holder('first')));
    expect(result.current[0].encryptedData).toBe('first');

    storage.setItem('userDataHolder', JSON.stringify(holder('from another tab')));
    storageEvent(storage, 'userDataHolder');
    expect(result.current[0].encryptedData).toBe('from another tab');
  });

  it('ignores other keys and other storages', () => {
    const storage = new InMemoryStorage();
    const other = new InMemoryStorage();
    const [useRepo] = UserDataStorageRepositoryFactory(storage);
    const { result } = renderHook(() => useRepo('userDataHolder', () => holder('first')));
    storage.setItem('userDataHolder', JSON.stringify(holder('changed')));
    storageEvent(other, 'userDataHolder');
    storageEvent(storage, 'hideAmounts');
    expect(result.current[0].encryptedData).toBe('first');
  });

  it('never writes back what it read: it may be older than what another tab has saved since', () => {
    const storage = new InMemoryStorage();
    storage.setItem('userDataHolder', JSON.stringify(holder('at first')));
    const written: string[] = [];
    const setItem = storage.setItem.bind(storage);
    storage.setItem = (key: string, value: string) => { written.push(value); setItem(key, value); };
    const [useRepo] = UserDataStorageRepositoryFactory(storage);
    const { result } = renderHook(() => useRepo('userDataHolder', () => holder('none')));
    expect(written).toEqual([]);

    // another tab saves twice in a row: the second time after this one has read the first, but before its
    // effects have run
    const e = new Event('storage');
    Object.assign(e, { key: 'userDataHolder', storageArea: storage });
    act(() => {
      setItem('userDataHolder', JSON.stringify(holder('one')));
      window.dispatchEvent(e);
      setItem('userDataHolder', JSON.stringify(holder('two')));
    });
    expect(result.current[0].encryptedData).toBe('one');
    expect(storage.getItem('userDataHolder')).toContain('two');
    storageEvent(storage, 'userDataHolder');
    expect(result.current[0].encryptedData).toBe('two');
    expect(written).toEqual([]);

    // its own changes are saved
    act(() => result.current[1](holder('mine')));
    expect(storage.getItem('userDataHolder')).toContain('mine');
  });

  it('a new wallet is saved though nothing was stored', () => {
    const storage = new InMemoryStorage();
    const [useRepo] = UserDataStorageRepositoryFactory(storage);
    renderHook(() => useRepo('userDataHolder', () => holder('new')));
    expect(storage.getItem('userDataHolder')).toContain('new');
  });

  it('a tab that slept looks when it is shown: it may never have been told', () => {
    const storage = new InMemoryStorage();
    const [useRepo] = UserDataStorageRepositoryFactory(storage);
    const { result } = renderHook(() => useRepo('userDataHolder', () => holder('first')));
    const shown = (type: string, target: EventTarget) => act(() => { target.dispatchEvent(new Event(type)); });
    const before = result.current[0];
    shown('visibilitychange', document);
    expect(result.current[0]).toBe(before); // its own: nothing to take

    storage.setItem('userDataHolder', JSON.stringify(holder('while it slept')));
    shown('visibilitychange', document);
    expect(result.current[0].encryptedData).toBe('while it slept');

    storage.setItem('userDataHolder', JSON.stringify(holder('again')));
    shown('pageshow', window); // gone back to
    expect(result.current[0].encryptedData).toBe('again');

    storage.removeItem('userDataHolder'); // cleared: not its to see to
    shown('visibilitychange', document);
    expect(result.current[0].encryptedData).toBe('again');
  });
});
